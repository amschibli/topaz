import { PAPERS, type Paper } from './drawing.ts'

export const KEY = 'topaz-drawing'
/** The pens and paper used last on this device. */
export function keptChoices(): Record<string, unknown> {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return typeof v === 'object' && v ? v as Record<string, unknown> : {} } catch { return {} }
}
export const lastPaper = (): Paper => { const { paper } = keptChoices(); return PAPERS.includes(paper as Paper) ? paper as Paper : 'squares' }
