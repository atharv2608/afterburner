import { type Text, todo } from './profile.ts'

export type Project = {
  mission: string
  name: string
  overview: Text
  problem: Text
  approach: Text
  contribution: Text
  architecture: Text
  stack: string[]
  challenges: Text
  outcome: Text
  links: { label: string; href: string }[]
}

export const projects: Project[] = [
  {
    mission: 'Operation Blueprint',
    name: 'React SDK',
    overview: 'A TypeScript and React SDK that products are built on.',
    problem: todo('What teams struggled with before the SDK'),
    approach: todo('How the SDK is shaped, and why'),
    contribution: todo('The parts you designed or built'),
    architecture: todo('Packages, runtime boundaries and extension points'),
    stack: ['TypeScript', 'React'],
    challenges: todo('The hardest technical problem and how it was solved'),
    outcome: todo('Verified results only'),
    links: [],
  },
  {
    mission: 'Operation Copilot',
    name: 'Agentic AI and copilot experiences',
    overview: 'Copilot experiences where AI agents carry out work and people stay in the loop to review and steer it.',
    problem: todo('The user need behind the copilot'),
    approach: 'Agentic workflows with human-in-the-loop checkpoints.',
    contribution: todo('The parts you designed or built'),
    architecture: todo('Agent runtime, tools, state and approval flow'),
    stack: ['TypeScript', 'React'],
    challenges: todo('The hardest technical problem and how it was solved'),
    outcome: todo('Verified results only'),
    links: [],
  },
  {
    mission: 'Operation Automate',
    name: 'Developer tooling and automation',
    overview: 'Tooling, integrations and automation that support day-to-day engineering work.',
    problem: todo('The repetitive work being removed'),
    approach: todo('What was automated, and how'),
    contribution: todo('The parts you designed or built'),
    architecture: todo('How the pieces connect'),
    stack: ['TypeScript'],
    challenges: todo('The hardest technical problem and how it was solved'),
    outcome: todo('Verified results only'),
    links: [],
  },
]
