import { BASE, SITES, siteById, type Site, type SiteId } from '../data/destinations.ts'
import { dubins, samplePath, type Path } from './dubins.ts'
import { clamp, damp, lerp, RAD, smooth, wrap } from './math.ts'
import { floorAt, forward, runwayAt, terrainHeight } from './world.ts'

export type Phase =
  | 'LOADING' | 'RUNWAY_IDLE' | 'ENGINE_STARTING' | 'ENGINE_RUNNING' | 'TAKEOFF'
  | 'FLIGHT' | 'DESTINATION_SELECTED' | 'LANDING' | 'ROLLOUT' | 'CRASHED' | 'DESTINATION_CONTENT'

export type SimEvent = 'phase' | 'ignition' | 'afterburner' | 'liftoff' | 'gear' | 'touchdown' | 'stopped' | 'arrived' | 'boundary' | 'crash' | 'target'

export const HOLD_SECONDS = 3
const CRUISE = 135, BOOST = 250, SLOW = 85
const TURN_R = 400, TOUCHDOWN = 235, FINAL = 900, TOUCHDOWN_SPEED = 64
/** Manual flying: take-off speed, and what the landing gear will survive. */
export const ROTATE = 62, MAX_TOUCHDOWN = 88
const LIFTOFF = 68, MAX_SINK = 9, MAX_TOUCHDOWN_BANK = 18 * RAD, GEAR_LIMIT = 130
const MAX_BANK = 66 * RAD, CEILING = 1300, EDGE = 5000

export const input = { pitch: 0, roll: 0, boost: false, slow: false, hold: false }

type Route = { path: Path; s: number; site: Site; final: number }

export const createSim = () => ({
  phase: 'LOADING' as Phase,
  t: 0, // seconds in phase
  time: 0,
  x: 0, y: 0, z: 0,
  /** Nose attitude (radians): heading clockwise from north, pitch up, bank right. */
  hdg: 0, pitch: 0, bank: 0,
  hdgRate: 0, pitchRate: 0, bankRate: 0,
  /** Direction of travel. It lags the nose, which is what makes the jet feel heavy. */
  track: 0, climb: 0,
  speed: 0, accel: 0,
  hold: 0,
  spool: 0, // engine rpm 0..1
  burner: 0, // afterburner 0..1
  gear: 1, // 1 = down
  gearDown: true,
  brake: 0,
  wheelSpin: 0, wheelRate: 0,
  squat: 0, squatRate: 0, // suspension compression, metres
  grounded: true,
  site: BASE as Site,
  /** Where the visitor is headed. With a `route` the autopilot is flying there; without one they are, along `line`. */
  target: null as SiteId | null,
  route: null as Route | null,
  line: null as (Route & { y0: number; from: number; roll: number; off: number }) | null,
  /** Sections already landed at, so the route moves on to the next one. */
  visited: new Set<SiteId>(),
  crash: null as { reason: string; approach: boolean } | null,
  returning: false,
  stopped: false,
  /** Engines run up on the stand, brakes on, for a demonstration. */
  runup: false,
  /** Increments whenever the jet jumps in time, so the camera knows to cut. */
  cut: 0,
  listeners: new Set<(e: SimEvent) => void>(),
})
export type Sim = ReturnType<typeof createSim>
export const sim = createSim()

const emit = (s: Sim, e: SimEvent) => s.listeners.forEach((f) => f(e))
const setPhase = (s: Sim, p: Phase) => {
  s.phase = p
  s.t = 0
  emit(s, 'phase')
}
const setGear = (s: Sim, down: boolean) => {
  if (s.gearDown === down) return
  s.gearDown = down
  emit(s, 'gear')
}

/** Metres left to touchdown along a route. */
export const remaining = (r: Route) => r.path.length + r.final - r.s

export const altitude = (s: Sim) => s.y - floorAt(s.x, s.z)
/** The visitor has the stick. */
export const isManual = (p: Phase) => p === 'TAKEOFF' || p === 'FLIGHT' || p === 'ROLLOUT'
export const isMoving = (p: Phase) => isManual(p) || p === 'DESTINATION_SELECTED' || p === 'LANDING'

