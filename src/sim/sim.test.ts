import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ALL_SITES, SITES } from '../data/destinations.ts'
import { dubins, samplePath } from './dubins.ts'
import { wrap } from './math.ts'
import { createSim, type Cue, cues, depart, flyTo, input, park, ready, remaining, respawn, setTarget, type Sim, skip, step } from './sim.ts'
import { floorAt, siteToWorld, terrainHeight } from './world.ts'

const DT = 1 / 60
const idle = { pitch: 0, roll: 0, boost: false, slow: false, hold: false }
const site = (id: string) => ALL_SITES.find((s) => s.id === id)!

/** Steps the sim while asserting nothing teleports, sinks or tumbles. */
const run = (s: Sim, seconds: number, until?: () => boolean, pilot?: () => void) => {
  let t = 0
  while (t < seconds && !until?.()) {
    pilot?.()
    const p = { x: s.x, y: s.y, z: s.z, hdg: s.hdg, pitch: s.pitch, bank: s.bank }
    step(s, DT)
    t += DT
    const moved = Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z)
    assert.ok(moved < 6, `teleported ${moved.toFixed(1)}m in ${s.phase}`)
    assert.ok(Math.abs(wrap(s.hdg - p.hdg)) < 0.03 && Math.abs(s.pitch - p.pitch) < 0.06 && Math.abs(s.bank - p.bank) < 0.09, `snapped attitude in ${s.phase}`)
    assert.ok(s.y >= terrainHeight(s.x, s.z) - 0.4, `below ground in ${s.phase} at ${s.x | 0},${s.z | 0}: ${s.y - terrainHeight(s.x, s.z)}`)
    assert.ok(Math.abs(s.bank) < 1.3 && Math.abs(s.pitch) < 1.2, 'tumbling')
  }
  return t
}

/** Presses exactly the keys the on-screen instructions ask for, a quarter of a second late, and nothing else. */
const obedient = (s: Sim, ignore?: Cue['do']) => {
  const late: Cue['do'][][] = []
  return () => {
    late.push(cues(s).map((c) => c.do).filter((d) => d !== ignore))
    const now = late.length > 15 ? late.shift()! : []
    Object.assign(input, idle, {
      boost: now.includes('power'), slow: now.includes('slow'),
      pitch: +now.includes('up') - +now.includes('down'), roll: +now.includes('right') - +now.includes('left'),
    })
  }
}
const started = () => {
  Object.assign(input, idle)
  const s = createSim()
  ready(s)
  input.hold = true
  run(s, 6, () => s.phase === 'TAKEOFF')
  Object.assign(input, idle)
  return s
}
const airborne = () => {
  const s = started()
  skip(s)
  return s
}

test('engine needs a continuous three second hold and fires once', () => {
  Object.assign(input, idle)
  const s = createSim()
  let ignitions = 0
  s.listeners.add((e) => e === 'ignition' && ignitions++)
  ready(s)
  input.hold = true
  run(s, 2.9)
  assert.equal(s.phase, 'ENGINE_STARTING')
  input.hold = false
  run(s, 0.1)
  assert.equal(s.phase, 'RUNWAY_IDLE')
  assert.equal(s.hold, 0)
  input.hold = true
  const t = run(s, 5, () => s.phase === 'ENGINE_RUNNING')
  assert.ok(Math.abs(t - 3) < 0.06, `took ${t}`)
  run(s, 20)
  assert.equal(ignitions, 1)
})

test('after ignition the jet waits for the pilot, who flies it off the runway', () => {
  const s = started()
  run(s, 10)
  assert.ok(s.phase === 'TAKEOFF' && s.speed === 0, 'never leaves by itself')
  run(s, 10, undefined, () => Object.assign(input, idle, { pitch: 1 }))
  assert.ok(s.phase === 'TAKEOFF' && s.speed === 0, 'pulling up without throttle does nothing')
  const t = run(s, 20, () => s.phase === 'FLIGHT', obedient(s))
  assert.ok(t > 2 && t < 9, `takeoff took ${t.toFixed(1)}s`)
  assert.ok(s.z > -900, `needed ${-s.z | 0}m of runway`)
})

