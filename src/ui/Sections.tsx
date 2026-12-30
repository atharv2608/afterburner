import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { achievements } from '../data/achievements.ts'
import type { SectionId } from '../data/destinations.ts'
import { experience } from '../data/experience.ts'
import { about, contact, profile, type Text } from '../data/profile.ts'
import { projects } from '../data/projects.ts'
import { skills } from '../data/skills.ts'

/** Runs every frame without re-rendering React; used for anything that tracks the jet. */
export const useFrameLoop = (fn: () => void) => {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    let id = 0
    const tick = () => { ref.current(); id = requestAnimationFrame(tick) }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])
}

export const T = ({ children }: { children: Text }) =>
  typeof children === 'string' ? <>{children}</> : <span className="todo"><b>To be confirmed</b> {children.todo}</span>

const Tabs = ({ label, names, children }: { label: string; names: string[]; children: (i: number) => React.ReactNode }) => {
  const [i, setI] = useState(0)
  const onKey = (e: KeyboardEvent) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!d) return
    e.preventDefault()
    const n = (i + d + names.length) % names.length
    setI(n)
    ;(e.currentTarget.children[n] as HTMLElement).focus()
  }
  return (
    <>
      <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
        {names.map((n, k) => <button key={n} role="tab" aria-selected={k === i} tabIndex={k === i ? 0 : -1} onClick={() => setI(k)}>{n}</button>)}
      </div>
      <div role="tabpanel" aria-label={names[i]} className="tabpanel" key={i}>{children(i)}</div>
    </>
  )
}

const Experience = ({ flat }: { flat?: boolean }) => {
  const station = (i: number) => {
    const s = experience.stations[i]
    return (
      <section key={s.name}>
        <h3>{s.name}</h3>
        <p className="lede">{s.summary}</p>
        <ul>{s.points.map((p, k) => <li key={k}><T>{p}</T></li>)}</ul>
      </section>
    )
  }
  return (
    <>
      <p className="lede">{experience.summary}</p>
      <dl className="facts">
        <div><dt>Role</dt><dd>{experience.role}</dd></div>
        <div><dt>Company</dt><dd>{experience.company}</dd></div>
        <div><dt>Since</dt><dd><T>{experience.period}</T></dd></div>
      </dl>
      {flat ? experience.stations.map((_, i) => station(i)) : <Tabs label="Work stations" names={experience.stations.map((s) => s.name)}>{station}</Tabs>}
    </>
  )
}

const Skills = () => (
  <div className="rows">
    {skills.map((s) => (
      <section key={s.name}>
        <h3>{s.name}</h3>
        <div><p><T>{s.use}</T></p><p className="tools">{s.tools.join(', ')}</p></div>
      </section>
    ))}
  </div>
)

const Projects = ({ flat }: { flat?: boolean }) => {
  const file = (i: number) => {
    const p = projects[i]
    const rows: [string, Text][] = [['Problem', p.problem], ['Approach', p.approach], ['My contribution', p.contribution], ['Architecture', p.architecture], ['Challenges', p.challenges], ['Outcome', p.outcome]]
    return (
      <section key={p.name}>
        <h3 className="big">{p.name}</h3>
        <p className="lede"><T>{p.overview}</T></p>
        <p className="tools">{p.stack.join(', ')}</p>
        <div className="rows">{rows.map(([k, v]) => <section key={k}><h3>{k}</h3><div><p><T>{v}</T></p></div></section>)}</div>
        {p.links.map((l) => <a key={l.href} className="btn" href={l.href} target="_blank" rel="noreferrer">{l.label}</a>)}
      </section>
    )
  }
  return flat ? <>{projects.map((_, i) => file(i))}</> : <Tabs label="Mission files" names={projects.map((p) => p.mission)}>{file}</Tabs>
}

const Achievements = () => (
  <div className="rows">{achievements.map((a) => <section key={a.title}><h3>{a.title}</h3><div><p><T>{a.detail}</T></p></div></section>)}</div>
)

const About = () => (
  <>
    <p className="lede">{profile.intro}</p>
    <div className="rows">{about.map((a) => <section key={a.title}><h3>{a.title}</h3><div><p><T>{a.body}</T></p></div></section>)}</div>
  </>
)

const LINKS = { email: 'Establish communication', linkedin: 'Send transmission on LinkedIn', github: 'GitHub', resume: 'Résumé' }
export const ContactLink = ({ kind, primary }: { kind: keyof typeof contact; primary?: boolean }) => {
  const to = contact[kind], cls = primary ? 'btn primary' : 'btn'
  if (!to) return <button className="btn" disabled>{LINKS[kind]}</button>
  return kind === 'email' ? <a className={cls} href={`mailto:${to}`}>{LINKS[kind]}</a> : <a className={cls} href={to} target="_blank" rel="noreferrer">{LINKS[kind]}</a>
}

const Contact = () => {
  const missing = Object.entries(contact).filter(([, v]) => !v).map(([k]) => ({ email: 'email', linkedin: 'LinkedIn', github: 'GitHub', resume: 'résumé' })[k])
  return (
    <>
      <p className="lede">Open to conversations about engineering, agentic systems and good tools.</p>
      <div className="actions"><ContactLink kind="email" primary /><ContactLink kind="linkedin" /></div>
      <div className="actions"><ContactLink kind="github" /><ContactLink kind="resume" /></div>
      {missing.length > 0 && <p><T>{{ todo: missing.join(', ') }}</T></p>}
    </>
  )
}

export const SectionBody = ({ id, flat }: { id: SectionId; flat?: boolean }) => {
  switch (id) {
    case 'experience': return <Experience flat={flat} />
    case 'skills': return <Skills />
    case 'projects': return <Projects flat={flat} />
    case 'achievements': return <Achievements />
    case 'about': return <About />
    case 'contact': return <Contact />
  }
}
