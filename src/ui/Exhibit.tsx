import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { openSection, takeOff } from '../actions.ts'
import { sfx, wakeAudio } from '../audio.ts'
import type { SectionId } from '../data/destinations.ts'
import { experience } from '../data/experience.ts'
import { contact } from '../data/profile.ts'
import { skills } from '../data/skills.ts'
import { view } from '../scene/Rig.tsx'
import { anchors, clearStage, type PartGroup, stage, type View } from '../scene/stage.ts'
import { clamp } from '../sim/math.ts'
import { sim } from '../sim/sim.ts'
import { TOUCH } from '../store.ts'
import { ContactLink, T, useFrameLoop } from './Sections.tsx'

const at = (az: number, el: number, dist: number, lift: number, fov = 42): View => ({ az, el, dist, lift, shift: 0, fov })

/* ---------- Skills: the jet opens up, and each system is a skill ---------- */

const CLOSE: Record<PartGroup, View> = {
  body: at(128, 24, 29, 3.4), canopy: at(146, 13, 21, 4.6), hud: at(152, 10, 18, 4.6), controls: at(38, 24, 25, 3.6),
  tail: at(58, 12, 23, 4.8), engines: at(28, 9, 23, 3.8), gear: at(112, 3, 22, 2.4),
}

const SkillsExhibit = () => {
  const [on, setOn] = useState<number | null>(null)
  const tags = useRef<(HTMLButtonElement | null)[]>([])
  const v = useRef(new THREE.Vector3()).current
  useEffect(() => {
    const part = on === null ? null : skills[on].part
    for (const k of Object.keys(stage.apart) as PartGroup[]) stage.apart[k] = k === 'body' ? 0 : k === part ? 1.25 : 0.7
    stage.view = part ? CLOSE[part] : at(126, 17, 29, 3.6)
    if (part) sfx.lock()
  }, [on])
  useFrameLoop(() => {
    const cam = view.camera
    if (!cam) return
    const placed: [number, number][] = []
    skills.forEach((s, i) => {
      const el = tags.current[i], o = anchors[s.part]
      if (!el || !o) return
      const box = (o as THREE.Mesh).geometry
      if (!box.boundingSphere) box.computeBoundingSphere()
      o.localToWorld(v.copy(box.boundingSphere!.center)).project(cam)
      el.style.visibility = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 ? 'visible' : 'hidden'
      const x = Math.min(((v.x + 1) / 2) * innerWidth, innerWidth - el.offsetWidth - 12)
      let y = ((1 - v.y) / 2) * innerHeight
      for (const [px, py] of placed) if (Math.abs(px - x) < 180 && Math.abs(py - y) < 24) y = py + 24 // keep names readable
      placed.push([x, y])
      el.style.transform = `translate(${x}px, ${y}px)`
    })
  })
  const s = on === null ? null : skills[on]
  return (
    <>
      <div className="tags parts" aria-hidden>
        {skills.map((k, i) => <button key={k.name} tabIndex={-1} ref={(el) => void (tags.current[i] = el)} className={i === on ? 'tag lock' : 'tag'} onClick={() => setOn(i === on ? null : i)}><b>{k.name}</b></button>)}
      </div>
      <Card id="skills" title="Every part has a job" lead={s ? undefined : 'Pick a part of the jet to see the skill it stands for. Drag to look around.'}>
        <div className="chips" role="group" aria-label="Skills">
          {skills.map((k, i) => <button key={k.name} aria-pressed={i === on} onClick={() => setOn(i === on ? null : i)}>{k.name}</button>)}
        </div>
        {s && (
          <div className="detail" key={s.name} aria-live="polite">
            <p className="role">{s.role}.</p>
            <p><T>{s.use}</T></p>
            <p className="tools">{s.tools.join(', ')}</p>
          </div>
        )}
      </Card>
    </>
  )
}

/* ---------- Experience: scrub, and the aircraft assembles ---------- */

