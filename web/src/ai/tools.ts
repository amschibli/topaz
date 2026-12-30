import { forAi } from './hide.ts'
import { HIDDEN } from '../secrets.ts'
import { lineSeparatorOf } from '../lines.ts'
import { folderOf, nameOf, pathProblem } from '../links.ts'
import { metaOf } from '../meta.ts'
import { flat } from '../search.ts'
import type { FileDoc } from '../fileTexts.ts'
import type { Near } from '../meaning.ts'
import type { Vault } from '../vault.ts'
import type { CardProposal } from './cards.ts'

type Notes = Pick<Vault, 'notes' | 'links' | 'connections'>
const PART = 30_000

/** A change the AI wants to make. The user decides about it. */
export type Proposal =
  | { kind: 'edit'; path: string; summary: string; edits: Edit[] }
  | { kind: 'create'; path: string; content: string }
  | CardProposal
interface Edit { old_text: string; new_text: string }
/** Meant for the AI, which can then correct itself. */
export class ToolError extends Error {}

const string = (input: Record<string, unknown>, key: string) => (typeof input[key] === 'string' ? input[key] : '')

export function findNote(vault: Notes, path: string): string {
  const clean = path.trim().replace(/^\/+/, '')
  const found = vault.notes.has(clean) ? clean : clean && vault.links.resolve(clean, '')
  if (!found) throw new ToolError(`There is no note “${path}”. Use search_notes to find its path.`)
  return found
}

/** Ranks notes by how many of the words they contain, where rare words count more. */
export function rank(notes: Iterable<{ path: string; text: string }>, query: string, limit = 10): { path: string; lines: string[] }[] {
  const terms = [...new Set((flat(query).match(/[\p{L}\p{N}]+/gu) ?? []).filter(t => t.length > 1).map(t => (t.length > 4 ? t.replace(/s$/, '') : t)))]
  const docs = [...notes].map(n => {
    const text = flat(forAi(n.text))
    const path = flat(n.path)
    return { n, text, path, counts: terms.map(t => Math.min(20, text.split(t).length - 1)) }
  })
  const average = docs.reduce((sum, d) => sum + d.text.length, 0) / (docs.length || 1) || 1
  const weight = terms.map((t, i) => Math.log(1 + docs.length / (1 + docs.filter(d => d.counts[i] || d.path.includes(t)).length)))
  return docs.map(d => ({
    d, score: terms.reduce((sum, t, i) => {
      const tf = d.counts[i]!
      return sum + weight[i]! * ((tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * d.text.length) / average)) + (d.path.includes(t) ? 2 : 0))
    }, 0),
  })).filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.d.path.localeCompare(b.d.path)).slice(0, limit).map(({ d }) => {
    const lines = forAi(d.n.text).split(/\r?\n/).filter(l => l.trim() && !l.startsWith('<!--SR:'))
      .map((l, i) => ({ l, i, hits: terms.filter(t => flat(l).includes(t)).length })).filter(x => x.hits)
      .sort((a, b) => b.hits - a.hits || a.i - b.i).slice(0, 3).sort((a, b) => a.i - b.i)
    return { path: d.n.path, lines: lines.map(x => (x.l.length > 240 ? x.l.slice(0, 240) + '…' : x.l)) }
  })
}

