import { useState, type KeyboardEvent } from 'react'
import { achievements } from '../data/achievements.ts'
import type { SectionId } from '../data/destinations.ts'
import { experience } from '../data/experience.ts'
import { about, contact, profile, type Text } from '../data/profile.ts'
import { projects } from '../data/projects.ts'
import { skills } from '../data/skills.ts'

const T = ({ children }: { children: Text }) =>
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

const Contact = () => {
  const link = (label: string, href: string | null, primary = false) =>
    href ? <a className={primary ? 'btn primary' : 'btn'} href={href} {...(href.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noreferrer' })}>{label}</a>
      : <button className="btn" disabled>{label}</button>
  const missing = Object.entries(contact).filter(([, v]) => !v).map(([k]) => ({ email: 'email', linkedin: 'LinkedIn', github: 'GitHub', resume: 'résumé' })[k])
  return (
    <>
      <p className="lede">Open to conversations about engineering, agentic systems and good tools.</p>
      <div className="actions">
        {link('Establish communication', contact.email && `mailto:${contact.email}`, true)}
        {link('Send transmission on LinkedIn', contact.linkedin)}
      </div>
      <div className="actions">{link('GitHub', contact.github)}{link('Résumé', contact.resume)}</div>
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