test('throttling off the end of the runway wrecks the jet, and it can be retried', () => {
  const s = started()
  run(s, 60, () => s.phase === 'CRASHED', () => Object.assign(input, idle, { boost: true }))
  assert.ok(s.crash)
  respawn(s)
  assert.ok(s.phase === 'ENGINE_RUNNING' && s.x === 0 && s.z === 0 && s.speed === 0)
})

test('following the on-screen instructions lands safely at every site, and departs again', () => {
  for (const [i, to] of ALL_SITES.entries()) {
    const s = airborne()
    // Approach from different places, including straight after leaving another runway
    if (i % 2) { flyTo(s, ALL_SITES[(i + 3) % ALL_SITES.length].id); skip(s); depart(s); skip(s) }
    setTarget(s, to.id)
    let touchdown = 0
    s.listeners.add((e) => { if (e === 'touchdown') touchdown = s.speed })
    const t = run(s, 200, () => s.stopped || s.phase === 'CRASHED', obedient(s))
    assert.ok(s.stopped, `${to.id}: ${s.crash?.reason ?? s.phase} after ${t.toFixed(0)}s`)
    assert.ok(touchdown > 50 && touchdown < 88)
    assert.equal(s.site.id, to.id)
    park(s)
    assert.ok(s.x === to.x && s.z === to.z && s.gear === 1 && s.phase === (i ? 'DESTINATION_CONTENT' : 'RUNWAY_IDLE'))
  }
})

test('without choosing anything, the line leads through the sections in menu order', () => {
  const s = started()
  for (const next of SITES) {
    run(s, 30, () => s.phase === 'TAKEOFF')
    run(s, 0.1)
    assert.ok(s.target === next.id && s.line, `${next.id} expected, got ${s.target}`)
    run(s, 200, () => s.stopped || !!s.crash, obedient(s))
    assert.ok(s.stopped && s.site.id === next.id, `${next.id}: ${s.crash?.reason ?? s.phase}`)
    park(s)
    depart(s)
  }
})

test('flying off the line moves it to the nearest section ahead, and it never disappears', () => {
  for (const roll of [-0.5, 0.5]) {
    const s = airborne()
    assert.equal(s.target, 'experience')
    const seen = new Set<string>()
    run(s, 9, undefined, () => Object.assign(input, idle, { roll }))
    run(s, 30, () => s.returning || !!s.crash, () => {
      Object.assign(input, idle, { pitch: s.y < 500 ? 0.4 : 0 })
      assert.ok(s.line && s.target)
      seen.add(s.target)
    })
    assert.ok([...seen].some((id) => id !== 'experience'), `stayed on ${[...seen]}`)
  }
})

test('ignoring the instructions crashes, and the retry starts back on approach', () => {
  const s = airborne()
  setTarget(s, 'about')
  run(s, 200, () => !!s.line && remaining(s.line) < 440, obedient(s, 'slow'))
  assert.ok(cues(s).some((c) => c.say === 'Go around'))
  // Lined up over the runway, far too fast, and pushed down anyway
  const { elev, hdg } = site('about'), [x, z] = siteToWorld(site('about'), 0, -400)
  Object.assign(s, { x, y: elev + 15, z, hdg: hdg * Math.PI / 180, track: hdg * Math.PI / 180, bank: 0, bankRate: 0, hdgRate: 0, pitch: 0, climb: 0 })
  Object.assign(input, idle, { pitch: -1 })
  run(s, 5, () => !!s.crash)
  assert.match(s.crash?.reason ?? s.phase, /Too fast/)
  respawn(s)
  assert.ok(s.phase === 'FLIGHT' && s.y > site('about').elev + 100)
  run(s, 100, () => s.phase === 'CRASHED' || s.stopped, obedient(s))
  assert.ok(s.stopped, `retry: ${s.crash?.reason}`)
  const d = airborne()
  run(d, 30, () => d.phase === 'CRASHED', () => Object.assign(input, idle, { pitch: -1 }))
  assert.equal(d.phase, 'CRASHED', 'diving into the desert')
})

