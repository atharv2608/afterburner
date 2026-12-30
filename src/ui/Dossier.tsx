import { useEffect, useRef } from 'react'
import { closeSection, openSection, takeOff, travel } from '../actions.ts'
import { siteById, SITES } from '../data/destinations.ts'
import { sim } from '../sim/sim.ts'
import { TOUCH, useStore } from '../store.ts'
import { SectionBody } from './Sections.tsx'

/** The reading surface: plain, high-contrast HTML, independent of the 3D scene behind it. */
export const Dossier = () => {
  const id = useStore((s) => s.dossier)
  const phase = useStore((s) => s.phase)
  const heading = useRef<HTMLHeadingElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    scroll.current?.scrollTo(0, 0)
  }, [id])
  if (!id) return null
  const site = siteById(id), i = SITES.indexOf(site), next = SITES[(i + 1) % SITES.length]
  const here = phase === 'DESTINATION_CONTENT' && sim.site.id === id
  return (
    <aside className="dossier" role="dialog" aria-labelledby="dossier-title">
      <nav aria-label="Portfolio sections">
        {SITES.map((s) => <button key={s.id} aria-current={s.id === id || undefined} onClick={() => openSection(s.id as typeof id)}>{s.section}</button>)}
      </nav>
      <header>
        <div>
          <p className="place">{site.name}</p>
          <h2 id="dossier-title" ref={heading} tabIndex={-1}>{site.section}</h2>
        </div>
        <button className="btn close" onClick={closeSection}>Close {!TOUCH && <kbd>Esc</kbd>}</button>
      </header>
      <div className="scroll" ref={scroll}><SectionBody key={id} id={id} /></div>
      <footer>
        {here ? <button className="btn primary" onClick={takeOff}>Take off</button> : <button className="btn" onClick={() => travel(id)}>Fly there</button>}
        <button className="btn" onClick={() => openSection(next.id as typeof id)}>Next: {next.section}</button>
      </footer>
    </aside>
  )
}

/** The aircraft's licence (CC BY 4.0) requires this credit to stay visible. */
export const Credits = () => (
  <p className="credits">
    Aircraft: <a href="https://sketchfab.com/3d-models/01b4128f65094d899e10c659e60f0858" target="_blank" rel="noreferrer">“F22”</a> by <a href="https://sketchfab.com/manilov.ap" target="_blank" rel="noreferrer">manilov.ap</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>, modified. Sky and ground textures: <a href="https://polyhaven.com" target="_blank" rel="noreferrer">Poly Haven</a>, CC0.
  </p>
)

export const Lite = ({ reason }: { reason?: string }) => (
  <main className="lite">
    <header>
      <p className="mark">Afterburner</p>
      <h1>The engineer behind the systems.</h1>
      {reason && <p>{reason}</p>}
      <nav aria-label="Sections">{SITES.map((s) => <a key={s.id} href={`#${s.id}`}>{s.section}</a>)}</nav>
      {!reason && <button className="btn primary" onClick={() => useStore.setState({ lite: false })}>Return to the runway</button>}
    </header>
    {SITES.map((s) => (
      <article key={s.id} id={s.id}>
        <p className="place">{s.name}</p>
        <h2>{s.section}</h2>
        <SectionBody id={s.id as never} flat />
      </article>
    ))}
    <Credits />
  </main>
)
