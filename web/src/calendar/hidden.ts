/** The calendars that the user does not want to see on this device. */
const HIDDEN = 'samidian-hidden-calendars'
export function hiddenCalendars(): string[] { try { const v: unknown = JSON.parse(localStorage.getItem(HIDDEN) ?? '[]'); return Array.isArray(v) ? v as string[] : [] } catch { return [] } }
export const hideCalendars = (ids: string[]) => localStorage.setItem(HIDDEN, JSON.stringify(ids))
