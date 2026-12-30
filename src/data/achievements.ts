import { type Text, todo } from './profile.ts'

/** Add only accomplishments you can point to. */
export const achievements: { title: string; detail: Text }[] = [
  { title: 'Associate Software Engineer, Contentstack', detail: 'Working across core engineering and AI product development.' },
  { title: 'Awards and recognition', detail: todo('Name, issuer and year') },
  { title: 'Certifications', detail: todo('Certificate, issuer and link') },
  { title: 'Engineering milestones', detail: todo('A launch or contribution you can link to') },
]
