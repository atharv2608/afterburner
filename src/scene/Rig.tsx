import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { ALL_SITES } from '../data/destinations.ts'
import { clamp, damp, lerp, RAD, smooth, wrap } from '../sim/math.ts'
import { isMoving, sim, step } from '../sim/sim.ts'
import { floorAt } from '../sim/world.ts'
import { useStore } from '../store.ts'
import { stage, type View } from './stage.ts'
import { updateAudio } from '../audio.ts'

/** The live camera, for HUD elements that track things in the world. */
export const view: { camera: THREE.PerspectiveCamera | null } = { camera: null }

/** Mouse/touch look offset in radians; springs back when released. */
export const look = { az: 0, el: 0, active: false, px: 0, py: 0 }

/** A shot is a position on a sphere around the jet, so blending between any two can never cut through it. */
type Shot = View

const HERO: Shot = { az: 149, el: 3, dist: 23.5, lift: 2.3, shift: -1.4, fov: 38 }
const CHASE: Shot = { az: 0, el: 9, dist: 25, lift: 5, shift: 0, fov: 52 }

const shotFor = (aspect: number): [Shot, number] => {
  const s = sim
  const wide = clamp(1.7 / aspect, 1, 2.6) // step back on narrow screens so the full silhouette still fits
  switch (s.phase) {
    case 'LOADING':
    case 'RUNWAY_IDLE':
      return [{ ...HERO, dist: HERO.dist * wide, shift: aspect < 1 ? 0 : HERO.shift, lift: aspect < 1 ? 2.6 : HERO.lift }, 1.6]
    case 'ENGINE_STARTING':
      return [{ ...HERO, dist: HERO.dist * wide * (1 - 0.1 * s.hold), az: HERO.az + 5 * s.hold, shift: aspect < 1 ? 0 : HERO.shift * (1 - 0.3 * s.hold), lift: aspect < 1 ? 2.6 : HERO.lift }, 2]
    case 'ENGINE_RUNNING':
    case 'TAKEOFF':
    case 'ROLLOUT':
      return [{ ...CHASE, el: 6, dist: (22 + 4 * s.burner) * wide ** 0.65, lift: 3.4 }, 1.9]
    case 'CRASHED':
      return [{ az: 38, el: 13, dist: 62, lift: 5, shift: 0, fov: 48 }, 1.1]
    case 'LANDING':
      return s.grounded
        ? [{ az: 76, el: 2, dist: 25 * wide ** 0.5, lift: 2.2, shift: 0, fov: 46 }, 0.8]
        : [{ az: 58, el: 2.5, dist: 25 * wide ** 0.5, lift: 2, shift: 0, fov: 46 }, 0.75]
    case 'DESTINATION_CONTENT':
      if (stage.view) return [{ ...stage.view, dist: stage.view.dist * (innerWidth > 760 ? Math.max(1, (1440 / innerWidth) ** 0.7) : wide ** 0.6) }, 2.2]
      return [{ az: 97, el: 1.5, dist: 38 * wide ** 0.6, lift: s.site.id === 'achievements' ? 21 : 9, shift: aspect > 1.1 ? 3 : 0, fov: s.site.id === 'achievements' ? 62 : 52 }, 0.9]
    default:
      return [{ ...CHASE, dist: (CHASE.dist + 5 * s.burner) * wide ** 0.65, fov: CHASE.fov + 9 * s.burner }, 2.2]
  }
}