const BUILD: { parts: PartGroup[]; adds: string }[] = [
  { parts: [], adds: 'The airframe everything else attaches to' },
  { parts: ['controls', 'canopy', 'hud'], adds: 'Flight controls and a cockpit: it can act, and a person can steer' },
  { parts: ['engines', 'tail'], adds: 'Engines and rudders: connected systems that move it' },
  { parts: ['gear'], adds: 'Landing gear: what everyone else relies on' },
]

const ExperienceExhibit = () => {
  const [p, setP] = useState(0)
  const i = Math.round(p), s = experience.stations[i], last = BUILD.length - 1
  useEffect(() => {
    BUILD.forEach((b, k) => b.parts.forEach((part) => (stage.apart[part] = clamp(k - p, 0, 1) * (part === 'gear' ? 1.3 : 2.1))))
  }, [p])
  // The camera walks around the jet one step at a time, so scrubbing stays smooth
  useEffect(() => {
    stage.view = at([132, 108, 52, 118][i], [16, 14, 13, 5][i], [34, 35, 33, 34][i], 3.2)
    if (i) sfx.lock()
  }, [i])
  return (
    <Card id="experience" title="Build the aircraft" lead={`${experience.role}, ${experience.company}. Drag the slider to add each area of work.`}>
      <input className="range" type="range" min={0} max={last} step={0.01} value={p} aria-label="Assembly step" aria-valuetext={`${i + 1} of ${last + 1}: ${s.name}`}
        onChange={(e) => setP(+e.target.value)} onPointerUp={() => setP(Math.round(p))}
        onKeyDown={(e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); setP(clamp(i + d, 0, last)) } }} />
      <ol className="steps">{experience.stations.map((x, k) => <li key={x.name}><button aria-current={k === i || undefined} className={k <= i ? 'done' : ''} onClick={() => setP(k)}>{x.name}</button></li>)}</ol>
      <div className="detail" key={s.name} aria-live="polite">
        <p className="role">{BUILD[i].adds}.</p>
        <ul>{s.points.map((x, k) => <li key={k}><T>{x}</T></li>)}</ul>
      </div>
    </Card>
  )
}

/* ---------- Projects: three small things to operate ---------- */

/** Runs timed steps that stop cleanly if the visitor leaves midway. */
const useSequence = () => {
  const alive = useRef(0)
  useEffect(() => () => void alive.current++, [])
  return async (steps: [run: () => void, ms: number][]) => {
    const id = ++alive.current
    for (const [run, ms] of steps) {
      if (alive.current !== id) return
      run()
      await new Promise((r) => setTimeout(r, ms))
    }
  }
}
const resetCrew = () => {
  Object.assign(stage, { fuel: 0, cargo: 0, lights: false })
  sim.runup = false
}

type Turn = { ask: string; why: string; approve: string; other: string }
const PLAN: Turn[] = [
  { ask: 'Send the fuel truck to the right wing.', why: 'The tanks are low after landing.', approve: 'Approve', other: 'Unload cargo first' },
  { ask: 'Start the engines while the truck finishes, to save a minute.', why: 'It is the fastest order of steps.', approve: 'Approve anyway', other: 'Move the truck away first' },
  { ask: 'Light the apron and report ready.', why: 'Everything on the list is done.', approve: 'Approve', other: 'Report ready, leave the lights off' },
]