export const ready = (s: Sim) => s.phase === 'LOADING' && setPhase(s, 'RUNWAY_IDLE')

/** Leave a destination: engines up, then the runway is the visitor's. */
export const depart = (s: Sim) => {
  if (s.phase !== 'DESTINATION_CONTENT') return
  if (s.target === s.site.id) setTarget(s, null)
  setPhase(s, 'ENGINE_RUNNING')
  emit(s, 'ignition')
}

export const setTarget = (s: Sim, id: SiteId | null) => {
  if (s.target === id) return
  s.target = id
  s.line = null
  emit(s, 'target')
}

/** Curved path onto final approach. A jet already lined up gets a shorter final instead of a lap around the field. */
const plan = (s: Sim, site: Site): Route => {
  const [fx, fz] = forward(site.hdg), hdg = site.hdg * RAD
  const out = -((s.x - site.x) * fx + (s.z - site.z) * fz) - TOUCHDOWN
  const routes = [FINAL, out * 0.8, out * 0.6, out * 0.4].filter((f) => f >= 150 && f <= FINAL).map((final) => {
    const back = TOUCHDOWN + final
    return { path: dubins({ x: s.x, z: s.z, hdg: s.track }, { x: site.x - fx * back, z: site.z - fz * back, hdg }, TURN_R), s: 0, site, final }
  })
  const length = (r: Route) => r.path.length + r.final
  return routes.filter((r) => r.final === FINAL || (length(r) > 400 && s.y - site.elev < glide(length(r)) + 60)).sort((a, b) => length(a) - length(b))[0]
}

/** Engage the autopilot: guided turn onto final, then an automatic landing. */
export const flyTo = (s: Sim, id: SiteId) => {
  if (s.phase !== 'FLIGHT' && s.phase !== 'DESTINATION_SELECTED') return false
  setTarget(s, id)
  s.line = null
  s.route = plan(s, siteById(id))
  setPhase(s, 'DESTINATION_SELECTED')
  return true
}

/** Hand control back to the visitor mid-route. */
export const cancelAutopilot = (s: Sim) => {
  if (s.phase !== 'DESTINATION_SELECTED') return
  s.route = null
  setPhase(s, 'FLIGHT')
}

/** Skip the current cinematic by running the same simulation ahead, so the end state is always valid. */
export const skip = (s: Sim) => {
  const goal: Phase[] =
    s.phase === 'ENGINE_RUNNING' || s.phase === 'TAKEOFF' ? ['FLIGHT']
    : s.phase === 'DESTINATION_SELECTED' || s.phase === 'LANDING' ? ['DESTINATION_CONTENT', 'RUNWAY_IDLE']
    : []
  if (!goal.length) return
  const saved = { ...input }
  Object.assign(input, { pitch: 0, roll: 0, boost: false, slow: false, hold: false })
  const takeoff = goal[0] === 'FLIGHT'
  for (let i = 0; i < 60 * 180 && !(goal.includes(s.phase) && (!takeoff || altitude(s) > 80)); i++) {
    if (takeoff) Object.assign(input, { boost: true, pitch: s.speed > ROTATE ? 0.5 : 0 })
    step(s, 1 / 60)
  }
  Object.assign(input, saved)
  s.cut++
}

/** Second-order response: accelerates toward a target attitude and settles, instead of snapping. */
const spring = (pos: number, vel: number, target: number, w: number, dt: number) => {
  vel += (w * w * (target - pos) - 2 * 0.9 * w * vel) * dt
  return [pos + vel * dt, vel] as const
}

export const step = (s: Sim, realDt: number) => {
  // The hold is wall-clock time; physics is sub-stepped and capped so a slow frame can't destabilise it.
  if (s.phase === 'RUNWAY_IDLE' && input.hold) setPhase(s, 'ENGINE_STARTING')
  if (s.phase === 'ENGINE_STARTING') {
    if (!input.hold) {
      s.hold = 0
      setPhase(s, 'RUNWAY_IDLE')
    } else {
      s.hold = Math.min(1, s.hold + realDt / HOLD_SECONDS)
      if (s.hold >= 1) {
        input.hold = false
        setPhase(s, 'ENGINE_RUNNING')
        emit(s, 'ignition')
      }
    }
  }
  const total = Math.min(realDt, 0.1)
  const n = Math.max(1, Math.ceil(total * 100))
  for (let i = 0; i < n; i++) substep(s, total / n)
  if (s.phase === 'FLIGHT' || s.phase === 'TAKEOFF') track(s)
}