export const Rig = () => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const cur = useRef<Shot & { hdg: number; climb: number; cut: number; bank: number } | null>(null)
  const slide = useRef({ x: 0, y: 0, view: stage.view }).current
  const v = useRef({ target: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler() }).current

  useEffect(() => {
    view.camera = camera
    // Exposed for browser checks: `__sim` is read-only telemetry in dev builds.
    if (import.meta.env.DEV) Object.assign(window, { __sim: sim, __store: useStore, __hero: HERO, __look: look, __sites: ALL_SITES })
  }, [camera])

  useFrame((state, dt) => {
    const st = useStore.getState()
    const live = !st.paused && !(st.dossier && isMoving(sim.phase))
    if (live && sim.phase !== 'LOADING') step(sim, Math.min(dt, 1))
    const s = sim, d = Math.min(dt, 0.1)
    updateAudio(camera, live)
    const aspect = state.size.width / state.size.height
    const [want, rate] = shotFor(aspect)
    let c = cur.current
    if (!c || c.cut !== s.cut) c = cur.current = { ...want, hdg: s.track, climb: s.climb, bank: 0, cut: s.cut }
    for (const k of ['el', 'dist', 'lift', 'shift', 'fov'] as const) c[k] = damp(c[k], want[k], rate, d)
    c.az += wrap((want.az - c.az) * RAD) / RAD * (1 - Math.exp(-rate * d))
    // The camera has its own inertia: it trails turns and climbs instead of being bolted on
    c.hdg = wrap(c.hdg + wrap(s.track - c.hdg) * (1 - Math.exp(-3.1 * d)))
    c.climb = damp(c.climb, s.climb, 2.4, d)
    c.bank = damp(c.bank, s.bank, 2.6, d)

    // At an exhibit the view stays where it was dragged, until something new is brought into view
    if (slide.view !== stage.view) {
      slide.view = stage.view
      c.az += look.az / RAD
      c.el += look.el / RAD
      look.az = look.el = 0
    }
    if (!look.active && !stage.view) {
      look.az = damp(look.az, 0, 2.4, d)
      look.el = damp(look.el, 0, 2.4, d)
    }

    // Slide the picture out from under the panel instead of letting it cover the jet
    const { width, height } = state.size, roomy = width > 760
    const reading = st.dossier && roomy ? Math.min(690, width * (width > 1100 ? 0.5 : 0.62)) / 2 : 0
    const exhibit = !st.dossier && !!stage.view
    slide.x = damp(slide.x, exhibit && roomy ? -Math.min(210, width * 0.16) : reading, 4, d)
    slide.y = damp(slide.y, exhibit && !roomy ? height * 0.2 : 0, 4, d)
    if (Math.abs(slide.x) + Math.abs(slide.y) > 0.5) camera.setViewOffset(width, height, slide.x, slide.y, width, height)
    else if (camera.view?.enabled) camera.clearViewOffset()

    if (st.cockpit && isMoving(s.phase)) {
      v.q.setFromEuler(v.e.set(s.pitch, -s.hdg, -s.bank, 'YXZ'))
      camera.position.set(0, 3.0, -6.35).applyQuaternion(v.q).add(v.target.set(s.x, s.y, s.z))
      const buzz = st.calm ? 0 : 0.0006 + s.burner * 0.0012
      camera.quaternion.copy(v.q).multiply(new THREE.Quaternion().setFromEuler(v.e.set(clamp(-look.el, -0.6, 0.9) + Math.sin(s.time * 71) * buzz, clamp(-look.az, -1.9, 1.9), 0, 'YXZ')))
      camera.near = 0.08
      camera.fov = 68
      camera.updateProjectionMatrix()
      return
    }

    const idle = !isMoving(s.phase) && s.speed < 1
    const drift = st.calm || !idle ? 0 : 1
    const parallaxAz = idle && !look.active ? state.pointer.x * -3.5 * RAD * (st.calm ? 0 : 1) : 0
    const az = c.az * RAD + look.az + parallaxAz + drift * Math.sin(s.time * 0.13) * 0.018
    const el = clamp(c.el * RAD + look.el - c.climb * smooth(40, 0, Math.abs(c.az)) * 0.6 + drift * Math.sin(s.time * 0.17) * 0.004, -1.1, 1.3)
    const yaw = c.hdg + az // direction from camera toward the jet
    const push = clamp(s.accel * 0.05, -1.6, 2.4) // stretches under acceleration
    const dist = c.dist + push

    const fx = Math.sin(yaw), fz = -Math.cos(yaw)
    // Aim slightly off the jet to compose it off-centre
    v.target.set(s.x - fz * c.shift, s.y + c.lift, s.z + fx * c.shift)
    if (s.grounded) {
      const toMid = -1.0
      v.target.x += Math.sin(s.hdg) * toMid
      v.target.z -= Math.cos(s.hdg) * toMid
    }
    camera.position.set(v.target.x - fx * Math.cos(el) * dist, v.target.y + Math.sin(el) * dist, v.target.z - fz * Math.cos(el) * dist)
    camera.position.y = Math.max(camera.position.y, floorAt(camera.position.x, camera.position.z) + 0.75)
    if (!st.calm) {
      const jolt = s.phase === 'CRASHED' ? 1.1 * Math.exp(-s.t * 3.2) : 0
      camera.position.x += Math.sin(s.time * 61) * jolt
      camera.position.y += Math.abs(Math.sin(s.time * 53)) * jolt
      const buzz = s.burner * (s.grounded ? 0.02 : 0.008) + (s.grounded ? s.speed * 0.00012 : 0)
      camera.position.y += Math.sin(s.time * 43) * buzz
      camera.position.x += Math.sin(s.time * 37 + 1) * buzz
    }
    camera.lookAt(v.target)
    camera.rotateZ(-c.bank * 0.22 * (isMoving(s.phase) ? 1 : 0))
    camera.near = lerp(0.5, 2, smooth(20, 200, s.y - s.site.elev))
    camera.fov = c.fov
    camera.updateProjectionMatrix()
  }, -10)
  return null
}