const Copilot = () => {
  const [n, setN] = useState(0), [busy, setBusy] = useState(false)
  const [log, setLog] = useState<[who: 'You' | 'Agent', text: string][]>([])
  const seq = useSequence(), end = useRef<HTMLOListElement>(null)
  const say = (who: 'You' | 'Agent', text: string) => setLog((l) => [...l, [who, text]])
  useEffect(() => { end.current?.scrollTo(0, 1e5) }, [log])
  const next = (k: number): [() => void, number] => [() => { setN(k); setBusy(false) }, 0]
  const decide = (yes: boolean) => {
    const t = PLAN[n]
    setBusy(true)
    say('You', yes ? t.approve : t.other)
    if (n === 0) void seq(yes
      ? [[() => { stage.fuel = 1; say('Agent', 'Truck is on its way.') }, 2900], [() => say('Agent', 'Fuel connected.'), 500], next(1)]
      : [[() => { stage.cargo = 1; say('Agent', 'Plan changed. Unloading cargo, then fuel.') }, 3000], [() => { stage.cargo = 0; stage.fuel = 1 }, 2900], [() => say('Agent', 'Cargo is off, fuel connected.'), 500], next(1)])
    if (n === 1) void seq(yes
      ? [[() => { sim.runup = true; say('Agent', 'Starting engines.') }, 1500], [() => { sim.runup = false; say('Agent', 'Stopped. The fuel truck is still connected, so I need you to decide again.') }, 900], next(1)]
      : [[() => { stage.fuel = 0; say('Agent', 'Good call. Moving the truck clear.') }, 2900], [() => { sim.runup = true; say('Agent', 'Area clear. Engines running.') }, 2600], [() => { sim.runup = false }, 300], next(2)])
    if (n === 2) void seq([[() => { stage.lights = yes; say('Agent', yes ? 'Apron lit. Ready for departure.' : 'Ready for departure. Lights left off.') }, 900], next(3)])
  }
  const again = () => { resetCrew(); setLog([]); setN(0) }
  const t = PLAN[n]
  return (
    <>
      <p>An agent is getting your jet ready for its next flight. It proposes each step, and nothing happens until you decide.</p>
      {log.length > 0 && <ol className="log" ref={end} aria-live="polite">{log.map(([who, text], i) => <li key={i} className={who === 'You' ? 'you' : ''}><b>{who}</b> {text}</li>)}</ol>}
      {busy ? <p className="working">Working on the apron</p> : t ? (
        <div className="ask" key={n}>
          <p><b>Agent proposes:</b> {t.ask}</p>
          <p className="tools">{t.why}</p>
          <div className="actions"><button className="btn primary" onClick={() => decide(true)}>{t.approve}</button><button className="btn" onClick={() => decide(false)}>{t.other}</button></div>
        </div>
      ) : (
        <div className="ask"><p>The agent did the work. You made the decisions that mattered.</p><div className="actions"><button className="btn" onClick={again}>Run it again</button></div></div>
      )}
    </>
  )
}

const TRIGGERS = ['Cargo arrives', 'The jet parks'] as const
const ACTIONS = ['Send the fuel truck', 'Light the apron', 'Run up the engines'] as const

const Automate = () => {
  const [when, setWhen] = useState(0), [then, setThen] = useState<number[]>([1]), [live, setLive] = useState(-2)
  const seq = useSequence(), running = live > -2
  const run = () => {
    resetCrew()
    const act: [() => void, number][] = then.map((a, i) => [() => {
      setLive(i)
      sfx.lock()
      if (a === 0) stage.fuel = 1
      if (a === 1) stage.lights = true
      if (a === 2) sim.runup = true
    }, [2900, 1700, 2600][a]])
    void seq([
      [() => { setLive(-1); if (when === 0) stage.cargo = 1; else sfx.radio() }, when === 0 ? 2800 : 900],
      ...act,
      [() => { sim.runup = false; setLive(-2) }, 0],
    ])
  }
  const toggle = (a: number) => setThen((t) => (t.includes(a) ? t.filter((x) => x !== a) : [...t, a]))
  return (
    <>
      <p>Choose what starts it and what should follow, then watch it happen without you.</p>
      <div className="flow">
        <h4 className={live === -1 ? 'live' : ''}>When</h4>
        <div className="chips" role="group" aria-label="Trigger">{TRIGGERS.map((t, i) => <button key={t} disabled={running} aria-pressed={when === i} onClick={() => setWhen(i)}>{t}</button>)}</div>
        <h4>Then, in this order</h4>
        <div className="chips" role="group" aria-label="Actions">{ACTIONS.map((t, i) => {
          const k = then.indexOf(i)
          return <button key={t} disabled={running} aria-pressed={k >= 0} className={k >= 0 && k === live ? 'live' : ''} onClick={() => toggle(i)}>{k >= 0 && <i>{k + 1}</i>}{t}</button>
        })}</div>
      </div>
      <div className="actions"><button className="btn primary" disabled={running || !then.length} onClick={run}>{running ? 'Running' : 'Set it off'}</button></div>
    </>
  )
}

