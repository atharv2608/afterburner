import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { siteById } from '../data/destinations.ts'
import { damp, RAD, smooth } from '../sim/math.ts'
import { Build, type Kit } from './kit.tsx'
import { glowPoints } from './Runway.tsx'
import { stage } from './stage.ts'
import { truck } from './Structures.tsx'

const fuel = (k: Kit) => truck(k, 0, 0, 0, 'yellow'), cargo = (k: Kit) => truck(k, 0, 0, 0)
/** Stand-by and working positions in metres: right of the centreline, behind the stop mark. */
const RUNS = { fuel: [[50, 27], [11.5, 5]], cargo: [[56, -22], [12.5, -5.5]] } as const
const site = siteById('projects')

/** Ground vehicles and apron lights at the Mission Archives, driven by the project demos. */
export const Crew = () => {
  const trucks = { fuel: useRef<THREE.Group>(null!), cargo: useRef<THREE.Group>(null!) }
  const at = useRef({ fuel: 0, cargo: 0, lit: 0 }).current
  const lights = useMemo(() => {
    const p: number[] = [], c: number[] = []
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2
      p.push(Math.cos(a) * 21, 0.3, Math.sin(a) * 21)
      c.push(0.35, 0.75, 1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3))
    return new THREE.Points(g, glowPoints(2.6))
  }, [])
  useFrame((_, dt) => {
    for (const k of ['fuel', 'cargo'] as const) {
      const step = Math.min(dt, 0.1) / 2.6
      at[k] += Math.max(-step, Math.min(step, stage[k] - at[k]))
      const [[x0, z0], [x1, z1]] = RUNS[k], t = smooth(0, 1, at[k])
      trucks[k].current.position.set(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t)
      trucks[k].current.rotation.y = Math.atan2(x0 - x1, z0 - z1)
    }
    at.lit = damp(at.lit, stage.lights ? 1 : 0, 2.2, dt)
    lights.geometry.setDrawRange(0, Math.round(at.lit * 32)) // they come on one after another
  })
  return (
    <group position={[site.x, site.elev, site.z]} rotation-y={-site.hdg * RAD}>
      <group ref={trucks.fuel}><Build kit={fuel} /></group>
      <group ref={trucks.cargo}><Build kit={cargo} /></group>
      <primitive object={lights} />
    </group>
  )
}