const substep = (s: Sim, dt: number) => {
  s.t += dt
  s.time += dt
  const v0 = s.speed
  let spool = 0.32, burner = 0

  switch (s.phase) {
    case 'LOADING':
    case 'RUNWAY_IDLE':
      s.hold = 0
      spool = 0.06
      s.brake = 1
      break
    case 'ENGINE_STARTING':
      spool = 0.08 + 0.42 * s.hold ** 1.5
      break
    case 'ENGINE_RUNNING':
      spool = 1
      s.brake = 1
      s.hold = 0
      if (s.t > 1.5) setPhase(s, 'TAKEOFF')
      break
    case 'TAKEOFF':
    case 'ROLLOUT':
      burner = input.boost && !s.stopped ? 1 : 0
      spool = burner ? 1 : s.phase === 'TAKEOFF' ? 0.45 : 0.3
      if (burner && s.burner < 0.02 && s.spool > 0.4) emit(s, 'afterburner')
      ground(s, dt)
      break
    case 'CRASHED':
      spool = 0
      break
    case 'FLIGHT': {
      const boosting = input.boost
      burner = boosting ? 1 : 0
      spool = boosting ? 1 : input.slow ? 0.4 : s.gearDown ? 0.55 : 0.72
      fly(s, dt)
      break
    }
    case 'DESTINATION_SELECTED':
    case 'LANDING':
      spool = s.grounded ? 0.3 : 0.6
      followRoute(s, dt)
      break
    case 'DESTINATION_CONTENT':
      spool = s.runup ? 1 : 0.2
      burner = s.runup ? 0.85 : 0
      s.brake = 1
      break
  }

  s.spool = damp(s.spool, spool, 1.5, dt)
  s.burner = damp(s.burner, burner, burner > s.burner ? 3.2 : 2.2, dt)
  s.gear = clamp(s.gear + ((s.gearDown ? 1 : -1) * dt) / 1.7, 0, 1)
  s.accel = damp(s.accel, (s.speed - v0) / dt, 6, dt)

  if (s.grounded) s.wheelRate = damp(s.wheelRate, s.speed / 0.42, 14, dt)
  else s.wheelRate = damp(s.wheelRate, 0, 0.5, dt)
  s.wheelSpin = (s.wheelSpin + s.wheelRate * dt) % (Math.PI * 2)
  ;[s.squat, s.squatRate] = spring(s.squat, s.squatRate, s.grounded ? 0.02 : -0.05, 11, dt)
  s.squat = clamp(s.squat, -0.08, 0.16)
}

const advance = (s: Sim, dt: number) => {
  const h = s.speed * Math.cos(s.climb) * dt
  s.x += Math.sin(s.track) * h
  s.z -= Math.cos(s.track) * h
  s.y += s.speed * Math.sin(s.climb) * dt
}

const crash = (s: Sim, reason: string) => {
  // Lost on the way in: the retry starts on final approach. Otherwise it starts from the last runway.
  s.crash = { reason, approach: !s.grounded && !!s.line && remaining(s.line) < 3000 }
  Object.assign(s, { speed: 0, accel: 0, climb: 0, spool: 0, burner: 0, hdgRate: 0, pitchRate: 0, bankRate: 0, grounded: true })
  s.y = Math.max(s.y, terrainHeight(s.x, s.z))
  setPhase(s, 'CRASHED')
  emit(s, 'crash')
}

