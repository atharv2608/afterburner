import { useEffect, useRef, useState, type PointerEvent } from 'react'
import * as THREE from 'three'
import { doSkip, isCinematic, openSection, retry, takeOff, toggleAutopilot, togglePause, toggleRadar, travel } from '../actions.ts'
import { sfx, wakeAudio } from '../audio.ts'
import { ALL_SITES, siteById, SITES, type SectionId, type SiteId } from '../data/destinations.ts'
import { profile } from '../data/profile.ts'
import { look, view } from '../scene/Rig.tsx'
import { clamp, wrap } from '../sim/math.ts'
import { altitude, type Cue, cues, input, isManual, isMoving, linePoint, remaining, ROTATE, sim } from '../sim/sim.ts'
import { firstTier, TOUCH, useStore } from '../store.ts'
import { Credits } from './Dossier.tsx'

const set = useStore.setState
const km = (m: number) => `${(m / 1000).toFixed(1)} km`

/** Runs every frame without re-rendering React; used for anything that tracks the jet. */
const useFrameLoop = (fn: () => void) => {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    let id = 0
    const tick = () => { ref.current(); id = requestAnimationFrame(tick) }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])
}

const TopBar = () => {
  const dossier = useStore((s) => s.dossier)
  const muted = useStore((s) => s.muted)
  return (
    <header className="top">
      <p className="mark">Afterburner<span>Flight system</span></p>
      {!dossier && <nav aria-label="Portfolio sections">
        {SITES.map((s) => <button key={s.id} aria-current={dossier === s.id || undefined} onClick={() => openSection(s.id as SectionId)}>{s.section}</button>)}
      </nav>}
      {!dossier && <div className="tools-bar">
        <button onClick={() => { wakeAudio(); set({ muted: !muted }) }} aria-pressed={!muted}>{muted ? 'Sound off' : 'Sound on'}</button>
        <button onClick={togglePause}>Menu</button>
      </div>}
    </header>
  )
}

const Preflight = () => {
  const phase = useStore((s) => s.phase)
  const bar = useRef<HTMLSpanElement>(null), systems = useRef<HTMLSpanElement>(null)
  useFrameLoop(() => {
    bar.current?.style.setProperty('transform', `scaleX(${sim.hold})`)
    if (systems.current) systems.current.textContent = sim.phase !== 'ENGINE_STARTING' ? '3 seconds required' : sim.hold < 0.34 ? 'Avionics online' : sim.hold < 0.67 ? 'Fuel pressure rising' : 'Turbines spooling'
  })
  const hold = (on: boolean) => (e: PointerEvent | React.KeyboardEvent) => {
    if ('pointerId' in e && on) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    wakeAudio()
    input.hold = on
  }
  const starting = phase === 'ENGINE_STARTING'
  return (
    <section className={`preflight${starting ? ' on' : ''}`} aria-label="Engine start">
      <dl>
        <div><dt>Aircraft status</dt><dd>Parked on runway</dd></div>
        <div><dt>Pilot</dt><dd>{profile.callsign}</dd></div>
        <div><dt>Flight mode</dt><dd>{starting ? 'Starting' : 'Standby'}</dd></div>
      </dl>
      <div className="start">
        <h1>Ready for takeoff?</h1>
        <button data-hold className="hold" onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerCancel={hold(false)} onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => e.key === 'Enter' && !e.repeat && hold(true)(e)} onKeyUp={(e) => e.key === 'Enter' && hold(false)(e)}>
          <span className="fill" ref={bar} />
          <span className="label">{TOUCH ? 'Press and hold' : <>Hold <kbd>Space</kbd></>} to start engine</span>
          <span className="sub" ref={systems}>3 seconds required</span>
        </button>
      </div>
    </section>
  )
}

const v = new THREE.Vector3()

