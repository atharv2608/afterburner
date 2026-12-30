import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { BASE, type Site, SITES } from '../data/destinations.ts'
import { RAD } from '../sim/math.ts'
import { sim } from '../sim/sim.ts'
import { Build, Swatches, type Kit } from './kit.tsx'
import { Runway } from './Runway.tsx'

/*
 * Local frame for every site: x is metres to the right of the runway centreline, z is metres behind
 * the point where the jet stops (so -z is ahead of it), y is up from the pad.
 */

const hangar = (k: Kit, x: number, z: number, w = 58, d = 62, h = 19) => {
  k.vault('metal', 'metal', w, h, d, x, z)
  const back: [number, number][] = []
  for (let i = 0; i <= 40; i++) back.push([Math.cos((i / 40) * Math.PI) * (w / 2 - 0.3), Math.sin((i / 40) * Math.PI) * (h - 0.3)])
  k.wall('metal', back, 0.5, x + 0, z + d / 2 - 0.6)
  k.box('concrete', 2.2, 2.4, d + 2, x - w / 2, 0, z).box('concrete', 2.2, 2.4, d + 2, x + w / 2, 0, z)
  k.box('slab', w, 0.12, d + 14, x, 0, z - 6)
  // Sliding doors parked half open, steel ribs, strip lights
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) k.box('steel', 9, h * (0.62 - i * 0.12), 0.35, x + s * (w / 2 - 6.5 - i * 1.5), 0.1, z - d / 2 - 0.6 - i * 0.5)
  for (let i = 0; i <= 6; i++) k.add('steel', new THREE.TorusGeometry(1, 0.012, 5, 40, Math.PI).scale(w / 2 - 0.9, h - 0.9, 14), [x, 0, z - d / 2 + 2 + (i * (d - 4)) / 6])
  for (const s of [-0.5, 0, 0.5]) for (let i = 0; i < 5; i++) k.box('warm', 0.5, 0.14, 6, x + s * w * 0.62, h * Math.sqrt(1 - (s * 1.24) ** 2) - 1.9, z - d / 2 + 7 + i * 12)
}

const mast = (k: Kit, x: number, z: number, h = 22) => {
  k.cyl('steel', 0.32, 0.18, h, x, 0, z, 10).box('steel', 3.6, 0.25, 0.4, x, h, z).box('concrete', 1.4, 0.8, 1.4, x, 0, z)
  for (const o of [-1.3, 0, 1.3]) k.box('dark', 0.9, 0.7, 0.5, x + o, h + 0.2, z).box('warm', 0.7, 0.5, 0.06, x + o, h + 0.3, z - 0.29)
}

export const truck = (k: Kit, x: number, z: number, ry: number, mat: 'white' | 'yellow' = 'white') => {
  const at = (dx: number, dz: number) => [x + dx * Math.cos(ry) + dz * Math.sin(ry), z - dx * Math.sin(ry) + dz * Math.cos(ry)] as const
  const b = (m: Parameters<Kit['box']>[0], w: number, h: number, d: number, dx: number, y: number, dz: number) => { const [a, c] = at(dx, dz); k.box(m, w, h, d, a, y, c, ry) }
  b(mat, 2.3, 1.7, 2, 0, 0.6, -2.7)
  b('glass', 2.1, 0.7, 1.3, 0, 1.6, -3.1)
  b('dark', 2.2, 0.35, 6.6, 0, 0.5, 0)
  b(mat, 2.35, 1.9, 4.3, 0, 0.85, 1)
  for (const dx of [-1, 1]) for (const dz of [-2.5, 1, 2.2]) { const [a, c] = at(dx, dz); k.add('dark', new THREE.CylinderGeometry(0.46, 0.46, 0.35, 16), [a, 0.46, c], [0, ry, Math.PI / 2]) }
}

