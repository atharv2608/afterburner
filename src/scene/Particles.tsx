import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { clamp, smooth } from '../sim/math.ts'
import { sim } from '../sim/sim.ts'
import { softTexture } from './assets.ts'

const MAX = 220
/** Marks a particle as flame rather than a shade of grey. */
const FIRE = -1

/** One pool for everything soft: wind-blown dust, exhaust wash and tyre smoke. */
export const Particles = () => {
  const pool = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry()
    g.index = quad.index
    g.setAttribute('position', quad.attributes.position)
    const at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
    g.setAttribute('aAt', at)
    g.setAttribute('aTint', tint)
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { map: { value: softTexture() } },
      vertexShader: /* glsl */ `
        attribute vec4 aAt, aTint; varying vec2 vUv; varying vec4 vT;
        void main() { vUv = uv2(position.xy); vT = aTint; vec4 p = viewMatrix * vec4(aAt.xyz, 1.0); p.xy += position.xy * aAt.w; gl_Position = projectionMatrix * p; }`.replace('uv2(position.xy)', 'position.xy + 0.5'),
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying vec4 vT; void main() { gl_FragColor = vec4(vT.rgb, texture2D(map, vUv).a * vT.a); }',
    }))
    mesh.frustumCulled = false
    mesh.renderOrder = 5
    return { mesh, at, tint, list: Array.from({ length: MAX }, () => ({ age: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a: 0, c: 0 })), next: 0, debt: 0, wind: 0 }
  }, [])

  const spawn = (x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, a: number, c: number) => {
    Object.assign(pool.list[pool.next], { age: 0, life, x, y, z, vx, vy, vz, s0, s1, a, c })
    pool.next = (pool.next + 1) % MAX
  }

  useEffect(() => {
    const on = (e: string) => {
      if (e === 'crash') {
        for (let i = 0; i < 90; i++) {
          const a = Math.random() * 6.283, k = Math.random(), fire = i % 3 > 0
          spawn(sim.x + Math.cos(a) * 3, sim.y + 1 + k * 2, sim.z + Math.sin(a) * 3, Math.cos(a) * 26 * k, (fire ? 6 : 10) + Math.random() * 12, Math.sin(a) * 26 * k, fire ? 0.5 + Math.random() * 1.1 : 3 + Math.random() * 3, 3, fire ? 9 + Math.random() * 7 : 20 + Math.random() * 10, fire ? 0.9 : 0.55, fire ? FIRE : 0.07)
        }
      }
      if (e !== 'touchdown') return
      const rx = Math.cos(sim.hdg), rz = Math.sin(sim.hdg), fx = Math.sin(sim.hdg), fz = -Math.cos(sim.hdg)
      for (let i = 0; i < 44; i++) {
        const side = i % 2 ? 1.69 : -1.69, k = Math.random()
        spawn(sim.x + rx * side - fx * 1.2, sim.y + 0.3, sim.z + rz * side - fz * 1.2, fx * 30 * k + (Math.random() - 0.5) * 3, 0.5 + Math.random() * 1.6, fz * 30 * k + (Math.random() - 0.5) * 3, 1.2 + Math.random(), 0.6, 4 + Math.random() * 3, 0.34, 0.62)
      }
    }
    sim.listeners.add(on)
    return () => void sim.listeners.delete(on)
  })

  useFrame(({ camera }, dt) => {
    dt = Math.min(dt, 0.05)
    const s = sim, fx = Math.sin(s.hdg), fz = -Math.cos(s.hdg)
    // Jet wash kicks dust off the pavement edges behind the exhaust
    if (s.grounded && s.spool > 0.45) {
      pool.debt += dt * 46 * smooth(0.45, 1, s.spool)
      for (; pool.debt > 1; pool.debt--) {
        const back = 9 + Math.random() * 16, side = (Math.random() - 0.5) * 8
        spawn(s.x - fx * back - fz * side, s.y + 0.3, s.z - fz * back + fx * side, -fx * 22 - fz * side * 0.9, 0.6 + Math.random() * 1.6, -fz * 22 + fx * side * 0.9, 1.4 + Math.random() * 0.9, 1.4, 8 + Math.random() * 5, 0.13, 0.4)
      }
    }
    // A wreck keeps burning
    if (s.phase === 'CRASHED') {
      pool.debt += dt * 16
      for (; pool.debt > 1; pool.debt--) {
        const a = Math.random() * 6.283, r = Math.random() * 4, fire = Math.random() < 0.5
        spawn(s.x + Math.cos(a) * r, s.y + 0.8, s.z + Math.sin(a) * r, -1.5, fire ? 4 : 7, 0.5, fire ? 0.8 : 4.5, 2.4, fire ? 4.5 : 17, fire ? 0.9 : 0.8, fire ? FIRE : 0.05)
      }
    }
    // Light wind across the field
    if (camera.position.y - s.site.elev < 30) {
      pool.wind += dt * 7
      for (; pool.wind > 1; pool.wind--) {
        const a = Math.random() * 6.283, r = 14 + Math.random() * 60
        spawn(camera.position.x + Math.cos(a) * r, s.site.elev + 0.2 + Math.random() ** 2 * 1.4, camera.position.z + Math.sin(a) * r, -3.5 - Math.random() * 2, 0.1, 1.2, 4 + Math.random() * 3, 3, 9, 0.055, 0.5)
      }
    }
    pool.list.forEach((p, i) => {
      p.age += dt
      const t = clamp(p.age / p.life, 0, 1), drag = Math.exp(-dt * 1.1)
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      p.vx *= drag
      p.vz *= drag
      pool.at.setXYZW(i, p.x, p.y, p.z, t < 1 ? p.s0 + (p.s1 - p.s0) * Math.sqrt(t) : 0)
      const a = p.a * smooth(0, 0.12, t) * (1 - t)
      if (p.c === FIRE) pool.tint.setXYZW(i, 5 - 3.5 * t, 1.7 - 1.5 * t, 0.35 * (1 - t), a)
      else pool.tint.setXYZW(i, p.c * 1.12, p.c * 0.95, p.c * 0.78, a)
    })
    pool.at.needsUpdate = pool.tint.needsUpdate = true
  })
  return <primitive object={pool.mesh} />
}