/** Try again after a crash. */
export const respawn = (s: Sim) => {
  if (!s.crash) return
  const { approach } = s.crash
  Object.assign(s, { crash: null, line: null, pitch: 0, bank: 0, hold: 0, brake: 0, squat: 0, squatRate: 0, stopped: false })
  if (approach && s.target) {
    const site = siteById(s.target), [fx, fz] = forward(site.hdg), out = 2300
    s.x = site.x - fx * (TOUCHDOWN + out)
    s.z = site.z - fz * (TOUCHDOWN + out)
    s.y = Math.max(site.elev + glide(out), floorAt(s.x, s.z) + 90)
    s.hdg = s.track = wrap(site.hdg * RAD)
    Object.assign(s, { speed: CRUISE, grounded: false, gear: 0, gearDown: false })
    setPhase(s, 'FLIGHT')
  } else {
    Object.assign(s, { x: s.site.x, y: s.site.elev, z: s.site.z, speed: 0, grounded: true, gear: 1, gearDown: true })
    s.hdg = s.track = wrap(s.site.hdg * RAD)
    setPhase(s, 'ENGINE_RUNNING')
    emit(s, 'ignition')
  }
  s.cut++
}

/** Rolling under the visitor's control, before lift-off and after touchdown. */
const ground = (s: Sim, dt: number) => {
  const leaving = s.phase === 'TAKEOFF'
  const power = input.boost // the stick only raises the nose; speed has to come from the throttle
  const braking = input.slow || input.pitch < 0
  const paved = !!runwayAt(s.x, s.z)
  s.brake = damp(s.brake, braking || s.stopped ? 1 : 0, 6, dt)
  const pull = s.stopped ? -12 : power && !braking ? 28 * smooth(-0.2, 1.1, s.t) * (1 - s.speed / 300) : -(leaving ? 1.5 : 4.5) - 13 * s.brake
  s.speed = Math.max(0, s.speed + (pull - (paved ? 0 : 9)) * dt)

  // Nosewheel steering; with the stick centred it eases back to the centreline
  const [fx, fz] = forward(s.site.hdg)
  const flip = Math.cos(s.hdg - s.site.hdg * RAD) < 0 ? Math.PI : 0
  const right = (-(s.x - s.site.x) * fz + (s.z - s.site.z) * fx) * (flip ? -1 : 1)
  const line = wrap(s.site.hdg * RAD + flip - s.hdg) - clamp(right * 0.006, -0.08, 0.08)
  const rate = input.roll ? input.roll * Math.min(s.speed / 30, 6 / Math.max(s.speed, 1), 0.4) : clamp(line * 1.2, -0.06, 0.06) * smooth(0, 15, s.speed)
  s.hdgRate = damp(s.hdgRate, rate, 6, dt)
  s.hdg = s.track = wrap(s.hdg + s.hdgRate * dt)
  ;[s.bank, s.bankRate] = spring(s.bank, s.bankRate, 0, 5, dt)
  const lift = input.pitch > 0 && s.speed > ROTATE && (leaving || input.boost)
  ;[s.pitch, s.pitchRate] = spring(s.pitch, s.pitchRate, lift ? 12 * RAD : 0, lift ? 2.6 : 2.2, dt)
  s.climb = 0
  advance(s, dt)
  s.y = paved ? s.site.elev : terrainHeight(s.x, s.z)

  if (!paved && s.speed > 55) return crash(s, 'Left the runway at speed.')
  if (s.speed > LIFTOFF && s.pitch > 6.5 * RAD) {
    s.grounded = false
    s.y += 0.05
    s.climb = 0.03
    emit(s, 'liftoff')
    setPhase(s, 'FLIGHT')
  } else if (!leaving && !s.stopped && s.speed < 0.5) {
    s.stopped = true
    emit(s, 'stopped')
  }
}

const floorAhead = (s: Sim, seconds: number) => {
  let top = floorAt(s.x, s.z)
  for (let i = 1; i <= 5; i++) {
    const d = (s.speed * seconds * i) / 5
    top = Math.max(top, floorAt(s.x + Math.sin(s.track) * d, s.z - Math.cos(s.track) * d))
  }
  return top
}

/** Heading change needed to rejoin the line a little way ahead. */
const toward = (s: Sim, l: Route) => {
  const p = samplePath(l.path, l.s + Math.max(130, s.speed * 1.5))
  return wrap(Math.atan2(p.x - s.x, s.z - p.z) - s.track)
}

const kt = (v: number) => Math.round(v * 1.944)

