import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { SITES } from '../data/destinations.ts'
import { clamp, smooth } from '../sim/math.ts'
import { linePoint, remaining, sim } from '../sim/sim.ts'
import { terrainHeight } from '../sim/world.ts'
import { canvasTexture } from './assets.ts'

const COUNT = 44, GAP = 34
const GO = new THREE.Color(0.16, 0.95, 0.42), WARN = new THREE.Color(1.15, 0.62, 0.05), STOP = new THREE.Color(1.3, 0.1, 0.06)

/**
 * The racing line: chevrons along the approach, coloured like a braking assist.
 * Green can be reached at the current speed, amber needs braking soon, red needs it now.
 */
export const RacingLine = () => {
  const mesh = useMemo(() => {
    const w = 7, d = 6, t = 4.2
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -d, -w, 0, 0, -w, 0, t, 0, 0, -d + t, w, 0, 0, w, 0, t], 3))
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 5, 0, 5, 4])
    const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false }), COUNT)
    for (let i = 0; i < COUNT; i++) m.setColorAt(i, GO)
    m.frustumCulled = false
    m.renderOrder = 6
    m.count = 0
    return m
  }, [])
  const o = useMemo(() => new THREE.Object3D(), []), c = useMemo(() => new THREE.Color(), [])
  useFrame(() => {
    const s = sim, l = s.phase === 'FLIGHT' || s.phase === 'TAKEOFF' ? s.line : null
    mesh.count = l ? COUNT : 0
    if (!l) return
    const r0 = remaining(l)
    // Marks are fixed to the ground track, so they stream past at true speed
    const first = Math.floor((r0 - 30) / GAP) * GAP
    o.rotation.order = 'YXZ'
    for (let i = 0; i < COUNT; i++) {
      const r = first - i * GAP, p = linePoint(l, Math.max(r, -200)), ahead = r0 - r
      const q = linePoint(l, Math.max(r - 12, -200))
      // Just below the path in the air, so it leads the eye without hiding the runway
      o.position.set(p.x, Math.max(p.y - 3.5, terrainHeight(p.x, p.z) + 0.4), p.z)
      o.rotation.set(r < 0 ? 0 : Math.atan2(q.y - p.y, 12) + 0.16, -p.hdg, 0)
      o.scale.setScalar(r < -200 ? 0 : smooth(20, 90, ahead) * (1 + ahead / 900) * (1 - smooth(COUNT * GAP * 0.8, COUNT * GAP, ahead)))
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
      const brake = (s.speed ** 2 - (p.max * 1.03) ** 2) / (2 * Math.max(ahead - 40, 20)) // m/s² needed from here
      mesh.setColorAt(i, c.copy(GO).lerp(WARN, clamp((brake - 3) / 4, 0, 1)).lerp(STOP, clamp((brake - 8) / 4, 0, 1)))
    }
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
  })
  return <primitive object={mesh} />
}

const sign = (text: string) => {
  const paint = (g: CanvasRenderingContext2D) => {
    g.clearRect(0, 0, 1024, 192)
    g.fillStyle = '#fff'
    g.font = '680 132px "Archivo Variable", system-ui, sans-serif'
    if ('fontStretch' in g) g.fontStretch = 'expanded'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.shadowColor = 'rgba(20, 24, 32, 0.75)' // keeps white letters readable against bright cloud
    g.shadowBlur = 16
    g.fillText(text, 512, 100, 980)
  }
  const map = canvasTexture(1024, 192, paint)
  void document.fonts.load('680 132px "Archivo Variable"').then(() => {
    paint((map.image as HTMLCanvasElement).getContext('2d')!)
    map.needsUpdate = true
  }, () => {}) // the fallback font is already painted
  return map
}

/** Section names hanging in the sky above each destination. */
export const SkySigns = () => {
  const signs = useMemo(() => SITES.map((site) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1024 / 192, 1), new THREE.MeshBasicMaterial({ map: sign(site.section), color: new THREE.Color(1.42, 1.4, 1.36), transparent: true, depthWrite: false, fog: false }))
    mesh.position.set(site.x, site.elev + 250, site.z)
    mesh.renderOrder = 7
    return mesh
  }), [])
  useEffect(() => () => signs.forEach((m) => { (m.material as THREE.MeshBasicMaterial).map?.dispose(); m.material.dispose(); m.geometry.dispose() }), [signs])
  useFrame(({ camera }) => {
    for (const [i, m] of signs.entries()) {
      const d = m.position.distanceTo(camera.position)
      m.quaternion.copy(camera.quaternion) // upright on screen even in a bank, so it always reads
      m.scale.setScalar(Math.max(56, d * 0.05)) // real size nearby, never too small to read far away
      // Close to landing, its own name steps back behind the instructions
      const landing = sim.phase === 'FLIGHT' && sim.target === SITES[i].id ? smooth(1900, 2900, d) * 0.8 + 0.2 : 1
      m.material.opacity = 0.94 * smooth(120, 420, d) * landing
    }
  })
  return signs.map((m) => <primitive key={m.uuid} object={m} />)
}
