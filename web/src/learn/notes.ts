/** Notes to read again after growing breaks, stored like the Spaced Repetition plugin does it: a tag, and three properties. */
import { calculate, addDays, type Rating } from '../cards/schedule.ts'
import { tagMatches } from '../cards/parse.ts'
import type { CardSettings } from '../cards/settings.ts'
import { metaOf } from '../meta.ts'
import { readProperties, setProperty } from '../properties.ts'

interface NoteText { path: string; text: string }
export interface NoteReview { path: string; /** Null if the note was never rated. */ due: string | null }

export const isReviewed = (note: NoteText, s: CardSettings) => metaOf(note as never).tags.some(t => tagMatches(s.tagsToReview, '#' + t))
const read = (text: string) => {
  const p = new Map((readProperties(text) ?? []).map(x => [x.key, x.value]))
  return { due: p.get('sr-due') ?? null, interval: Number(p.get('sr-interval')) || 1, ease: Number(p.get('sr-ease')) || null }
}
export function reviewOf(note: NoteText, s: CardSettings): NoteReview | null {
  if (!isReviewed(note, s)) return null
  const { due } = read(note.text)
  // A date in another form belongs to somebody else.
  if (due !== null && !/^\d{4}-\d\d-\d\d$/.test(String(due))) return null
  return { path: note.path, due: due === null ? null : String(due) }
}
export function dueNotes(notes: Iterable<NoteText>, s: CardSettings, today: string, templates = 'Templates'): NoteReview[] {
  const out: NoteReview[] = []
  for (const n of notes) {
    if (templates && n.path.toLowerCase().startsWith(templates.toLowerCase() + '/')) continue
    const r = reviewOf(n, s)
    if (r && (!r.due || r.due <= today)) out.push(r)
  }
  return out.sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || a.path.localeCompare(b.path))
}
/** The note with its next date, or null if its properties cannot be changed safely. */
export function rateNote(text: string, rating: Exclude<Rating, 'again'>, today: string, s: CardSettings): { text: string; due: string } | null {
  if (readProperties(text) === null) return null
  const old = read(text)
  const next = calculate(rating, old.interval, old.ease ?? s.baseEase, s, new Map())
  const interval = Math.max(1, Math.round(next.interval))
  const due = addDays(today, interval)
  // Older versions of the plugin need this order, and whole numbers.
  let out = setProperty(text, 'sr-due', due)
  out = setProperty(out, 'sr-interval', interval)
  return { text: setProperty(out, 'sr-ease', Math.round(next.ease)), due }
}
export function addTag(text: string, tag: string): string | null {
  const props = readProperties(text)
  const old = props?.find(p => p.key === 'tags')
  if (!props || old?.kind === 'complex') return null
  const list = Array.isArray(old?.value) ? old.value.map(String) : old?.value ? String(old.value).split(/[,\s]+/).filter(Boolean) : []
  return setProperty(text, 'tags', [...list, tag])
}
