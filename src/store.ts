import { create } from 'zustand'
import type { SectionId, SiteId } from './data/destinations.ts'
import { type Phase, sim } from './sim/sim.ts'

export type Quality = 'high' | 'low'
/** Steps taken, in order, when the frame rate drops. Low quality starts at the last one. */
export const TIERS = [{ dpr: 1.5, ao: true }, { dpr: 1.25, ao: true }, { dpr: 1, ao: true }, { dpr: 1, ao: false }, { dpr: 0.8, ao: false }]
export const firstTier = (q: Quality) => (q === 'high' ? 0 : 3)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
export const TOUCH = matchMedia('(pointer: coarse)').matches
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem('afterburner') ?? '{}') as Partial<{ muted: boolean; quality: Quality; calm: boolean; invert: boolean }>
  } catch {
    return {}
  }
})()

const quality = saved.quality ?? (TOUCH ? 'low' : 'high')

type State = {
  phase: Phase
  /** Portfolio section open for reading, independent of what the jet is doing. */
  dossier: SectionId | null
  paused: boolean
  radar: boolean
  cockpit: boolean
  /** Site currently under the reticle. */
  locked: SiteId | null
  target: SiteId | null
  radio: string | null
  loaded: boolean
  lite: boolean
  muted: boolean
  quality: Quality
  tier: number
  calm: boolean
  invert: boolean
  set: (p: Partial<State>) => void
}

export const useStore = create<State>((set) => ({
  phase: sim.phase,
  dossier: null, paused: false, radar: false, cockpit: false,
  locked: null, target: null, radio: null, loaded: false, lite: false,
  muted: saved.muted ?? false,
  quality,
  tier: firstTier(quality),
  calm: saved.calm ?? reduced,
  invert: saved.invert ?? false,
  set,
}))

useStore.subscribe((s, p) => {
  if (s.muted !== p.muted || s.quality !== p.quality || s.calm !== p.calm || s.invert !== p.invert)
    try {
      localStorage.setItem('afterburner', JSON.stringify({ muted: s.muted, quality: s.quality, calm: s.calm, invert: s.invert }))
    } catch { /* private browsing: settings just don't persist */ }
})
sim.listeners.add((e) => (e === 'phase' || e === 'target') && useStore.setState({ phase: sim.phase, target: sim.target }))
