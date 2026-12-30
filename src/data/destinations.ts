export type SectionId = 'experience' | 'skills' | 'projects' | 'achievements' | 'about' | 'contact'
export type SiteId = SectionId | 'base'

export type Site = {
  id: SiteId
  name: string
  section: string
  /** Where the jet comes to a stop, in metres. North is -z. */
  x: number
  z: number
  elev: number
  /** Landing heading in degrees, clockwise from north. */
  hdg: number
  /** Runway extent behind / ahead of the stop point, and its width. */
  back: number
  ahead: number
  width: number
  radio: string
}

const strip = { back: 640, ahead: 760, width: 32 }

export const BASE: Site = {
  id: 'base', name: 'Home Base', section: 'Runway', x: 0, z: 0, elev: 0, hdg: 0,
  back: 1300, ahead: 1700, width: 46, radio: 'Welcome home. Hold position on the runway.',
}

export const SITES: Site[] = [
  { id: 'experience', name: 'Engineering Hangar', section: 'Experience', x: 1450, z: -2350, elev: 12, hdg: 115, ...strip, radio: 'Engineering hangar is now in sight.' },
  { id: 'skills', name: 'Research & Development', section: 'Skills', x: 2850, z: 100, elev: 34, hdg: 185, ...strip, radio: 'R&D facility has you on approach.' },
  { id: 'projects', name: 'Mission Archives', section: 'Projects', x: 1500, z: 2400, elev: 66, hdg: 245, ...strip, radio: 'Mission archive coordinates acquired.' },
  { id: 'achievements', name: 'Command Tower', section: 'Achievements', x: -1500, z: 2350, elev: 48, hdg: 295, ...strip, radio: 'Tower has visual. Continue approach.' },
  { id: 'about', name: 'Debriefing Room', section: 'About', x: -2850, z: -50, elev: 8, hdg: 5, ...strip, radio: 'Debriefing room is ready for you, pilot.' },
  { id: 'contact', name: 'Communications Centre', section: 'Contact', x: -1450, z: -2450, elev: 130, hdg: 65, ...strip, radio: 'Pilot, we have an incoming transmission.' },
]

export const ALL_SITES = [BASE, ...SITES]
export const siteById = (id: SiteId) => ALL_SITES.find((s) => s.id === id)!
