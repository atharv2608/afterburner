import { type Text, todo } from './profile.ts'

export const experience = {
  role: 'Associate Software Engineer',
  company: 'Contentstack',
  period: todo('Start date') as Text,
  summary: 'Core engineering and AI product development: the SDKs that products are built on, and the agentic experiences built on top of them.',
  stations: [
    { name: 'SDK architecture', summary: 'TypeScript and React SDK architecture.', points: ['Works on the structure of a TypeScript and React SDK.', todo('Scope of ownership, and a design decision worth explaining')] },
    { name: 'Agent runtime', summary: 'Agentic AI and copilot experiences with people kept in control.', points: ['Builds agentic AI and copilot experiences.', 'Works on human-in-the-loop workflows, where a person can review and steer what an agent does.', todo('A concrete feature and your part in it')] },
    { name: 'Integration systems', summary: 'Connecting products through integrations and automation.', points: ['Contributes to integrations and automation.', todo('Which systems, and what they made possible')] },
    { name: 'Developer experience', summary: 'Tooling and automation for the engineers next door.', points: ['Works on developer tooling and automation.', todo('A tool you built and who uses it')] },
  ] as { name: string; summary: string; points: Text[] }[],
}
