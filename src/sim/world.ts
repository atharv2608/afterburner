import { ALL_SITES, type Site } from '../data/destinations.ts'
import { lerp, RAD, smooth } from './math.ts'

const hash = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
export const noise = (x: number, y: number) => {
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = x - ix, fy = y - iy
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), u), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v)
}
const fbm = (x: number, y: number, oct: number, ridged = false) => {
  let sum = 0, amp = 0.5
  for (let i = 0; i < oct; i++) {
    const n = noise(x, y)
    sum += amp * (ridged ? (1 - Math.abs(n * 2 - 1)) ** 2 : n)
    ;[x, y] = [x * 1.6 + y * 1.2 + 17.3, y * 1.6 - x * 1.2 + 9.1]
    amp *= 0.5
  }
  return sum
}

export const forward = (hdgDeg: number): [number, number] => [Math.sin(hdgDeg * RAD), -Math.cos(hdgDeg * RAD)]

/** Point `along` metres ahead of a site's stop point and `right` metres to its right. */
export const siteToWorld = (s: Site, right: number, along: number): [number, number] => {
  const [fx, fz] = forward(s.hdg)
  return [s.x + fx * along - fz * right, s.z + fz * along + fx * right]
}

const pads = ALL_SITES.map((s) => {
  const [fx, fz] = forward(s.hdg)
  return { s, fx, fz, inner: s.id === 'base' ? 420 : 210, outer: s.id === 'base' ? 1050 : 680 }
})

/** Distance from (x,z) to the segment running from -back to +ahead along a site's runway. */
const capsule = (p: (typeof pads)[number], x: number, z: number, back: number, ahead: number) => {
  const dx = x - p.s.x, dz = z - p.s.z
  const t = Math.min(ahead, Math.max(-back, dx * p.fx + dz * p.fz))
  return Math.hypot(dx - p.fx * t, dz - p.fz * t)
}

export const terrainHeight = (x: number, z: number) => {
  const r = Math.hypot(x, z)
  let h = fbm(x / 1000 + 3.7, z / 1000 - 8.2, 5) * 210 - 70
  const rim = smooth(3900, 6900, r)
  if (rim > 0) h += rim * (fbm(x / 2300 + 40, z / 2300 + 11, 6, true) * 1500 + 60)
  for (const p of pads) {
    // Keep each approach path clear, then level the pad itself.
    const corridor = 1 - smooth(140, 620, capsule(p, x, z, p.s.back + 1300, p.s.ahead + 700))
    if (corridor > 0) h = lerp(h, Math.min(h, p.s.elev), corridor)
    const flat = 1 - smooth(p.inner, p.outer, capsule(p, x, z, p.s.back, p.s.ahead))
    if (flat > 0) h = lerp(h, p.s.elev, flat)
  }
  return h
}

/** The runway under a point, if any, including a little of its shoulder. */
export const runwayAt = (x: number, z: number) =>
  ALL_SITES.find((s) => {
    const [fx, fz] = forward(s.hdg), dx = x - s.x, dz = z - s.z
    const along = dx * fx + dz * fz
    return along > -s.back && along < s.ahead && Math.abs(-dx * fz + dz * fx) < s.width / 2 + 4
  })

/** Tall structures, as [right, along, radius, height] relative to their site. */
const STRUCTURES: Record<Site['id'], [number, number, number, number][]> = {
  base: [[170, -420, 130, 32], [170, -760, 130, 32], [-150, -300, 40, 46]],
  experience: [[92, 30, 60, 34]],
  skills: [[98, 20, 68, 42]],
  projects: [[98, 20, 68, 34]],
  achievements: [[84, 30, 40, 84]],
  about: [[84, 20, 60, 22]],
  contact: [[98, 30, 68, 70]],
}
const obstacles = ALL_SITES.flatMap((s) =>
  STRUCTURES[s.id].map(([right, along, r, h]) => {
    const [x, z] = siteToWorld(s, right, along)
    return { x, z, r, h }
  }),
)

/** Lowest surface the jet may occupy: terrain plus soft domes over buildings, so collision never kicks. */
export const floorAt = (x: number, z: number) => {
  let bump = 0
  for (const o of obstacles) bump = Math.max(bump, o.h * (1 - smooth(o.r, o.r + 28, Math.hypot(x - o.x, z - o.z))))
  return terrainHeight(x, z) + bump
}