const fly = (s: Sim, dt: number) => {
  // Boundary: ease the jet back toward the airbase instead of hitting an invisible wall.
  const r = Math.hypot(s.x, s.z)
  const home = wrap(Math.atan2(-s.x, s.z) - s.track)
  const returning = r > EDGE && Math.abs(home) > 0.5
  if (returning && !s.returning) emit(s, 'boundary')
  s.returning = returning
  const roll = returning ? clamp(home * 1.6, -0.9, 0.9) : input.roll

  // With the gear down everything is gentler: small banks, a shallow descent by default, a soft flare.
  const landing = s.gearDown && s.line && remaining(s.line) < 1700 && altitude(s) < 300 ? s.line : null
  const bank = roll * (landing ? 24 * RAD : MAX_BANK) + Math.sin(s.time * 0.9) * 0.006
  ;[s.bank, s.bankRate] = spring(s.bank, s.bankRate, bank, roll ? 3.1 : 2.3, dt)

  const alpha = lerp(1.5, 6, s.gear) * RAD // the slower it flies, the higher the nose sits
  const h = s.y - (runwayAt(s.x, s.z)?.elev ?? terrainHeight(s.x, s.z))
  let climb = landing
    ? input.pitch > 0 ? input.pitch * 9 * RAD : input.pitch < 0 ? -5.5 * RAD + input.pitch * 5 * RAD : -5.5 * RAD
    : input.pitch * (input.pitch > 0 ? 42 : lerp(13, 34, smooth(80, 420, h))) * RAD // shallower dives near the ground
  // Flare assist: unless the visitor is pushing down, the last metres are cushioned
  if (landing && input.pitch >= 0) climb = Math.max(climb, -(1 + 0.24 * Math.max(h, 0)) / s.speed)
  climb = Math.min(climb, Math.atan2(CEILING - s.y, s.speed * 1.5))
  // Outside the airspace the jet is flying itself, so it also has to clear the mountains itself
  if (returning) climb = Math.max(climb, Math.atan2(floorAhead(s, 3.2) + 45 - s.y, s.speed * 1.5))
  climb = clamp(climb, -40 * RAD, 60 * RAD)
  ;[s.pitch, s.pitchRate] = spring(s.pitch, s.pitchRate, climb + alpha, returning ? 3.4 : input.pitch || landing ? 2.2 : 1.4, dt)

  s.hdgRate = 0.6 * Math.sin(s.bank) * clamp(CRUISE / s.speed, 0.62, 1.15)
  if (landing && !roll) {
    // Hands off, it drifts gently onto the line: enough to forgive small errors, not to fly the approach
    const off = toward(s, landing)
    if (Math.abs(off) < 15 * RAD) s.hdgRate += clamp(off * 0.7, -0.07, 0.07)
  }
  s.hdg = wrap(s.hdg + s.hdgRate * dt)
  s.track = wrap(s.track + wrap(s.hdg - s.track) * (1 - Math.exp(-3.4 * dt)))
  s.climb = damp(s.climb, s.pitch - alpha, 3, dt)

  // Thrust against drag, with gravity bleeding speed in climbs and adding it in dives.
  const want = input.boost ? BOOST : input.slow ? (s.gearDown ? 62 : SLOW) : s.gearDown && landing ? 78 : CRUISE
  const pull = (want - s.speed) * (want > s.speed ? 0.55 : 0.5)
  s.speed = Math.max(56, s.speed + (clamp(pull, -26, 46) - 9.8 * 0.8 * Math.sin(s.climb)) * dt)

  advance(s, dt)
  touch(s)
}

/** What happens when the jet meets something solid. */
const touch = (s: Sim) => {
  const runway = runwayAt(s.x, s.z), low = runway?.elev ?? terrainHeight(s.x, s.z)
  if (s.y > low) return s.y < floorAt(s.x, s.z) ? crash(s, 'Hit a building.') : undefined
  if (!runway) return crash(s, s.gearDown && s.line ? 'Missed the runway.' : 'Hit the ground.')
  if (s.climb > 0) return void (s.y = low)
  const sink = -s.speed * Math.sin(s.climb), across = wrap(s.track - runway.hdg * RAD)
  if (s.speed > MAX_TOUCHDOWN) return crash(s, `Too fast at touchdown: ${kt(s.speed)} knots. Stay under ${kt(MAX_TOUCHDOWN)}.`)
  if (s.gear < 0.9) return crash(s, 'The landing gear was not down.')
  if (sink > MAX_SINK) return crash(s, 'Came down too hard. Ease off and let it settle.')
  if (Math.abs(s.bank) > MAX_TOUCHDOWN_BANK) return crash(s, 'Wingtip strike. Keep the wings level.')
  if (Math.abs(Math.sin(across)) > Math.sin(25 * RAD)) return crash(s, 'Landed across the runway. Line up first.')
  Object.assign(s, { grounded: true, y: low, climb: 0, site: runway, stopped: false, squatRate: 0.9 + sink * 0.12 })
  emit(s, 'touchdown')
  setTarget(s, null)
  s.line = null
  setPhase(s, 'ROLLOUT')
}

