/** What a mail becomes in the notes. Its text comes from other people, so it cannot load pictures or hide anything. */
import { asWords } from '../tasks/plain.ts'

export interface Mail {
  account: number; uid: number; as: 'note' | 'task'; subject: string; from: string; address: string; date: string | null
  text: string | null; html: string | null; files: { name: string; type: string; size: number }[]; cut: boolean
}

const FORWARDED = /^(?:(?:re|aw|antw|fwd?|wg|tr|sv)(?:\[\d+\])?\s*:\s*)+/i
const WANTED = /^(?:(task|todo|to-do|aufgabe)|(note|notiz))\s*:\s*/i
/** The subject without "Fwd:". With "Task:" or "Note:" in front, the sender says what it becomes. */
export function subjectOf(m: Pick<Mail, 'subject' | 'as'>): { title: string; as: 'note' | 'task' } {
  let title = m.subject.replace(FORWARDED, '')
  const w = WANTED.exec(title)
  if (w) title = title.slice(w[0].length).replace(FORWARDED, '')
  return { title: title.trim(), as: w?.[1] ? 'task' : w?.[2] ? 'note' : m.as }
}

const two = (n: number) => String(n).padStart(2, '0')
const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
/** A name that no other note has. Capital and small letters make no difference, as on Windows and phones. */
export function pathOf(folder: string, title: string, at: Date, notes: Iterable<string>): string {
  const taken = new Set([...notes].map(p => p.toLowerCase()))
  const name = `${dayOf(at)} ${title.replace(/[\\/:*?"<>|#^[\]\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')}`.trim()
  const base = [folder.trim().replace(/^\/+|\/+$/g, ''), name].filter(Boolean).join('/')
  let path = base + '.md'
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${base} ${n}.md`
  return path
}

const quoted = (s: string) => JSON.stringify(s.replace(/[\x00-\x1f]/g, ' '))
/** Pictures from the web would tell the sender that the note was opened. */
const harmless = (s: string) => s.replace(/!(?=\[)/g, '!\\').replace(/<(?=[!/a-z])/gi, '\\<').replace(/\\<((?:https?:\/\/|mailto:)[^\s<>]+>)/gi, '<$1')
export function noteOf(m: Mail, markdown: string, at: Date, cutText: string): string {
  const from = [m.from !== m.address && m.from, m.address && `<${m.address}>`].filter(Boolean).join(' ')
  const head = ['---', ...(from ? [`from: ${quoted(from)}`] : []), `date: ${dayOf(at)}T${two(at.getHours())}:${two(at.getMinutes())}`, 'tags: [mail]', '---']
  return [...head, '', harmless(markdown).trim(), ...(m.cut ? ['', `> ${cutText}`] : [])].join('\n').trimEnd() + '\n'
}
export const taskOf = (title: string, link: string) => `- [ ] ${asWords(title)} [[${link}]]`