const crates = (k: Kit, x: number, z: number) => {
  for (const [dx, dz, y, s] of [[0, 0, 0, 1.6], [1.9, 0.3, 0, 1.6], [0.8, 0.2, 1.6, 1.4], [-2.2, 0.8, 0, 1.2], [0.2, 2.1, 0, 1.5]]) k.box(dz > 1 ? 'yellow' : 'dark', s, s * 0.85, s, x + dx, y * 0.85, z + dz, dx * 0.2)
}

const lattice = (k: Kit, x: number, z: number, h: number, w: number) => {
  const at = (y: number, i: number): [number, number, number] => {
    const r = (w / 2) * (1 - (y / h) * 0.78), a = (i * Math.PI) / 2 + Math.PI / 4
    return [x + Math.cos(a) * r * 1.414, y, z + Math.sin(a) * r * 1.414]
  }
  const n = Math.round(h / 5)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < 4; i++) {
      const y0 = (j / n) * h, y1 = ((j + 1) / n) * h
      k.beam('steel', 0.16, at(y0, i), at(y1, i)).beam('steel', 0.08, at(y0, i), at(y1, i + 1)).beam('steel', 0.08, at(y1, i), at(y1, i + 1))
    }
  k.cyl('steel', 0.1, 0.05, 7, x, h, z, 6)
  k.add('red', new THREE.SphereGeometry(0.45, 12, 8), [x, h + 7, z]).add('red', new THREE.SphereGeometry(0.3, 12, 8), [x, h * 0.5, z + w * 0.3])
}

const dish = (k: Kit, x: number, z: number, r: number, tilt: number, ry: number) => {
  const pts = Array.from({ length: 15 }, (_, i) => new THREE.Vector2((i / 14) * r, (i / 14) ** 2 * r * 0.32))
  const hub = r * 0.92 + 2
  k.cyl('concrete', r * 0.42, r * 0.34, 3, x, 0, z, 24).cyl('white', r * 0.17, r * 0.14, hub - 3, x, 3, z, 20)
  const e = new THREE.Euler(tilt, ry, 0, 'YXZ'), q = new THREE.Quaternion().setFromEuler(e), xyz = new THREE.Euler().setFromQuaternion(q)
  const rot: [number, number, number] = [xyz.x, xyz.y, xyz.z]
  const at = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c).applyQuaternion(q).add(new THREE.Vector3(x, hub + 0.6, z)).toArray() as [number, number, number]
  k.add('white', new THREE.LatheGeometry(pts, 48), at(0, 0, 0), rot).add('steel', new THREE.TorusGeometry(r, 0.12, 6, 48).rotateX(Math.PI / 2), at(0, r * 0.32, 0), rot)
  for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3; k.beam('steel', 0.09, at(Math.cos(a) * r * 0.8, r * 0.22, Math.sin(a) * r * 0.8), at(0, r * 0.86, 0)) }
  k.add('dark', new THREE.CylinderGeometry(0.5, 0.35, 1.2, 12), at(0, r * 0.86, 0), rot)
}

const base = (k: Kit) => {
  k.box('slab', 190, 0.06, 560, 150, 0, 590)
  for (const z of [400, 500, 600, 700, 800]) hangar(k, 190, z)
  for (let z = 340; z <= 860; z += 104) mast(k, 78, z, 24)
  // Old control building on the opposite side
  k.box('concrete', 26, 9, 18, -150, 0, 300).box('glass', 24, 3.2, 0.3, -150, 4.6, 290.9).cyl('concrete', 4.6, 4, 24, -150, 9, 300, 20)
  k.cyl('glass', 6.4, 7.8, 4.6, -150, 33, 300, 10).cyl('dark', 8.4, 8, 1, -150, 37.6, 300, 10).cyl('dark', 6.2, 6.2, 0.7, -150, 32.4, 300, 10).cyl('steel', 0.15, 0.05, 10, -150, 38.6, 300, 8)
  k.add('red', new THREE.SphereGeometry(0.4, 10, 8), [-150, 48.8, 300])
  for (let i = 0; i < 4; i++) k.cyl('white', 8, 8, 9, -118 - (i % 2) * 22, 0, 370 + (i >> 1) * 24, 40).cyl('steel', 8.1, 7.6, 0.5, -118 - (i % 2) * 22, 9, 370 + (i >> 1) * 24, 40)
  truck(k, 66, 118, 0.3)
  truck(k, 74, 131, 0.45, 'yellow')
  truck(k, 92, 330, 1.2)
  crates(k, 84, 150)
}

