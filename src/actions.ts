import { sfx, wakeAudio } from './audio.ts'
import type { SectionId, SiteId } from './data/destinations.ts'
import { siteById } from './data/destinations.ts'
import { cancelAutopilot, depart, flyTo, input, park, respawn, setTarget, sim, skip } from './sim/sim.ts'
import { TOUCH, useStore } from './store.ts'

const get = useStore.getState
const set = useStore.setState

let radioTimer = 0
export const say = (text: string, seconds = 4.5) => {
  sfx.radio()
  clearTimeout(radioTimer)
  set({ radio: text })
  radioTimer = window.setTimeout(() => set({ radio: null }), seconds * 1000)
}

const fade = (run: () => void) => {
  document.documentElement.classList.add('cut')
  setTimeout(() => {
    run()
    setTimeout(() => document.documentElement.classList.remove('cut'), 90)
  }, 230)
}

export const isCinematic = () => ['ENGINE_RUNNING', 'TAKEOFF', 'DESTINATION_SELECTED', 'LANDING'].includes(sim.phase)
export const doSkip = () => isCinematic() && fade(() => skip(sim))

export const openSection = (id: SectionId) => set({ dossier: id, paused: false, radar: false })
export const closeSection = () => {
  set({ dossier: null })
  ;(document.activeElement as HTMLElement | null)?.blur?.() // so Space goes back to the jet, not the last button
}

/** Set course: the guidance line leads there, and the visitor flies it. */
export const travel = (id: SiteId) => {
  wakeAudio()
  closeSection()
  set({ radar: false, paused: false })
  if (sim.phase === 'CRASHED' || (sim.site.id === id && sim.grounded)) return
  if (sim.phase === 'DESTINATION_SELECTED' || sim.phase === 'LANDING') return void (flyTo(sim, id) && onEngaged(id))
  setTarget(sim, id)
  if (sim.phase === 'DESTINATION_CONTENT') depart(sim)
  if (sim.phase === 'RUNWAY_IDLE') say(`Course set for ${siteById(id).name}. Start the engine when ready.`)
}

/** Hands the approach to the autopilot, or takes it back. */
export const toggleAutopilot = () => {
  if (sim.phase === 'DESTINATION_SELECTED') return release()
  if (sim.phase !== 'FLIGHT') return
  const id = sim.target
  if (id && flyTo(sim, id)) onEngaged(id)
}
const release = () => {
  cancelAutopilot(sim)
  say('Autopilot off. You have control.', 2.5)
}

/** After a crash: back to the approach or the runway, optionally letting the autopilot finish the landing. */
export const retry = (auto = false) => fade(() => {
  respawn(sim)
  if (auto) toggleAutopilot()
})

export const takeOff = () => {
  closeSection()
  depart(sim)
}
export const togglePause = () => set((s) => ({ paused: !s.paused, radar: false }))
export const toggleRadar = () => {
  if (!get().radar) sfx.radar()
  set((s) => ({ radar: !s.radar }))
}

const onEngaged = (id: SiteId) => {
  say(siteById(id).radio)
  if (get().calm) doSkip()
}

sim.listeners.add((e) => {
  if (e === 'ignition') say(TOUCH ? 'Cleared for takeoff. Hold Throttle, then drag up.' : "Runway clear. You're cleared for takeoff. She's all yours.")
  if (e === 'target' && sim.target && (sim.phase === 'FLIGHT' || sim.phase === 'TAKEOFF')) {
    const to = siteById(sim.target)
    say(`${to.id === 'base' ? 'Heading home' : `Course: ${to.section}`}. Follow the green line${TOUCH ? '' : ', or press E in the air for autopilot'}.`)
  }
  if (e === 'boundary') say('Leaving airspace. Turning you back toward base.')
  if (e === 'touchdown' && sim.phase === 'FLIGHT') say('Touchdown. On the brakes.', 3)
  if (e === 'stopped') fade(() => park(sim))
  if (e === 'crash') set({ radar: false, radio: null })
  if (e === 'arrived' && sim.site.id !== 'base') !HANDS_ON.has(sim.site.id) && setTimeout(() => sim.phase === 'DESTINATION_CONTENT' && set({ dossier: sim.site.id as SectionId }), 700)
  if (e === 'arrived' && sim.site.id === 'base') say(siteById('base').radio)
  if (e === 'phase' && sim.phase === 'FLIGHT') set({ dossier: null })
})

/** Places with something to try on arrival; reading there is one key away. */
const HANDS_ON = new Set<SiteId>(['skills', 'experience', 'projects', 'contact'])

const keys = new Set<string>()
const readKeys = () => {
  const on = (...k: string[]) => (k.some((x) => keys.has(x)) ? 1 : 0)
  input.pitch = (on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown')) * (get().invert ? -1 : 1)
  input.roll = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft')
  input.boost = !!on('ShiftLeft', 'ShiftRight')
  input.slow = !!on('KeyQ')
  if ((input.pitch || input.roll) && sim.phase === 'DESTINATION_SELECTED') release()
}

export const bindInput = () => {
  const down = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const s = get(), el = e.target as HTMLElement
    const onControl = !!el.closest?.('a, button:not([data-hold]), input, select, summary')
    if (e.code === 'Space') {
      if (onControl || s.lite) return
      e.preventDefault()
      if (e.repeat || s.dossier || s.paused) return
      wakeAudio()
      if (sim.phase === 'RUNWAY_IDLE') input.hold = true
      else if (sim.phase === 'DESTINATION_CONTENT') takeOff()
      else if (sim.phase === 'CRASHED') retry()
      return
    }
    if (e.repeat || s.lite) return
    if (e.code === 'Escape') return s.dossier ? closeSection() : s.radar ? set({ radar: false }) : togglePause()
    if (s.dossier || s.paused) return
    if (e.code.startsWith('Arrow')) e.preventDefault()
    wakeAudio()
    keys.add(e.code)
    readKeys()
    if (e.code === 'KeyR') toggleRadar()
    if (e.code === 'KeyC') set({ cockpit: !s.cockpit })
    if (e.code === 'KeyM') set({ muted: !s.muted })
    if (e.code === 'KeyB' && !sim.grounded) travel('base')
    if (e.code === 'Enter' && !onControl) sim.phase === 'CRASHED' ? retry() : doSkip()
    if (e.code === 'KeyE') {
      if (sim.phase === 'DESTINATION_CONTENT') openSection(sim.site.id as SectionId)
      else if (sim.phase === 'CRASHED') { if (sim.crash?.approach) retry(true) }
      else toggleAutopilot()
    }
  }
  const up = (e: KeyboardEvent) => {
    if (e.code === 'Space') input.hold = false
    keys.delete(e.code)
    readKeys()
  }
  const letGo = () => {
    keys.clear()
    input.hold = false
    readKeys()
  }
  addEventListener('keydown', down)
  addEventListener('keyup', up)
  addEventListener('blur', letGo)
  document.addEventListener('visibilitychange', letGo)
  return () => {
    removeEventListener('keydown', down)
    removeEventListener('keyup', up)
    removeEventListener('blur', letGo)
    document.removeEventListener('visibilitychange', letGo)
  }
}