/** Whether a path is in the folder the AI asked for. People often say only the last part of its path, so that is enough if there is none with this path. */
function folderFor(vault: Notes, input: Record<string, unknown>): (path: string) => boolean {
  const folder = string(input, 'folder').replace(/^\/+|\/+$/g, '').toLowerCase()
  if (!folder) return () => true
  const exact = (path: string) => path.toLowerCase().startsWith(folder + '/')
  return [...vault.notes.keys()].some(exact) ? exact : path => exact(path) || path.toLowerCase().includes('/' + folder + '/')
}
/** The notes with the tag and in the folder the AI asked for. */
export function notesFor(vault: Notes, input: Record<string, unknown>) {
  const tag = string(input, 'tag').replace(/^#/, '').toLowerCase()
  const inFolder = folderFor(vault, input)
  return [...vault.notes.values()].filter(n =>
    inFolder(n.path) && (!tag || metaOf(n).tags.some(t => t.toLowerCase() === tag || t.toLowerCase().startsWith(tag + '/'))))
}
/** `near` are notes that say something similar in other words, if that search is on. `files` are the texts of pictures and PDF files. */
export function searchNotes(vault: Notes, input: Record<string, unknown>, near: Near[] = [], files: FileDoc[] = []): { text: string; found: number } {
  const query = string(input, 'query').trim()
  if (!query && !string(input, 'tag') && !string(input, 'folder')) throw new ToolError('Give some words, a tag or a folder.')
  const notes = notesFor(vault, input)
  if (!query) {
    const paths = notes.map(n => n.path).sort()
    return { found: paths.length, text: paths.length ? paths.slice(0, 200).join('\n') + (paths.length > 200 ? `\n(and ${paths.length - 200} more)` : '') : 'No notes found.' }
  }
  const inFolder = folderFor(vault, input)
  // Files have no tags.
  const hits = rank([...notes, ...string(input, 'tag') ? [] : files.filter(f => inFolder(f.path))], query)
  // The piece is cut out before secrets are hidden, so that they are recognised by what is around them.
  const more = near.flatMap(n => { const text = !hits.some(h => h.path === n.path) && vault.notes.get(n.path)?.text; return text === false || text === undefined ? [] : [{ path: n.path, lines: [forAi(text, n.from, Math.min(text.length, n.from + 300)).replace(/<!--SR:.*?-->/g, '').replace(/\s+/g, ' ').trim()].filter(Boolean) }] })
  const show = (list: { path: string; lines: string[] }[]) => list.map(h => [h.path, ...h.lines.map(l => '  ' + l)].join('\n')).join('\n\n')
  return { found: hits.length + more.length, text: [show(hits), more.length && 'Similar in meaning, without these words:\n\n' + show(more)].filter(Boolean).join('\n\n') || 'No notes found. Try other words.' }
}

/** The folders and tags that there are, so that something new gets a place that fits. */
export function listPlaces(vault: Notes, input: Record<string, unknown> = {}): string {
  const folders = new Map<string, number>(), tags = new Map<string, number>()
  const add = (to: Map<string, number>, key: string) => to.set(key, (to.get(key) ?? 0) + 1)
  for (const n of notesFor(vault, { folder: input.folder })) {
    add(folders, folderOf(n.path) || '(no folder)')
    for (const tag of new Set(metaOf(n).tags)) add(tags, '#' + tag.replace(/^#/, ''))
  }
  const show = (all: Map<string, number>) => {
    // If there are too many, those with the most notes are the ones to know.
    const list = [...all].sort((a, b) => b[1] - a[1]).slice(0, 150).sort((a, b) => a[0].localeCompare(b[0])).map(([name, n]) => `${name}: ${n}`)
    return (list.join('\n') || '(none)') + (all.size > 150 ? `\n(and ${all.size - 150} more)` : '')
  }
  return `Folders, with the number of notes directly in them:\n${show(folders)}\n\nTags, with the number of notes:\n${show(tags)}`
}

export function readNote(vault: Notes, input: Record<string, unknown>, files: FileDoc[] = []): { path: string; text: string } {
  const wanted = string(input, 'path').trim().replace(/^\/+/, '').toLowerCase()
  const file = wanted && (files.find(f => f.path.toLowerCase() === wanted) ?? files.find(f => f.path.toLowerCase().endsWith('/' + wanted)))
  const path = file ? file.path : findNote(vault, string(input, 'path'))
  const note = file ? file.starts.map((from, i) => (file.starts.length > 1 ? `[Page ${i + 1}]\n` : '') + forAi(file.text, from, file.starts[i + 1] ?? file.text.length).trimEnd()).join('\n\n') : forAi(plain(vault.notes.get(path)!.text))
  const from = Math.max(0, Math.floor(Number(input.offset) || 0))
  if (from && from >= note.length) throw new ToolError(`The note has only ${note.length} characters.`)
  const to = Math.min(note.length, from + PART)
  const back = [...new Set((vault.connections.back.get(path) ?? []).map(l => l.path))]
  const kind = file ? 'file' : 'note'
  return {
    path, text: `<${kind} path="${path}">\n${note.slice(from, to)}\n</${kind}>`
      + (to < note.length ? `\nThis is only a part. Continue with offset ${to} of ${note.length}.` : '')
      + (note.includes(HIDDEN) ? `\nPasswords and keys were replaced by “${HIDDEN}” and cannot be read or edited. Never write “${HIDDEN}” into a note.` : '')
      + (back.length && !from ? `\nLinked from: ${back.slice(0, 30).join(', ')}` : ''),
  }
}

/** The AI sees and writes simple line ends. They are turned back when a change is applied. */
const plain = (text: string) => (lineSeparatorOf(text) === '\r\n' ? text.replaceAll('\r\n', '\n') : text)

export function applyEdits(text: string, edits: Edit[]): string {
  const crlf = lineSeparatorOf(text) === '\r\n'
  let next = plain(text)
  for (const e of edits) {
    const at = next.indexOf(e.old_text)
    const quoted = e.old_text.length > 80 ? e.old_text.slice(0, 80) + '…' : e.old_text
    if (at < 0) throw new ToolError(`This text is not in the note: “${quoted}”. Read the note again and copy it exactly.`)
    if (e.old_text ? next.indexOf(e.old_text, at + 1) >= 0 : next !== '') throw new ToolError(`This text occurs more than once: “${quoted}”. Include more of the text around it.`)
    next = next.slice(0, at) + e.new_text + next.slice(at + e.old_text.length)
  }
  return crlf ? next.replaceAll('\n', '\r\n') : next
}

/** Checks a proposal of the AI before the user sees it. */
export function readProposal(vault: Notes, name: string, input: Record<string, unknown>): Exclude<Proposal, CardProposal> {
  if (name === 'propose_note') {
    let path = string(input, 'path').trim().replace(/^\/+/, '')
    if (!/\.md$/i.test(path)) path += '.md'
    const content = string(input, 'content')
    const problem = path === '.md' ? 'The path is missing' : pathProblem(path)
    if (problem) throw new ToolError(problem)
    if (!content.trim()) throw new ToolError('The content is missing.')
    if (content.includes(HIDDEN)) throw new ToolError(`The content must not contain “${HIDDEN}”.`)
    if ([...vault.notes.keys()].some(p => p.toLowerCase() === path.toLowerCase())) throw new ToolError(`A note “${path}” exists already. Use propose_edit, or another name.`)
    return { kind: 'create', path, content }
  }
  const path = findNote(vault, string(input, 'path'))
  const edits = input.edits
  if (!Array.isArray(edits) || !edits.length || !edits.every(e => typeof e?.old_text === 'string' && typeof e.new_text === 'string')) throw new ToolError('The edits are missing or incomplete.')
  const text = vault.notes.get(path)!.text
  // An empty note has no text that could be replaced.
  if (edits.some(e => e.old_text === '') && (text !== '' || edits.length > 1)) throw new ToolError('old_text must not be empty.')
  if (!text.includes(HIDDEN) && edits.some(e => (e.old_text + e.new_text).includes(HIDDEN))) throw new ToolError(`“${HIDDEN}” is not in the note, it stands for something you cannot see. Edit only the text around it.`)
  // Check against the redacted view first so edits cannot probe hidden secrets character by character.
  const shown = forAi(text)
  if (applyEdits(shown, edits) === shown) throw new ToolError('This would change nothing.')
  if (applyEdits(text, edits) === text) throw new ToolError('This would change nothing.')
  return { kind: 'edit', path, summary: string(input, 'summary'), edits }
}

/** Number of flashcard schedules a change would remove. */
export function lostSchedules(before: string, after: string): number {
  const list = (s: string): string[] => s.match(/<!--SR:.*?-->/g) ?? []
  const left = list(after)
  return list(before).filter(c => { const i = left.indexOf(c); if (i >= 0) left.splice(i, 1); return i < 0 }).length
}

export const describe = (path: string) => (folderOf(path) ? `${nameOf(path)} (${folderOf(path)})` : nameOf(path))