const experience = (k: Kit) => {
  k.box('slab', 150, 0.06, 150, 92, 0, 0)
  // The big one: open toward the runway, engine stands and gantries glowing inside
  const g = Object.assign(Object.create(Object.getPrototypeOf(k)), { parts: new Map() }) as Kit
  hangar(g, 0, 0, 74, 72, 27)
  g.box('steel', 60, 0.8, 1.2, 0, 17, 0).box('yellow', 4, 1.6, 2.4, 8, 15.6, 0).beam('steel', 0.06, [8, 15.6, 0], [8, 8, 0])
  for (const x of [-20, -7, 7, 20]) {
    g.box('yellow', 3.2, 0.5, 6, x, 0.6, 8).box('steel', 0.4, 1.4, 5, x - 1.2, 1, 8).box('steel', 0.4, 1.4, 5, x + 1.2, 1, 8)
    g.add('steel', new THREE.CylinderGeometry(1.15, 0.95, 5.4, 28), [x, 3.1, 8], [Math.PI / 2, 0, 0]).add('dark', new THREE.CylinderGeometry(0.92, 0.92, 5.6, 28), [x, 3.1, 8], [Math.PI / 2, 0, 0])
  }
  for (let i = 0; i < 7; i++) g.box('dark', 3.4, 2.4, 1.2, -26 + i * 8.6, 0.1, 32).box('cool', 2.8, 1.1, 0.08, -26 + i * 8.6, 2.9, 31.6)
  g.box('concrete', 16, 11, 44, 47, 0, 6).box('glass', 0.3, 7.6, 38, 55.2, 1.8, 6).box('glass', 13, 7.2, 0.3, 47, 1.8, -16.2)
  for (const [mat, list] of g.parts) for (const q of list) {
    // Turn the hangar to face the runway
    q.rotateY(Math.PI / 2).translate(96, 0, -30)
    k.parts.set(mat, [...(k.parts.get(mat) ?? []), q])
  }
  truck(k, 38, 34, -0.7, 'yellow')
  truck(k, 48, 44, 0.5)
  crates(k, 46, -78)
  for (const z of [-84, 60]) mast(k, 34, z)
}

const skills = (k: Kit) => {
  k.box('slab', 150, 0.06, 140, 96, 0, -14)
  // Stacked laboratory volumes with a full-height glass front
  k.box('white', 46, 15, 58, 104, 0, -22).box('glass', 0.4, 11, 52, 80.9, 2, -22).box('white', 34, 9, 40, 100, 15, -28).box('glass', 0.4, 6, 35, 82.9, 16.4, -28)
  k.box('white', 58, 1.2, 66, 100, 15, -22).box('dark', 46, 0.8, 50, 98, 24, -28)
  for (let i = 0; i < 9; i++) k.box('steel', 1.2, 15, 0.35, 78.5, 0, -48 + i * 6.5)
  for (const z of [-40, -28, -16]) k.cyl('steel', 1.6, 1.6, 2.2, 104, 24.8, z, 20)
  // Radome
  k.cyl('concrete', 13, 13, 5, 92, 0, 36, 40).add('white', new THREE.IcosahedronGeometry(14, 3), [92, 13.5, 36])
  // Closed-circuit wind tunnel
  for (const [r0, r1, h, z] of [[7, 7, 16, -96], [7, 3.4, 12, -110], [3.4, 3.4, 12, -122], [3.4, 6, 14, -135]]) k.add('steel', new THREE.CylinderGeometry(r1, r0, h, 36), [98, 8, z], [-Math.PI / 2, 0, 0])
  for (const z of [-92, -106, -122, -136]) k.box('concrete', 5, 3.5, 2.4, 98, 0, z)
  // Solar field
  for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) k.add('solar', new THREE.BoxGeometry(9, 0.2, 5), [142 + i * 11, 2.2, -78 + j * 13], [0.42, 0, 0]).cyl('steel', 0.14, 0.14, 2, 142 + i * 11, 0, -78 + j * 13, 6)
  truck(k, 48, 22, 0.2)
  for (const z of [-74, 58]) mast(k, 36, z)
}

