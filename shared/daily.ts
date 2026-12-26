/** Daily notes and quick notes. The app and the server (for access tokens) must agree on them, so both use this. */
import { formatDate } from './dates.ts'

export interface DailySettings { folder: string; format: string; template: string }
export interface TemplateFormats { folder?: string; dateFormat: string; timeFormat: string }

const nameOf = (path: string) => path.split('/').at(-1)!.replace(/\.md$/i, '')

/** Fills in {{title}}, {{date}}, {{time}} and forms like {{date:YYYY}}. */
export const fillTemplate = (template: string, path: string, s: TemplateFormats, now = new Date()) =>
  template.replace(/\{\{\s*(title|date|time)\s*(?::([^}]*))?\}\}/gi, (_, what: string, format?: string) =>
    what.toLowerCase() === 'title' ? nameOf(path) : formatDate(now, format?.trim() || (what.toLowerCase() === 'date' ? s.dateFormat : s.timeFormat)))

export const dailyPath = (s: DailySettings, day = new Date()) =>
  [s.folder, formatDate(day, s.format).replace(/^\/+|\/+$/g, '') + '.md'].filter(Boolean).join('/')

/** Adds a quick note at the end, as an item of a list. More lines belong to the same item. */
export function appendCapture(text: string, entry: string, time: Date | null): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = entry.trim().split(/\r?\n/)
  const item = [`- ${time ? formatDate(time, 'HH:mm') + ' ' : ''}${lines[0]}`, ...lines.slice(1).map(l => (l ? '\t' + l : ''))].join(eol)
  const start = !text || /\n$/.test(text) ? text : text + eol
  return start + item + eol
}
