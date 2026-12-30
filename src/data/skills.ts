import type { PartGroup } from '../scene/stage.ts'
import { type Text, todo } from './profile.ts'

/** `part` is the piece of the jet that stands for the skill in the hangar exhibit, and `role` says why. */
export const skills: { name: string; tools: string[]; use: Text; part: PartGroup; role: string }[] = [
  { name: 'Frontend engineering', part: 'canopy', role: 'The canopy: everything the pilot sees and touches', tools: ['React', 'TypeScript', 'JavaScript', 'Zustand'], use: 'Scalable interfaces and React SDK surfaces, typed end to end, with state kept small and predictable.' },
  { name: 'Agentic AI', part: 'controls', role: 'The control surfaces: they act on their own, and the pilot can always override', tools: ['Agent frameworks'], use: 'Agentic and copilot experiences, including human-in-the-loop steps where a person approves or redirects the work.' },
  { name: 'Retrieval systems', part: 'hud', role: 'The head-up display: the right information, in view when it is needed', tools: ['RAG', 'Vector databases'], use: todo('How you have used retrieval in practice') },
  { name: 'System architecture', part: 'body', role: 'The airframe: every other part bolts on to it', tools: ['SDK design'], use: 'TypeScript and React SDK architecture: public APIs, module boundaries and how products plug in.' },
  { name: 'Backend engineering', part: 'engines', role: 'The engines: out of sight, doing the heavy work', tools: ['Node.js'], use: todo('Services or APIs you have worked on') },
  { name: 'Testing', part: 'gear', role: 'The landing gear: what catches you every time', tools: ['Vitest', 'React Testing Library'], use: 'Unit and component tests for TypeScript and React code.' },
  { name: 'Developer tooling', part: 'tail', role: 'The rudders: they keep the work pointing straight', tools: ['Automation'], use: 'Internal tooling and automation that removes repetitive work from the development loop.' },
]
