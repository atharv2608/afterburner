/**
 * Portfolio content lives in src/data and nowhere else.
 * `todo(...)` marks anything not yet verified. It renders as a visible "to be confirmed" note, never as a claim.
 */
export type Todo = { todo: string }
export type Text = string | Todo
export const todo = (what: string): Todo => ({ todo: what })

export const profile = {
  callsign: 'ATHARV',
  role: 'Associate Software Engineer',
  company: 'Contentstack',
  intro: 'Software engineer working at the intersection of core engineering and AI, building intelligent developer experiences, agentic systems and scalable interfaces.',
}

/** Fill these in to switch the matching buttons on. Leave as null to keep them marked as missing. */
export const contact: Record<'email' | 'linkedin' | 'github' | 'resume', string | null> = {
  email: null, // 'you@example.com'
  linkedin: null, // 'https://www.linkedin.com/in/...'
  github: null, // 'https://github.com/...'
  resume: null, // './resume.pdf', placed in /public
}

export const about: { title: string; body: Text }[] = [
  { title: 'Areas of interest', body: 'Agentic AI, human-in-the-loop workflows, SDK architecture and the tools developers use every day.' },
  { title: 'Engineering philosophy', body: todo('A few sentences in your own words') },
  { title: 'Currently learning', body: todo('What you are studying or experimenting with now') },
  { title: 'Career direction', body: todo('Where you want to go next') },
  { title: 'Away from the keyboard', body: todo('Personal interests') },
]