const projects = (k: Kit) => {
  k.box('slab', 130, 0.06, 120, 88, 0, -10)
  // A monolithic vault sunk into an earth berm
  k.wall('earth', [[-64, 0], [-44, 14], [-26, 23], [26, 24], [46, 15], [68, 0]], 60, 92, -10, Math.PI / 2)
  k.box('concrete', 26, 21, 40, 88, 0, -10).box('concrete', 34, 3, 46, 88, 21, -10)
  for (const z of [-34, 14]) k.wall('concrete', [[0, 0], [0, 21], [6, 21], [30, 5], [30, 0]], 2.4, 76, z + 1.2, Math.PI)
  k.box('dark', 0.8, 12, 16, 74.8, 0, -10)
  for (const z of [-18.6, -1.4]) k.box('warm', 0.25, 13, 0.4, 74.6, 0, z)
  k.box('warm', 0.25, 0.4, 17.6, 74.6, 13, -10)
  for (let i = 0; i < 5; i++) k.box('steel', 0.3, 11, 0.5, 74.3, 0.5, -16 + i * 3)
  k.box('dark', 0.5, 2.2, 12, 74.7, 16, -10)
  // Archive igloos in a row
  for (let i = 0; i < 5; i++) {
    const z = 62 + i * 27
    k.add('earth', new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(20, 8.5, 12.5), [92, 0, z])
    k.box('concrete', 3, 6.5, 15, 73.5, 0, z).box('steel', 0.4, 4.6, 6, 71.9, 0, z).box('warm', 0.2, 0.25, 6, 71.8, 5.1, z)
  }
  truck(k, 44, 22, 1.3)
  crates(k, 62, -42)
  for (const z of [-66, 40]) mast(k, 38, z)
}

const achievements = (k: Kit) => {
  k.box('slab', 110, 0.06, 110, 84, 0, -20)
  k.box('concrete', 40, 9, 34, 88, 0, -26).box('glass', 0.4, 5.4, 30, 67.9, 2, -26).box('dark', 43, 1, 37, 88, 9, -26)
  // Tapered shaft with a flared cab
  k.cyl('concrete', 7.4, 5, 52, 84, 9, -26, 40)
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + 0.4; k.box('glass', 0.9, 44, 1.6, 84 + Math.cos(a) * 5.9, 11, -26 + Math.sin(a) * 5.9, -a) }
  k.cyl('white', 5.2, 11, 5, 84, 60, -26, 48).cyl('white', 11.6, 11.6, 1, 84, 65, -26, 48).cyl('glass', 9.4, 11.6, 6.4, 84, 66, -26, 24).cyl('dark', 12.6, 12, 1.3, 84, 72.4, -26, 48)
  k.add('steel', new THREE.TorusGeometry(11.4, 0.07, 6, 60).rotateX(Math.PI / 2), [84, 67.1, -26])
  k.add('white', new THREE.SphereGeometry(2.6, 24, 16), [84, 76, -26]).cyl('steel', 0.2, 0.06, 13, 89, 73.7, -26, 8).cyl('steel', 0.15, 0.05, 9, 79, 73.7, -22, 8)
  k.add('red', new THREE.SphereGeometry(0.45, 12, 8), [89, 87, -26])
  truck(k, 50, 18, -0.4)
  truck(k, 58, 26, -0.2, 'yellow')
  for (const z of [-80, 36]) mast(k, 36, z)
}