const PROPS = [
  { name: 'canopy', type: '"closed" | "open"', values: ['closed', 'open', 'ajar'] },
  { name: 'panels', type: '"fitted" | "apart"', values: ['fitted', 'apart', 'missing'] },
  { name: 'engine', type: '"idle" | "afterburner"', values: ['idle', 'afterburner', 'warp'] },
] as const

const Sdk = () => {
  const [v, setV] = useState<number[]>([0, 0, 0])
  const bad = v.findIndex((x) => x === 2)
  useEffect(() => {
    if (bad >= 0) return // a type error never reaches the running jet
    stage.apart.canopy = v[0] ? 0.75 : 0
    for (const k of ['controls', 'tail', 'engines', 'gear'] as const) stage.apart[k] = v[1] ? 0.8 : 0
    sim.runup = v[2] === 1
  }, [v, bad])
  return (
    <>
      <p>This jet is a component. Click a value to change it, and the aircraft on the apron follows.</p>
      <pre className="code"><code>
        <span className="t">{'<Jet'}</span>{'\n'}
        {PROPS.map((p, i) => <span key={p.name}>{'  '}{p.name}=<button className={v[i] === 2 ? 'bad' : ''} aria-label={`${p.name}: ${p.values[v[i]]}. Change`} onClick={() => setV(v.map((x, k) => (k === i ? (x + 1) % 3 : x)))}>"{p.values[v[i]]}"</button>{'\n'}</span>)}
        <span className="t">{'/>'}</span>
      </code></pre>
      <p className={bad >= 0 ? 'types bad' : 'types'} role="status">
        {bad >= 0 ? `Type '"${PROPS[bad].values[2]}"' is not assignable to type '${PROPS[bad].type}'. Caught before it could reach the jet.` : 'No type errors.'}
      </p>
    </>
  )
}

const DEMOS = [
  { name: 'Copilot', body: Copilot, view: at(104, 10, 40, 4.5), about: 'the idea behind agentic work with a person in control' },
  { name: 'Automate', body: Automate, view: at(82, 13, 44, 4.5), about: 'the idea behind developer automation' },
  { name: 'React SDK', body: Sdk, view: at(126, 12, 30, 3.4), about: 'what a typed React component API feels like' },
]

const ProjectsExhibit = () => {
  const [i, setI] = useState(0)
  const { body: Body, view: v, about } = DEMOS[i]
  useEffect(() => {
    clearStage()
    stage.view = v
  }, [v])
  return (
    <Card id="projects" title="Try the work">
      <div className="tabs" role="group" aria-label="Demos">{DEMOS.map((d, k) => <button key={d.name} aria-selected={k === i} aria-pressed={k === i} onClick={() => setI(k)}>{d.name}</button>)}</div>
      <Body key={i} />
      <p className="fine">A demonstration of {about}, not the product itself.</p>
    </Card>
  )
}

/* ---------- Contact: find the signal ---------- */

const LOW = 118, HIGH = 137
const SIGNALS = [
  { at: 120.4, key: 'email', name: 'Email' }, { at: 125.2, key: 'linkedin', name: 'LinkedIn' },
  { at: 129.9, key: 'github', name: 'GitHub' }, { at: 134.6, key: 'resume', name: 'Résumé' },
] as const