const TRAIL = 70

/** Condensation ribbons off the wingtips under load. */
export const Vapour = () => {
  const trail = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const pos = new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 2 * 3), 3), alpha = new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 2), 1)
    const index: number[] = []
    for (let w = 0; w < 2; w++) for (let i = 0; i < TRAIL - 1; i++) { const a = (w * TRAIL + i) * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    g.setAttribute('position', pos)
    g.setAttribute('aAlpha', alpha)
    g.setIndex(index)
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute float aAlpha; varying float a; void main(){ a = aAlpha; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(0.95, 0.88, 0.82, a); }',
    }))
    mesh.frustumCulled = false
    mesh.renderOrder = 6
    return { mesh, pos, alpha, pts: [[], []] as { p: THREE.Vector3; a: number }[][], cut: 0, q: new THREE.Quaternion(), e: new THREE.Euler() }
  }, [])
  useFrame(() => {
    const s = sim
    if (trail.cut !== s.cut) { trail.cut = s.cut; trail.pts = [[], []] }
    const load = s.grounded ? 0 : clamp(Math.abs(Math.sin(s.bank)) * 0.55 + Math.abs(s.pitchRate) * 0.9 + s.burner * 0.12 - 0.22, 0, 0.5)
    trail.q.setFromEuler(trail.e.set(s.pitch, -s.hdg, -s.bank, 'YXZ'))
    for (let w = 0; w < 2; w++) {
      const list = trail.pts[w]
      list.unshift({ p: new THREE.Vector3(w ? 6.95 : -6.95, 1.78, 3).applyQuaternion(trail.q).add(trail.mesh.position.clone().set(s.x, s.y, s.z)), a: load })
      if (list.length > TRAIL) list.pop()
      for (let i = 0; i < TRAIL; i++) {
        const { p, a } = list[Math.min(i, list.length - 1)], k = (w * TRAIL + i) * 2, r = 0.05 + i * 0.006, f = a * (1 - i / TRAIL) ** 1.3 * smooth(0, 4, i)
        trail.pos.setXYZ(k, p.x, p.y + r, p.z)
        trail.pos.setXYZ(k + 1, p.x, p.y - r, p.z)
        trail.alpha.setX(k, f)
        trail.alpha.setX(k + 1, f)
      }
    }
    trail.pos.needsUpdate = trail.alpha.needsUpdate = true
  })
  return <primitive object={trail.mesh} />
}