const about = (k: Kit) => {
  k.box('slab', 96, 0.06, 100, 78, 0, -14)
  // Long, low pavilion: floating roof planes over warm glass
  k.box('concrete', 30, 1, 70, 84, 0, -16)
  k.box('warm', 0.2, 3.2, 52, 91, 1.4, -16).box('glass', 0.3, 5.2, 54, 72.4, 1, -16).box('glass', 20, 5.2, 0.3, 82.4, 1, -43).box('glass', 20, 5.2, 0.3, 82.4, 1, 11)
  k.box('dark', 38, 0.9, 74, 81, 6.2, -16).box('white', 38.6, 0.25, 74.6, 81, 7.1, -16)
  k.box('concrete', 9, 11, 16, 92, 0, -32).box('glass', 14, 4, 26, 86, 7.4, -6).box('dark', 18, 0.6, 30, 86, 11.4, -6)
  for (let i = 0; i < 8; i++) k.box('steel', 0.3, 5.4, 0.3, 64.5, 0.9, -49 + i * 9.4)
  // Fire pit terrace
  k.cyl('concrete', 5, 5, 0.6, 56, 0, 6, 32).cyl('dark', 3.4, 3.4, 0.7, 56, 0.05, 6, 32).cyl('warm', 1, 0.6, 0.9, 56, 0.6, 6, 12)
  for (let i = 0; i < 5; i++) { const a = 0.6 + i * 1.05; k.box('dark', 1.6, 0.55, 0.6, 56 + Math.cos(a) * 7, 0, 6 + Math.sin(a) * 7, -a + Math.PI / 2) }
  for (let i = 0; i < 9; i++) k.box('warm', 0.22, 0.7, 0.22, 46, 0, -52 + i * 9)
  truck(k, 60, 34, 0.9)
}

const contact = (k: Kit) => {
  k.box('slab', 130, 0.06, 130, 98, 0, -22)
  dish(k, 92, -40, 15, 0.75, -1.1)
  dish(k, 118, 6, 11, 0.6, -0.7)
  dish(k, 78, 22, 6.5, 0.9, -1.5)
  dish(k, 136, -52, 11, 0.7, -1)
  k.box('concrete', 14, 6.5, 26, 70, 0, -6).box('glass', 0.3, 3.4, 22, 62.9, 1.6, -6).box('dark', 16, 0.8, 28, 70, 6.5, -6)
  for (const z of [-14, -8, -2]) k.box('steel', 2.4, 1.4, 2.4, 70, 7.3, z)
  lattice(k, 104, -84, 66, 11)
  lattice(k, 140, 34, 42, 8)
  truck(k, 48, 20, 0.3)
  for (const z of [-70, 46]) mast(k, 36, z)
}

const BUILDERS: Record<Site['id'], (k: Kit) => void> = { base, experience, skills, projects, achievements, about, contact }

export const SiteGroup = ({ site }: { site: Site }) => {
  const group = useRef<THREE.Group>(null!)
  // Level of detail: small far-off structures disappear into haze anyway
  useFrame(() => {
    group.current.visible = Math.hypot(sim.x - site.x, sim.z - site.z) < 6500
  })
  return (
    <>
      <Runway site={site} />
      <group ref={group} position={[site.x, site.elev, site.z]} rotation-y={-site.hdg * RAD}>
        <Build kit={BUILDERS[site.id]} />
      </group>
    </>
  )
}

/** The home base is built immediately; destinations stream in one at a time once the visitor is up and running. */
export const Structures = () => {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (n >= SITES.length) return
    const id = setTimeout(() => setN(n + 1), n ? 350 : 1200)
    return () => clearTimeout(id)
  }, [n])
  return <><Swatches />{[BASE, ...SITES.slice(0, n)].map((s) => <SiteGroup key={s.id} site={s} />)}</>
}
