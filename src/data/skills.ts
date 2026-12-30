import { type Text, todo } from './profile.ts'

export const skills: { name: string; tools: string[]; use: Text }[] = [
  { name: 'Frontend engineering', tools: ['React', 'TypeScript', 'JavaScript', 'Zustand'], use: 'Scalable interfaces and React SDK surfaces, typed end to end, with state kept small and predictable.' },
  { name: 'Agentic AI', tools: ['Agent frameworks'], use: 'Agentic and copilot experiences, including human-in-the-loop steps where a person approves or redirects the work.' },
  { name: 'Retrieval systems', tools: ['RAG', 'Vector databases'], use: todo('How you have used retrieval in practice') },
  { name: 'System architecture', tools: ['SDK design'], use: 'TypeScript and React SDK architecture: public APIs, module boundaries and how products plug in.' },
  { name: 'Backend engineering', tools: ['Node.js'], use: todo('Services or APIs you have worked on') },
  { name: 'Testing', tools: ['Vitest', 'React Testing Library'], use: 'Unit and component tests for TypeScript and React code.' },
  { name: 'Developer tooling', tools: ['Automation'], use: 'Internal tooling and automation that removes repetitive work from the development loop.' },
]
