import type * as THREE from 'three'
import { clamp, smooth } from './sim/math.ts'
import { sim } from './sim/sim.ts'
import { stage } from './scene/stage.ts'
import { useStore } from './store.ts'

/**
 * Everything is synthesised from filtered noise and a few oscillators, so the engine follows the
 * simulation continuously and there are no clips to download, loop or fall out of sync.
 */
type Voice = { gain: GainNode; filter: BiquadFilterNode }
type Rig = {
  ctx: AudioContext; master: GainNode; pan: StereoPannerNode; noise: AudioBuffer
  rumble: Voice; roar: Voice; hiss: Voice; burner: Voice; wind: Voice; roll: Voice; ambient: Voice; tuner: Voice
  whine: { osc: OscillatorNode[]; gain: GainNode }
}
let rig: Rig | null = null
let failed = false

const create = (): Rig => {
  const ctx = new AudioContext()
  const master = ctx.createGain()
  master.gain.value = 0
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -14
  limiter.ratio.value = 8
  master.connect(limiter).connect(ctx.destination)
  const pan = ctx.createStereoPanner()
  pan.connect(master)

  const noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const voice = (type: BiquadFilterType, freq: number, q: number, out: AudioNode, rate = 1): Voice => {
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    src.playbackRate.value = rate
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    filter.Q.value = q
    const gain = ctx.createGain()
    gain.gain.value = 0
    src.connect(filter).connect(gain).connect(out)
    src.start(0, Math.random() * 3)
    return { gain, filter }
  }
  const whineGain = ctx.createGain()
  whineGain.gain.value = 0
  whineGain.connect(pan)
  const osc = [1, 1.503, 2.01].map((k, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = i ? 'sine' : 'triangle'
    o.frequency.value = 300 * k
    g.gain.value = [0.5, 0.3, 0.2][i]
    o.connect(g).connect(whineGain)
    o.start()
    return o
  })
  return {
    ctx, master, pan, noise,
    rumble: voice('lowpass', 90, 0.9, pan, 0.5), roar: voice('bandpass', 420, 0.5, pan, 0.9), hiss: voice('highpass', 3200, 0.4, pan),
    burner: voice('lowpass', 260, 1.6, pan, 0.36), wind: voice('bandpass', 700, 0.7, master), roll: voice('lowpass', 180, 1.2, master, 0.45), ambient: voice('bandpass', 360, 0.6, master, 0.7), tuner: voice('bandpass', 2100, 0.8, master),
    whine: { osc, gain: whineGain },
  }
}

/** Opening the audio device takes ~200 ms, so do it while loading. It stays suspended until a gesture. */
export const prepareAudio = () => {
  try {
    rig ??= create()
  } catch {
    failed = true // no audio device: the experience simply stays silent
  }
}

/** Browsers only allow sound after a gesture; call from any input handler. */
export const wakeAudio = () => {
  if (failed) return
  try {
    rig ??= create()
    if (rig.ctx.state === 'suspended') void rig.ctx.resume()
  } catch {
    failed = true // no audio device: the experience simply stays silent
  }
}

const burst = (type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack: number, length: number, delay = 0) => {
  if (!rig) return
  const { ctx, noise, master } = rig, t = ctx.currentTime + delay
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
  src.buffer = noise
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(f0, t)
  f.frequency.exponentialRampToValueAtTime(f1, t + length)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + length)
  src.connect(f).connect(g).connect(master)
  src.start(t, Math.random() * 2, length + 0.1)
}
const tone = (freq: number, peak: number, length: number, delay = 0) => {
  if (!rig) return
  const { ctx, master } = rig, t = ctx.currentTime + delay
  const o = ctx.createOscillator(), g = ctx.createGain()
  o.frequency.value = freq
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t + length)
  o.connect(g).connect(master)
  o.start(t)
  o.stop(t + length + 0.05)
}

export const sfx = {
  radar: () => { tone(1180, 0.05, 0.5); tone(1180, 0.018, 0.5, 0.28) },
  radio: () => { burst('bandpass', 1900, 1500, 2.5, 0.05, 0.01, 0.16); burst('bandpass', 1700, 2300, 3, 0.035, 0.01, 0.1, 0.22) },
  warn: () => { tone(760, 0.05, 0.11); tone(760, 0.05, 0.11, 0.17) },
  lock: () => { tone(880, 0.03, 0.07); tone(1320, 0.03, 0.09, 0.08) },
}

