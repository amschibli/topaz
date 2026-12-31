import { hashOf } from '../links.ts'
import { readPlace, type Place } from '../pdf/place.ts'
import { settings } from '../settings/store.ts'

// The open note is part of the address, so Back works and every window can show another note.
export function pathFromHash(): string | null {
  try { return location.hash.startsWith('#/') ? decodeURIComponent(location.hash.slice(2).split('?')[0]!) || null : null } catch { return null }
}
/** "#/Book.pdf?page=3" goes to a page of a PDF. */
export function placeFromHash(): { path: string; place: Place } | null {
  const path = pathFromHash()
  const place = path && readPlace(location.hash.split('?')[1] ?? '')
  return place ? { path, place } : null
}

/** "#cards" lists the decks, "#review/biology" reviews one, "#review/" reviews all, "#exam" asks outside the schedule, and "#listen" reads them aloud. */
export function cardsFromHash(): { deck: string | null; exam?: boolean; listen?: boolean } | null {
  if (location.hash === '#cards') return { deck: null }
  if (location.hash === '#exam') return { deck: '', exam: true }
  if (location.hash === '#listen') return { deck: '', listen: true }
  if (!location.hash.startsWith('#review/')) return null
  try { return { deck: decodeURIComponent(location.hash.slice(8)) } } catch { return { deck: null } }
}

/** "#graph" shows all notes, "#graph/<path>" those around one. */
export function graphFromHash(): { around: string | null } | null {
  if (location.hash !== '#graph' && !location.hash.startsWith('#graph/')) return null
  try { return { around: decodeURIComponent(location.hash.slice(7)) || null } } catch { return { around: null } }
}
/** "#calendar" or "#calendar/2026-12-25", "#tasks", "#home", "#learn", "#old-exam" and "#cleanup". */
export const pageFromHash = (): 'calendar' | 'tasks' | 'home' | 'learn' | 'old-exam' | 'cleanup' | null => (location.hash === '#learn' ? 'learn' : location.hash === '#old-exam' ? 'old-exam' : /^#calendar(\/|$)/.test(location.hash) ? 'calendar' : location.hash === '#tasks' ? 'tasks' : location.hash === '#home' ? 'home' : location.hash === '#cleanup' ? 'cleanup' : null)
/** "#event/2026-12-28/Maths" is where a reminder leads: to the note of this event, or else to its day in the calendar. */
export function eventFromHash(): { day: string; title: string } | null {
  const m = /^#event\/(\d{4}-\d\d-\d\d)\/(.*)$/.exec(location.hash)
  if (!m) return null
  try { return { day: m[1]!, title: decodeURIComponent(m[2]!) } } catch { return { day: m[1]!, title: '' } }
}
/** Goes where the user wants to start, unless the address already says something else. */
export function goToStart(dbName: string) {
  if (new URLSearchParams(location.search).has('share')) return history.replaceState(null, '', location.search + '#home')
  if (location.hash) return
  const last = localStorage.getItem('topaz-last:' + dbName)
  const start = { home: '#home', last: last ? hashOf(last) : '#home', list: '', calendar: '#calendar', tasks: '#tasks', cards: '#cards', learn: '#learn' }[settings.get().startPage]
  if (start) history.replaceState(null, '', start)
}