/** Put the jet on its stand once it has stopped. */
export const park = (s: Sim) => {
  if (s.phase !== 'ROLLOUT' || !s.stopped) return
  s.stopped = false
  s.cut++
  arrive(s, s.site)
}

/** Height above the runway at `d` metres before touchdown: a 5.5 degree slope that flares to level. */
const glide = (d: number) => (d <= 0 ? 0 : (0.096 * d * d) / (d + 70))

/** Rollout speed for a given distance left to the stop mark: firm braking, then a short taxi. */
const rollout = (left: number) => (left > 16 ? Math.sqrt(49 + 2 * 9.4 * (left - 16)) : Math.sqrt(Math.max(0, 2 * 1.53 * left)))

const followRoute = (s: Sim, dt: number) => {
  const { path, site } = s.route!
  const toTouchdown = remaining(s.route!)
  const left = toTouchdown + TOUCHDOWN

  if (s.grounded) {
    const v = Math.max(rollout(left), left > 0.05 ? 0.25 : 0)
    s.brake = damp(s.brake, v < s.speed - 0.01 ? 1 : 0, 5, dt)
    s.speed = Math.max(v, s.speed - 16 * dt)
  } else {
    const want = toTouchdown < 1500 ? lerp(TOUCHDOWN_SPEED, 118, smooth(0, 1500, toTouchdown)) : 175
    s.speed += clamp((want - s.speed) * 1.1, -34, 30) * dt
  }

  s.route!.s += s.speed * Math.cos(s.climb) * dt
  const p = samplePath(path, s.route!.s)
  ;[s.x, s.z] = [p.x, p.z]
  s.hdgRate = p.k * s.speed
  s.track = wrap(p.hdg)
  s.hdg = wrap(s.track + wrap(s.hdg - s.track) * Math.exp(-3 * dt))
  const bank = s.grounded ? 0 : Math.asin(clamp(s.hdgRate / 0.62, -0.9, 0.9))
  ;[s.bank, s.bankRate] = spring(s.bank, s.bankRate, bank, s.grounded ? 6 : 2.8, dt)

  if (s.grounded) {
    s.y = site.elev
    s.climb = 0
    ;[s.pitch, s.pitchRate] = spring(s.pitch, s.pitchRate, 0, 2.2, dt)
    if (left <= 0.05) arrive(s, site)
    return
  }

  // En route: hold a safe cruise height. On final: track the glide slope.
  const slope = site.elev + glide(toTouchdown)
  const cruise = Math.max(site.elev + 150, floorAhead(s, 4) + 70)
  const want = toTouchdown > FINAL + 500 ? Math.max(cruise, Math.min(slope, s.y)) : slope
  const vy = s.speed * Math.sin(s.climb)
  const slopeRate = toTouchdown > FINAL + 500 ? 0 : (-s.speed * (glide(toTouchdown + 1) - glide(toTouchdown)))
  const w = toTouchdown < 500 ? 3 : 1.1
  const ay = clamp(w * w * (want - s.y) + 2 * w * (slopeRate - vy), -28, 34)
  const vy2 = clamp(vy + ay * dt, -s.speed * 0.5, s.speed * 0.6)
  s.y += ((vy + vy2) / 2) * dt
  s.climb = Math.asin(clamp(vy2 / s.speed, -0.6, 0.7))
  const alpha = lerp(8.5, 2, smooth(60, 1100, toTouchdown)) * RAD
  ;[s.pitch, s.pitchRate] = spring(s.pitch, s.pitchRate, s.climb + alpha, 3, dt)

  if (toTouchdown < 1250) {
    setGear(s, true)
    s.site = site
  }
  if (toTouchdown < 330 && s.phase !== 'LANDING') setPhase(s, 'LANDING')
  if (toTouchdown < 60 && s.y - site.elev < 0.06) {
    s.grounded = true
    s.y = site.elev
    s.squatRate = 1.1 + Math.min(1.4, -vy2 * 0.5)
    emit(s, 'touchdown')
  }
}