test('leaving the airspace turns the jet back without hitting the mountains', () => {
  for (const roll of [0, 0.15, -0.15]) {
    const s = airborne()
    s.y = 900
    Object.assign(input, idle, { boost: true })
    for (let k = 0; k < 4; k++) {
      run(s, 60, () => s.returning, () => Object.assign(input, idle, { roll, pitch: s.y < 800 ? 0.3 : 0 }))
      run(s, 60, () => !s.returning)
      assert.notEqual(s.phase, 'CRASHED')
    }
    assert.ok(Math.hypot(s.x, s.z) < 7500)
  }
})

test('autopilot lands at every site, engaged from anywhere, including short final', () => {
  for (const [i, to] of ALL_SITES.entries()) {
    const s = airborne()
    if (i) { flyTo(s, SITES[(i + 2) % SITES.length].id); skip(s); depart(s); skip(s) }
    if (i % 2) { setTarget(s, to.id); run(s, 200, () => s.gearDown, obedient(s)); Object.assign(input, idle) }
    assert.ok(flyTo(s, to.id), `${to.id} from ${s.phase} ${s.crash?.reason} at ${s.x | 0},${s.y | 0},${s.z | 0}`)
    const t = run(s, 120, () => s.phase === 'DESTINATION_CONTENT' || s.phase === 'RUNWAY_IDLE')
    assert.ok(t < (i % 2 ? 45 : 75), `${to.id} took ${t.toFixed(0)}s`)
    assert.ok(Math.hypot(s.x - to.x, s.z - to.z) < 0.5 && s.y === to.elev && s.speed === 0)
    assert.ok(s.gear === 1 && s.grounded)
  }
})

test('skipping takeoff and landing ends in a valid state', () => {
  const s = airborne()
  assert.equal(s.phase, 'FLIGHT')
  assert.ok(s.y > 60 && s.speed > 80)
  flyTo(s, 'contact')
  skip(s)
  assert.equal(s.phase, 'DESTINATION_CONTENT')
  assert.equal(s.site.id, 'contact')
})

test('running up the engines on the stand never moves the parked jet, and it can still leave', () => {
  const s = started()
  s.phase = 'FLIGHT'
  flyTo(s, 'projects')
  skip(s)
  park(s)
  run(s, 60, () => s.phase === 'DESTINATION_CONTENT')
  assert.equal(s.phase, 'DESTINATION_CONTENT')
  const { x, z } = s
  s.runup = true
  run(s, 5)
  assert.ok(s.burner > 0.5, 'burner lights')
  assert.ok(Math.hypot(s.x - x, s.z - z) < 0.01, 'brakes hold')
  s.runup = false
  depart(s)
  assert.equal(s.phase, 'ENGINE_RUNNING')
})

test('dubins paths reach their goal', () => {
  for (let i = 0; i < 300; i++) {
    const r = (n: number) => (Math.random() - 0.5) * n
    const a = { x: r(6000), z: r(6000), hdg: r(6) }, b = { x: r(6000), z: r(6000), hdg: r(6) }
    const p = dubins(a, b, 400), e = samplePath(p, p.length)
    assert.ok(Math.hypot(e.x - b.x, e.z - b.z) < 0.01 && Math.abs(wrap(e.hdg - b.hdg)) < 1e-6)
  }
})

test('pads are level and buildings raise the floor', () => {
  for (const s of ALL_SITES) assert.ok(Math.abs(terrainHeight(s.x, s.z) - s.elev) < 0.01, s.id)
  assert.ok(SITES.every((s) => floorAt(s.x, s.z) - s.elev < 0.5), 'runways are clear')
})