const ContactExhibit = () => {
  const [mhz, setMhz] = useState(122.8), wave = useRef<SVGPathElement>(null), clear = useRef(0)
  const near = SIGNALS.reduce((a, b) => (Math.abs(b.at - mhz) < Math.abs(a.at - mhz) ? b : a))
  const strength = clamp(1.25 - Math.abs(near.at - mhz) / 1.1, 0, 1), found = strength > 0.85 ? near : null
  useEffect(() => { stage.view = at(112, 7, 52, 10, 50) }, [])
  useEffect(() => { stage.static = 1 - strength }, [strength])
  useEffect(() => { if (found) sfx.lock() }, [found])
  useFrameLoop(() => {
    clear.current += (strength - clear.current) * 0.12
    const t = performance.now() / 1000, c = clear.current
    let d = ''
    for (let x = 0; x <= 120; x++) {
      const signal = Math.sin(x * 0.32 + t * 7) * Math.sin(x * 0.045 + t * 1.3) * 17 * c
      const hiss = (Math.sin(x * 12.9898 + Math.floor(t * 24) * 78.233) * 43758.5453) % 1
      d += `${x ? 'L' : 'M'}${x * 3} ${(24 + signal + hiss * 15 * (1 - c)).toFixed(1)}`
    }
    wave.current?.setAttribute('d', d)
  })
  return (
    <Card id="contact" title="Find the signal" lead={`Four stations are transmitting. ${TOUCH ? 'Drag' : 'Turn'} the dial until the noise clears.`}>
      <svg className={found ? 'wave found' : 'wave'} viewBox="0 0 360 48" preserveAspectRatio="none" aria-hidden><path ref={wave} /></svg>
      <p className="mhz">{mhz.toFixed(1)} <small>MHz</small></p>
      <input className="range" type="range" min={LOW} max={HIGH} step={0.1} value={mhz} aria-label="Radio frequency" aria-valuetext={`${mhz.toFixed(1)} megahertz, ${found ? `${found.name} found` : 'static'}`} onPointerDown={wakeAudio} onChange={(e) => setMhz(+e.target.value)} />
      <div className="presets">{SIGNALS.map((s, i) => <button key={s.key} style={{ left: `${((s.at - LOW) / (HIGH - LOW)) * 100}%` }} aria-label={`Tune to ${s.name}`} onClick={() => { wakeAudio(); setMhz(s.at) }}>{i + 1}</button>)}</div>
      <div className="detail" aria-live="polite">
        {found ? <><p className="role">{found.name}, loud and clear.</p>{contact[found.key] ? <ContactLink kind={found.key} primary /> : <p><T>{{ todo: `${found.name} link` }}</T></p>}</> : <p className="tools">{strength > 0.2 ? 'Something is coming through. Keep going.' : 'Only static here.'}</p>}
      </div>
    </Card>
  )
}

/* ---------- Shell ---------- */

const Card = ({ id, title, lead, children }: { id: SectionId; title: string; lead?: string; children: ReactNode }) => (
  <section className="exhibit" aria-label={title}>
    <header><p className="place">{sim.site.name}</p><h2>{title}</h2>{lead && <p>{lead}</p>}</header>
    <div className="body">{children}</div>
    <footer>
      <button className="btn primary" onClick={takeOff}>{!TOUCH && <kbd>Space</kbd>} Take off</button>
      <button className="btn" onClick={() => openSection(id)}>{!TOUCH && <kbd>E</kbd>} Read the details</button>
    </footer>
  </section>
)

/** Sections with something to operate on arrival. The others open straight into reading. */
export const EXHIBITS: Partial<Record<string, () => ReactNode>> = { skills: SkillsExhibit, experience: ExperienceExhibit, projects: ProjectsExhibit, contact: ContactExhibit }

export const Exhibit = () => {
  const Body = EXHIBITS[sim.site.id]
  useEffect(() => clearStage, [])
  return Body ? <Body /> : null
}