const Flight = () => {
  const phase = useStore((s) => s.phase)
  const locked = useStore((s) => s.locked)
  const target = useStore((s) => s.target)
  const cockpit = useStore((s) => s.cockpit)
  const spd = useRef<HTMLElement>(null), alt = useRef<HTMLElement>(null), hdg = useRef<HTMLElement>(null), left = useRef<HTMLElement>(null)
  const tags = useRef(new Map<SiteId, HTMLButtonElement>())
  const reticle = useRef<HTMLDivElement>(null)

  useFrameLoop(() => {
    if (spd.current) spd.current.textContent = String(Math.round(sim.speed * 1.944))
    if (alt.current) alt.current.textContent = String(Math.max(0, Math.round((altitude(sim) * 3.281) / 10) * 10))
    if (hdg.current) hdg.current.textContent = String((Math.round((sim.hdg * 180) / Math.PI) + 360) % 360).padStart(3, '0')
    const cam = view.camera
    if (!cam) return
    if (left.current && sim.route) left.current.textContent = km(Math.max(0, Math.hypot(sim.x - sim.route.site.x, sim.z - sim.route.site.z)))
    let best: SiteId | null = null, bestAngle = 0.2
    const w = innerWidth, h = innerHeight
    const free = sim.phase === 'FLIGHT', show = free || sim.phase === 'DESTINATION_SELECTED'
    for (const s of ALL_SITES) {
      const el = tags.current.get(s.id)
      if (!el) continue
      v.set(s.x, s.elev + (s.id === 'achievements' ? 100 : 55), s.z)
      const d = Math.hypot(s.x - sim.x, s.z - sim.z)
      v.project(cam)
      const ahead = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05
      const on = show && ahead && (free ? (s.id !== 'base' || d > 1500) && !(s.id === sim.target && d < 1800) : s.id === sim.target)
      el.style.visibility = on ? 'visible' : 'hidden'
      if (!on) continue
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`
      el.style.opacity = String(clamp(1.25 - d / 7500, 0.45, 1))
      ;(el.lastChild as HTMLElement).textContent = km(d)
      const angle = Math.hypot(v.x * cam.aspect, v.y) * Math.tan((cam.fov * Math.PI) / 360)
      if (free && angle < bestAngle * (s.id === useStore.getState().locked ? 1.25 : 1)) { bestAngle = angle; best = s.id }
    }
    if (best !== useStore.getState().locked) {
      if (best) sfx.lock()
      set({ locked: best })
    }
    reticle.current?.classList.toggle('lock', !!best)
  })

  const free = phase === 'FLIGHT'
  return (
    <>
      {free && <div className="reticle" ref={reticle} aria-hidden />}
      <div className="tags">
        {ALL_SITES.map((s) => (
          <button key={s.id} ref={(el) => void (el ? tags.current.set(s.id, el) : tags.current.delete(s.id))} className={locked === s.id || target === s.id ? 'tag lock' : 'tag'} style={{ visibility: 'hidden' }} onClick={() => travel(s.id)} tabIndex={-1}>
            <b>{s.name}</b><em />
          </button>
        ))}
      </div>
      {isMoving(phase) && (
        <dl className="gauges">
          <div><dt>Knots</dt><dd ref={spd} /></div>
          <div><dt>Feet</dt><dd ref={alt} /></div>
          <div><dt>Heading</dt><dd ref={hdg} /></div>
        </dl>
      )}
      <div className="prompt">
        {free && target && <button className="btn primary" onClick={toggleAutopilot}>{!TOUCH && <kbd>E</kbd>} Autopilot to {siteById(target).name}</button>}
        {(phase === 'DESTINATION_SELECTED' || phase === 'LANDING') && target && <p>Autopilot to {siteById(target).name}, <span ref={left} /></p>}
        {isCinematic() && <button className="btn" onClick={doSkip}>{phase === 'ENGINE_RUNNING' || phase === 'TAKEOFF' ? 'Skip takeoff' : 'Skip'} {!TOUCH && <kbd>Enter</kbd>}</button>}
      </div>
      {isMoving(phase) && (
        <div className="corner">
          {TOUCH && isManual(phase) && ([['Throttle', 'boost'], ['Brake', 'slow']] as const).map(([label, k]) => (
            <button key={k} className="btn" onPointerDown={() => (input[k] = true)} onPointerUp={() => (input[k] = false)} onPointerCancel={() => (input[k] = false)} onContextMenu={(e) => e.preventDefault()}>{label}</button>
          ))}
          <button className="btn" aria-pressed={cockpit} onClick={() => set({ cockpit: !cockpit })}>{cockpit ? 'Chase view' : 'Cockpit'} {!TOUCH && <kbd>C</kbd>}</button>
        </div>
      )}
    </>
  )
}

const KEY: Record<Cue['do'], string | null> = { power: 'Shift', slow: 'Q', up: 'W', down: 'S', left: 'A', right: 'D', ok: null }
const DRAG: Record<Cue['do'], string | null> = { power: 'Throttle', slow: 'Brake', up: 'Drag up', down: 'Drag down', left: 'Drag left', right: 'Drag right', ok: null }

/** Driving-game style instructor: one big instruction, the key that does it, and a speed bar with its limit. */
const Assist = () => {
  const phase = useStore((s) => s.phase)
  const invert = useStore((s) => s.invert)
  const [list, setList] = useState<Cue[]>([])
  const last = useRef({ id: '', at: 0 }), note = useRef<HTMLSpanElement>(null), bar = useRef<HTMLDivElement>(null)
  useFrameLoop(() => {
    const now = cues(sim), id = now.map((c) => c.say + c.tone).join()
    // Hold each instruction long enough to read, unless the new one is urgent
    if (id !== last.current.id && (now[0]?.tone === 'stop' || performance.now() - last.current.at > 450)) {
      if (now[0]?.tone === 'stop' && list[0]?.say !== now[0].say && now[0].say !== 'Brake') sfx.warn()
      last.current = { id, at: performance.now() }
      setList(now)
    }
    if (note.current && now[0]?.say === list[0]?.say) note.current.textContent = now[0]?.note ?? ''
    if (bar.current) {
      const l = sim.phase === 'FLIGHT' ? sim.line : null
      const max = l ? linePoint(l, remaining(l)).max : sim.phase === 'TAKEOFF' ? ROTATE : 0
      bar.current.style.visibility = max ? 'visible' : 'hidden'
      bar.current.style.setProperty('--v', String(clamp(sim.speed / 250, 0, 1)))
      bar.current.style.setProperty('--max', String(max / 250))
    }
  })
  if (!isManual(phase)) return null
  const flip: Partial<Record<Cue['do'], Cue['do']>> = invert ? { up: 'down', down: 'up' } : {}
  const hint = (c: Cue) => (TOUCH ? DRAG[c.do] : KEY[flip[c.do] ?? c.do])
  const [main, ...rest] = list
  return (
    <div className={`assist ${main?.tone ?? ''}`} role="status">
      {main && <p className={main.do === 'ok' ? 'calm' : ''}>{hint(main) && !TOUCH && <kbd>{hint(main)}</kbd>}{main.say}</p>}
      <span className="note" ref={note} />
      <div className="speed" ref={bar} aria-hidden><i /><b /></div>
      {rest.length > 0 && <ul>{rest.map((c) => <li key={c.say}>{!TOUCH && <kbd>{hint(c)}</kbd>}{c.say}</li>)}</ul>}
    </div>
  )
}

const Crash = () => {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus({ preventScroll: true }), [])
  if (!sim.crash) return null
  return (
    <div className="crash" role="alertdialog" aria-labelledby="crash-title">
      <h2 id="crash-title">Aircraft lost</h2>
      <p>{sim.crash.reason}</p>
      <div className="actions">
        <button data-hold ref={first} className="btn primary" onClick={() => retry()}>{!TOUCH && <kbd>Space</kbd>} {sim.crash.approach ? 'Retry the landing' : 'Back to the runway'}</button>
        {sim.crash.approach && <button className="btn" onClick={() => retry(true)}>{!TOUCH && <kbd>E</kbd>} Let autopilot land it</button>}
      </div>
    </div>
  )
}

const RANGE = 4200

/** The scope is always on screen; R opens the list of destinations above it. */
const Radar = () => {
  const phase = useStore((s) => s.phase)
  const target = useStore((s) => s.target)
  const locked = useStore((s) => s.locked)
  const open = useStore((s) => s.radar)
  const scope = useRef<SVGGElement>(null), sweep = useRef<SVGPathElement>(null), list = useRef<HTMLUListElement>(null)
  useFrameLoop(() => {
    sweep.current?.setAttribute('transform', `rotate(${(performance.now() / 14) % 360})`)
    ALL_SITES.forEach((s, i) => {
      const dx = s.x - sim.x, dz = s.z - sim.z, d = Math.hypot(dx, dz)
      const a = wrap(Math.atan2(dx, -dz) - sim.hdg), r = Math.min(1, d / RANGE) * 84
      scope.current?.children[i].setAttribute('transform', `translate(${Math.sin(a) * r} ${-Math.cos(a) * r})`)
      const cell = list.current?.children[i]?.querySelector('em')
      const side = Math.abs(a) < 0.35 ? 'ahead' : Math.abs(a) > 2.7 ? 'behind' : a > 0 ? 'right' : 'left'
      if (cell) cell.textContent = d < 200 ? 'here' : `${km(d)} ${side}`
    })
  })
  return (
    <aside className={open ? 'radar open' : 'radar'} aria-label="Radar">
      {open && (
        <div className="list">
          <header><h2>Destinations</h2><button className="btn close" onClick={toggleRadar}>Close {!TOUCH && <kbd>R</kbd>}</button></header>
          <ul ref={list}>
            {ALL_SITES.map((s) => (
              <li key={s.id} className={s.id === target ? 'on' : ''}>
                <button onClick={() => travel(s.id)} aria-label={`Set course for ${s.name}`}><b>{s.name}</b><i>{s.id === 'base' ? 'Return to base' : s.section}</i><em /></button>
                {s.id !== 'base' && <button className="read" onClick={() => openSection(s.id as SectionId)} aria-label={`Read ${s.section} now`}>Read</button>}
              </li>
            ))}
          </ul>
          <p>{isMoving(phase) ? 'Pick one to set course. A line will lead you there.' : 'Pick one to set course, then take off.'}</p>
        </div>
      )}
      <button className="scope" onClick={toggleRadar} aria-expanded={open} aria-label="Radar, show destinations">
        <svg viewBox="-100 -100 200 200" aria-hidden>
          <circle className="glass" r="97" /><circle r="64" /><circle r="32" /><path d="M0-96V96M-96 0H96" />
          <path ref={sweep} className="sweep" d="M0 0L0-96A96 96 0 0 0-48-83.1Z" />
          <g ref={scope}>{ALL_SITES.map((s) => <g key={s.id} className={s.id === target || s.id === locked ? 'blip on' : 'blip'}><circle r={s.id === 'base' ? 4 : 6} /></g>)}</g>
          <path className="own" d="M0-10L7 8L0 4L-7 8Z" />
        </svg>
      </button>
    </aside>
  )
}

const Menu = () => {
  const { muted, quality, calm, invert } = useStore()
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  const row = (label: string, on: boolean, change: () => void, note: string) => (
    <label><span>{label}<small>{note}</small></span><input type="checkbox" role="switch" checked={on} onChange={change} /></label>
  )
  return (
    <div className="veil" onClick={(e) => e.target === e.currentTarget && togglePause()}>
      <div className="menu" role="dialog" aria-modal="true" aria-label="Menu">
        <h2>Paused</h2>
        <div className="actions">
          <button ref={first} className="btn primary" onClick={togglePause}>Resume</button>
          <button className="btn" onClick={() => set({ paused: false, radar: true })}>Destinations</button>
          {!sim.grounded && <button className="btn" onClick={() => travel('base')}>Return to base</button>}
          <button className="btn" onClick={() => set({ paused: false, dossier: null, lite: true })}>Text version</button>
        </div>
        <div className="cols">
          <fieldset>
            <legend>Settings</legend>
            {row('Sound', !muted, () => { wakeAudio(); set({ muted: !muted }) }, 'Engine, wind and radio')}
            {row('High quality graphics', quality === 'high', () => { const q = quality === 'high' ? 'low' : 'high'; set({ quality: q, tier: firstTier(q) }) }, 'Turn off for smoother flight')}
            {row('Reduced motion', calm, () => set({ calm: !calm }), 'Skips cinematics, steadies the camera')}
            {row('Invert pitch', invert, () => set({ invert: !invert }), 'W dives, S climbs')}
          </fieldset>
          <dl className="keys">
            {[['W S', invert ? 'Dive, climb' : 'Climb, dive'], ['A D', 'Bank and turn'], ['Shift', 'Throttle, afterburner'], ['Q', 'Brake, slow down'], ['Drag', 'Look around'], ['E', 'Autopilot on, off'], ['R', 'Radar'], ['C', 'Cockpit view'], ['B', 'Course to base'], ['Enter', 'Skip'], ['M', 'Mute']].map(([k, d]) => <div key={k}><dt>{k.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{d}</dd></div>)}
          </dl>
        </div>
        <Credits />
      </div>
    </div>
  )
}

/** Drag to look around with a mouse, or to steer on a touchscreen. */
const Pad = () => {
  const down = (e: PointerEvent) => {
    wakeAudio()
    e.currentTarget.setPointerCapture(e.pointerId)
    Object.assign(look, { active: true, px: e.clientX, py: e.clientY })
  }
  const move = (e: PointerEvent) => {
    if (!look.active) return
    const dx = e.clientX - look.px, dy = e.clientY - look.py
    if (e.pointerType === 'touch' && isManual(sim.phase)) {
      input.roll = clamp(dx / 90, -1, 1)
      input.pitch = clamp(-dy / 110, -1, 1)
      return
    }
    look.az = clamp(look.az + dx * 0.0045, -Math.PI, Math.PI)
    look.el = clamp(look.el + dy * 0.0035, -0.5, 1.1)
    look.px = e.clientX
    look.py = e.clientY
  }
  const up = (e: PointerEvent) => {
    look.active = false
    if (e.pointerType === 'touch') input.roll = input.pitch = 0
  }
  return <div className="pad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
}

export const Hud = () => {
  const phase = useStore((s) => s.phase)
  const dossier = useStore((s) => s.dossier)
  const paused = useStore((s) => s.paused)
  const radio = useStore((s) => s.radio)
  const loaded = useStore((s) => s.loaded)
  const parked = phase === 'DESTINATION_CONTENT'
  return (
    <div className={`hud${loaded ? ' ready' : ''}`}>
      <Pad />
      {!dossier && (phase === 'RUNWAY_IDLE' || phase === 'ENGINE_STARTING') && <Preflight />}
      {!dossier && <Flight />}
      {parked && !dossier && (
        <div className="prompt">
          <button className="btn primary" onClick={takeOff}>{!TOUCH && <kbd>Space</kbd>} Take off</button>
          <button className="btn" onClick={() => openSection(sim.site.id as SectionId)}>{!TOUCH && <kbd>E</kbd>} Read {sim.site.section}</button>
        </div>
      )}
      <p className="radio" aria-live="polite">{radio && !dossier && <span key={radio}>{radio}</span>}</p>
      {!dossier && <Assist />}
      {!dossier && <Radar />}
      {phase === 'CRASHED' && !dossier && <Crash />}
      <TopBar />
      {paused && <Menu />}
    </div>
  )
}
