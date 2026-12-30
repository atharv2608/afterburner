import type { Object3D } from 'three'
import { sim } from '../sim/sim.ts'

/** Parts of the jet that can be pulled apart on the ground. */
export type PartGroup = 'body' | 'canopy' | 'hud' | 'controls' | 'tail' | 'engines' | 'gear'
export type View = { az: number; el: number; dist: number; lift: number; shift: number; fov: number }

const rest = () => ({
  /** How far each group is pulled off the airframe: 0 fitted, 1 clearly apart. */
  apart: { body: 0, canopy: 0, hud: 0, controls: 0, tail: 0, engines: 0, gear: 0 } as Record<PartGroup, number>,
  view: null as View | null,
  /** 0 parked out of the way, 1 at the jet. */
  fuel: 0, cargo: 0,
  lights: false,
  /** Radio static, 0..1 */
  static: 0,
})
/** What the hands-on exhibits ask of the 3D scene. Written by the interface, read every frame by the scene. */
export const stage = rest()
export const clearStage = () => {
  Object.assign(stage, rest())
  sim.runup = false
}
/** Where each group currently is, for labels that follow it. */
export const anchors: Partial<Record<PartGroup, Object3D>> = {}