/** The fastest the jet should be at `r` metres from touchdown: a braking curve, as in a racing game. */
const limit = (r: number) => Math.min(BOOST, Math.sqrt(76 ** 2 + 12 * Math.max(0, r - 200)))

/** Where the guidance line runs, `r` metres before touchdown. */
export const linePoint = (l: NonNullable<Sim['line']>, r: number) => {
  const total = l.path.length + l.final, p = samplePath(l.path, total - r)
  const slope = l.site.elev + glide(r)
  if (r <= FINAL + 300) return { ...p, y: slope, max: limit(r) }
  let clear = -Infinity
  for (const d of [-160, 0, 160]) {
    const q = samplePath(l.path, clamp(total - r + d, 0, total))
    clear = Math.max(clear, floorAt(q.x, q.z) + 75)
  }
  const y = lerp(l.site.elev + glide(FINAL + 300), l.y0, smooth(FINAL + 300, Math.max(total, FINAL + 900), r))
  // It starts at the jet and climbs away from there, along the runway first when still on the ground
  const start = l.from + Math.max(0, total - r - l.roll) * 0.2
  const cruise = Math.min(Math.max(y, clear), Math.max(start, floorAt(p.x, p.z) + (l.roll ? 0 : 12)))
  return { ...p, y: lerp(slope, cruise, smooth(FINAL + 300, FINAL + 600, r)), max: Math.min(limit(r), p.k ? 165 : BOOST) }
}

/** The next stop in menu order that has not been visited; once all have, simply the one after this. */
const nextStop = (s: Sim) =>
  (SITES.find((q) => !s.visited.has(q.id)) ?? SITES[(SITES.indexOf(s.site) + 1) % SITES.length]).id

/** The closest section in the direction of travel, or the closest of all when none lies ahead. */
const nearest = (s: Sim) => {
  const away = (q: Site) => Math.hypot(q.x - s.x, q.z - s.z)
  const ahead = SITES.filter((q) => Math.abs(wrap(Math.atan2(q.x - s.x, s.z - q.z) - s.track)) < 1)
  return (ahead.length ? ahead : SITES).reduce((a, b) => (away(b) < away(a) ? b : a)).id
}

/** There is always a line to follow: this keeps it attached to the jet, and moves it when the pilot goes elsewhere. */
const track = (s: Sim) => {
  if (!s.target) setTarget(s, nextStop(s))
  let l = s.line
  if (l) {
    let best = Infinity, at = l.s
    for (let k = Math.max(0, l.s - 60); k < l.s + 300; k += 15) {
      const p = samplePath(l.path, k), d = Math.hypot(p.x - s.x, p.z - s.z)
      if (d < best) [best, at] = [d, k]
    }
    l.s = at
    l.off = best
    const missed = remaining(l) < -450
    if (missed || best > (remaining(l) < FINAL ? 130 : 160) || (best > 45 && Math.cos(samplePath(l.path, at).hdg - s.track) < 0.35)) {
      // Still coming back to it: redraw to the same place. Flying off somewhere else: lead to what is nearest there.
      if (!missed && s.target !== 'base' && Math.abs(toward(s, l)) > 60 * RAD) setTarget(s, nearest(s))
      l = null
    }
  }
  if (!l) {
    // Low down, the line runs straight ahead before it turns
    const lead = s.grounded ? 1000 : altitude(s) < 60 ? 500 : 0
    const ahead = { ...s, x: s.x + Math.sin(s.track) * lead, z: s.z - Math.cos(s.track) * lead }
    const r = plan(ahead, siteById(s.target!))
    r.path = { ...r.path, start: { x: s.x, z: s.z, hdg: s.track }, segs: [[0, lead], ...r.path.segs], length: r.path.length + lead }
    l = s.line = { ...r, y0: Math.max(s.y, s.site.elev + 160), from: s.y, roll: s.grounded ? 330 : 0, off: 0 }
  }
  if (s.grounded) return
  const r = remaining(l), aligned = Math.abs(wrap(l.site.hdg * RAD - s.track)) < 0.5
  if (r < 1500 && aligned && s.speed < GEAR_LIMIT && !input.boost) {
    setGear(s, true)
    s.site = l.site
  } else if (altitude(s) > 25 && (r > 1700 || input.boost)) setGear(s, false)
}