sim.listeners.add((e) => {
  if (e === 'ignition') { burst('lowpass', 70, 620, 1.4, 0.42, 0.5, 2.1); burst('highpass', 1800, 5200, 0.5, 0.05, 0.6, 1.8) }
  if (e === 'afterburner') { burst('lowpass', 520, 90, 1.2, 0.75, 0.03, 1.3); tone(46, 0.4, 0.7) }
  if (e === 'crash') { burst('lowpass', 900, 45, 0.8, 1.5, 0.01, 2.8); burst('bandpass', 1500, 200, 0.7, 0.5, 0.01, 1.1); tone(38, 0.7, 1.4) }
  if (e === 'gear') { burst('bandpass', 300, 520, 5, 0.05, 0.2, 1.5); burst('lowpass', 190, 90, 2, 0.24, 0.01, 0.22, 1.5) }
  if (e === 'touchdown') { burst('bandpass', 2300, 900, 5, 0.17, 0.01, 0.42); burst('bandpass', 2700, 1100, 6, 0.1, 0.01, 0.34, 0.07); burst('lowpass', 150, 55, 1.5, 0.6, 0.01, 0.38) }
})

/** Called once per frame with the current camera; maps physical state to sound. */
export const updateAudio = (camera: THREE.Camera, live: boolean) => {
  if (!rig || rig.ctx.state !== 'running') return
  const s = sim, st = useStore.getState(), t = rig.ctx.currentTime
  const set = (p: AudioParam, v: number, tc = 0.09) => p.setTargetAtTime(v, t, tc)
  set(rig.master.gain, st.muted || document.hidden ? 0 : live ? (st.dossier ? 0.22 : 0.62) : 0.12, 0.2)

  // Distance and direction from the listener, and the rear arc being louder than the front
  const dx = s.x - camera.position.x, dy = s.y - camera.position.y, dz = s.z - camera.position.z
  const dist = Math.hypot(dx, dy, dz) || 1
  const e = camera.matrixWorld.elements
  set(rig.pan.pan, clamp(((dx * e[0] + dy * e[1] + dz * e[2]) / dist) * 0.7, -0.7, 0.7))
  const behind = (dx * Math.sin(s.hdg) - dz * Math.cos(s.hdg)) / dist
  const inside = st.cockpit && !s.grounded
  const near = inside ? 0.42 : clamp(26 / dist, 0.1, 1.2) * (0.8 + 0.3 * behind)
  const rpm = s.spool, air = s.grounded ? 1 : 0.72

  set(rig.whine.gain.gain, near * 0.05 * smooth(0.02, 0.35, rpm) * (1 - 0.5 * rpm))
  rig.whine.osc.forEach((o, i) => set(o.frequency, (240 + rpm * 1650) * [1, 1.503, 2.01][i], 0.14))
  set(rig.rumble.gain.gain, near * air * (0.12 + 0.75 * rpm * rpm))
  set(rig.rumble.filter.frequency, 70 + rpm * 130)
  set(rig.roar.gain.gain, near * air * 0.42 * smooth(0.15, 1, rpm))
  set(rig.roar.filter.frequency, 260 + rpm * 620)
  set(rig.hiss.gain.gain, near * 0.045 * smooth(0.05, 0.8, rpm) * (inside ? 0.2 : 1))
  set(rig.burner.gain.gain, near * 1.5 * s.burner, 0.06)
  set(rig.burner.filter.frequency, 170 + s.burner * 190 + Math.sin(s.time * 31) * 25)
  const fast = clamp(s.speed / 260, 0, 1)
  set(rig.wind.gain.gain, (s.grounded ? 0.05 : 0.2) * fast ** 1.3 + (s.grounded ? 0 : 0.06 * Math.abs(s.bank)))
  set(rig.wind.filter.frequency, 380 + fast * 1500)
  set(rig.roll.gain.gain, s.grounded ? 0.34 * smooth(1, 70, s.speed) * (1 + 0.5 * s.brake) : 0, 0.05)
  set(rig.roll.filter.frequency, 90 + s.speed * 3)
  set(rig.tuner.gain.gain, stage.static * 0.07, 0.04)
  const low = 1 - smooth(20, 260, s.y - s.site.elev)
  set(rig.ambient.gain.gain, low * (0.035 + 0.02 * Math.sin(s.time * 0.4)))
}
