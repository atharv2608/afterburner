import { TAU } from './math.ts'

/** Shortest forward-only path made of a constant-radius turn, a straight, and another turn. */
export type Pose = { x: number; z: number; hdg: number }
export type Path = { start: Pose; r: number; segs: [turn: -1 | 0 | 1, len: number][]; length: number }

const mod = (a: number) => ((a % TAU) + TAU) % TAU

export const dubins = (a: Pose, b: Pose, r: number): Path => {
  // Work in a frame where +turn is a right turn (heading increasing, clockwise from north).
  const centre = (p: Pose, t: number): [number, number] => [p.x + t * r * Math.cos(p.hdg), p.z + t * r * Math.sin(p.hdg)]
  let best: Path | null = null
  for (const t1 of [1, -1] as const)
    for (const t2 of [1, -1] as const) {
      const [ax, az] = centre(a, t1), [bx, bz] = centre(b, t2)
      const d = Math.hypot(bx - ax, bz - az)
      const bearing = Math.atan2(bx - ax, -(bz - az))
      let hdg = bearing, straight = d
      if (t1 !== t2) {
        if (d < 2 * r) continue
        straight = Math.sqrt(d * d - 4 * r * r)
        hdg = bearing + t1 * Math.atan2(2 * r, straight)
      }
      const l1 = mod(t1 * (hdg - a.hdg)) * r, l2 = mod(t2 * (b.hdg - hdg)) * r
      const length = l1 + straight + l2
      if (!best || length < best.length) best = { start: a, r, segs: [[t1, l1], [0, straight], [t2, l2]], length }
    }
  return best!
}

/** Pose and signed curvature at distance `s`; continues straight past the end. */
export const samplePath = (p: Path, s: number): Pose & { k: number } => {
  let { x, z, hdg } = p.start
  let k = 0
  for (const [i, [turn, len]] of p.segs.entries()) {
    const last = i === p.segs.length - 1
    const d = Math.min(s, len)
    if (turn) {
      const cx = x + turn * p.r * Math.cos(hdg), cz = z + turn * p.r * Math.sin(hdg)
      hdg += (turn * d) / p.r
      x = cx - turn * p.r * Math.cos(hdg)
      z = cz - turn * p.r * Math.sin(hdg)
    } else {
      x += Math.sin(hdg) * d
      z -= Math.cos(hdg) * d
    }
    s -= d
    if (s <= 0) return { x, z, hdg, k: d < len ? turn / p.r : 0 }
    if (last) return { x: x + Math.sin(hdg) * s, z: z - Math.cos(hdg) * s, hdg, k: 0 }
    k = 0
  }
  return { x, z, hdg, k }
}