export type Cue = { do: 'power' | 'slow' | 'up' | 'down' | 'left' | 'right' | 'ok'; tone: 'stop' | 'warn' | 'go'; say: string; note?: string }

/** Live instructions, most urgent first and at most one per control, so following them literally flies the jet. */
export const cues = (s: Sim): Cue[] => {
  if (s.phase === 'TAKEOFF') return s.speed < ROTATE
    ? [{ do: 'power', tone: 'warn', say: 'Throttle up', note: `${kt(s.speed)} of ${kt(ROTATE)} knots` }]
    : [{ do: 'up', tone: 'go', say: 'Pull up' }, { do: 'power', tone: 'go', say: 'Keep the throttle on' }]
  if (s.phase === 'ROLLOUT') return s.stopped ? [] : [{ do: 'slow', tone: 'stop', say: 'Brake', note: `${kt(s.speed)} knots` }]
  if (s.phase !== 'FLIGHT' || s.returning) return []
  const l = s.line, r = l ? remaining(l) : Infinity, out: Cue[] = []

  let sinking = false
  if (!s.gearDown) for (let i = 1; i <= 6; i++) {
    const t = i * 0.6, d = s.speed * t
    sinking ||= s.y + d * Math.sin(s.climb) < floorAt(s.x + Math.sin(s.track) * d, s.z - Math.cos(s.track) * d) + 12
  }
  if (sinking && s.t > 4) out.push({ do: 'up', tone: 'stop', say: 'Pull up', note: 'Terrain ahead' })
  if (!l) return out

  const max = linePoint(l, r).max
  if (r < 450 && s.speed > max * 1.25) return [{ do: 'up', tone: 'stop', say: 'Go around', note: 'Too fast to land' }]
  if (s.speed > max * 1.04) out.push({ do: 'slow', tone: s.speed > max * 1.14 ? 'stop' : 'warn', say: 'Slow down', note: `${kt(s.speed)} to ${kt(max)} knots` })

  // The jet keeps turning while it rolls level, so call the stop early or every correction overshoots
  const turn = toward(s, l) - s.hdgRate * 1.15
  if (Math.abs(turn) > (r < 900 ? 4 : 7) * RAD && r > 60) out.push({ do: turn > 0 ? 'right' : 'left', tone: Math.abs(turn) > 25 * RAD ? 'warn' : 'go', say: turn > 0 ? 'Turn right' : 'Turn left' })

  // Judge height by where the jet will be in a moment, so corrections stop before they overshoot
  const high = s.y + s.speed * Math.sin(s.climb) * 1.4 - linePoint(l, r - s.speed * 1.4).y, slack = r > 1500 ? 35 : 7 + 0.012 * r
  if (!sinking && r > 90 && Math.abs(high) > slack) out.push({ do: high > 0 ? 'down' : 'up', tone: 'go', say: high > 0 ? 'Descend' : 'Climb' })
  if (!out.length) out.push({ do: 'ok', tone: 'go', say: r < 350 ? 'Hold it steady' : s.gearDown && r < 1700 ? 'On the line, gear down' : 'On the line' })
  return out
}

const arrive = (s: Sim, site: Site) => {
  s.x = site.x
  s.z = site.z
  s.speed = 0
  s.pitch = s.pitchRate = s.bank = s.bankRate = s.hdgRate = 0
  s.hdg = s.track = wrap(site.hdg * RAD)
  s.site = site
  s.visited.add(site.id)
  s.route = s.line = null
  setTarget(s, null)
  setPhase(s, site.id === 'base' ? 'RUNWAY_IDLE' : 'DESTINATION_CONTENT')
  emit(s, 'arrived')
}
