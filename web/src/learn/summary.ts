/** One page for an exam, written by the AI from notes and documents that the user chooses. Each point leads back to where it is from. */
import type { Question } from '../cards/parse.ts'
import type { FileDoc } from '../fileTexts.ts'
import { isInside } from '../files.ts'
import { folderOf, nameOf } from '../links.ts'
import { t } from '../i18n.ts'
import { piecesOf, pieceText } from '../meaning.ts'
import { metaOf } from '../meta.ts'
import { flow, documentName, pageName, pdfLink } from '../pdf/place.ts'
import { redact } from '../secrets.ts'
import type { Vault } from '../vault.ts'

export interface Source { path: string; /** What the AI reads. */ text: string; link: string }
export interface Part { heading: string; points: { text: string; sources: number[] }[] }
/** The server takes some more, but no exam is about so much. */
export const MOST = 400_000

export type Choice = { kind: 'deck' | 'folder' | 'tag'; name: string }
export const choiceKey = (c: Choice) => `${c.kind}:${c.name}`
/** The notes, and for a folder also the documents, that belong to a choice. */
export function chosenBy(c: Choice, notes: Iterable<{ path: string; text: string }>, docs: FileDoc[], questions: Question[], templates = ''): string[] {
  const inFolder = (p: string) => isInside(p, c.name) && !(templates && isInside(p.toLowerCase(), templates.toLowerCase()))
  const tag = c.name.toLowerCase()
  const paths = c.kind === 'deck' ? new Set(questions.filter(q => c.name === '' || q.decks.some(d => d === c.name || d.startsWith(c.name + '/'))).map(q => q.path))
    : c.kind === 'folder' ? [...[...notes].filter(n => n.text.trim() && inFolder(n.path)).map(n => n.path), ...docs.filter(d => isDocumentText(d) && inFolder(d.path)).map(d => d.path)]
    : [...notes].filter(n => metaOf(n).tags.some(x => x.toLowerCase() === tag || x.toLowerCase().startsWith(tag + '/'))).map(n => n.path)
  return [...paths].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}
/** Texts of pictures are in here too, but those belong to the notes that show them. */
export const isDocumentText = (d: FileDoc) => /\.(pdf|docx|pptx)$/i.test(d.path)

const plainHeading = (s: string) => s.replace(/[[\]|#^\n]+/g, ' ').replace(/\s+/g, ' ').trim()
/** Small pieces, so that a link leads to the right place. */
export function sourcesOf(paths: string[], vault: Pick<Vault, 'notes' | 'links' | 'findFile'>, docs: FileDoc[], to: string, hideSecrets: boolean): Source[] {
  return paths.flatMap((path): Source[] => {
    const note = vault.notes.get(path)
    if (note) return piecesOf(note.text).map(p => {
      const heading = plainHeading(p.under.split(' › ').at(-1) ?? '')
      // The title of a note leads to its beginning anyway.
      const at = heading && heading.toLowerCase() !== nameOf(path).toLowerCase() ? '#' + heading : ''
      const target = vault.links.linkText(path, to)
      return { path, text: pieceText(note, p, hideSecrets), link: `[[${target}${at}${at || target !== nameOf(path) ? '|' + nameOf(path) : ''}]]` }
    })
    const doc = docs.find(d => d.path === path)
    const file = path.split('/').at(-1)!
    return !doc ? [] : doc.starts.flatMap((from, i) => {
      const end = doc.starts[i + 1] ?? doc.text.length
      const text = flow(hideSecrets ? redact(doc.text, from, end) : doc.text.slice(from, end))
      return text ? [{ path, text: `${documentName(path)} › ${pageName(path, i + 1)}\n${text}`, link: pdfLink(vault.findFile(file, to) === path ? file : path, { page: i + 1, selection: null }) }] : []
    })
  })
}
export const without = (parts: Part[]) => parts.reduce((n, p) => n + p.points.filter(x => !x.sources.length).length, 0)
/** The page as Markdown. Points that nobody can check are left out, unless the user wants them. */
export function summaryText(title: string, parts: Part[], sources: Source[], o: { all: boolean; about: string }): string {
  const body = parts.flatMap(p => {
    const points = p.points.filter(x => o.all || x.sources.length).map(x => {
      const links = [...new Set(x.sources.map(n => sources[n - 1]!.link))]
      return `- ${x.text.replace(/\s*\n\s*/g, ' ')} (${links.length ? links.join(', ') : t`no source`})`
    })
    return points.length ? [`${p.heading ? `## ${p.heading}\n\n` : ''}${points.join('\n')}\n`] : []
  })
  return [`# ${title}\n`, `*${o.about}*\n`, ...body].join('\n')
}
/** Next to most of the notes it is made from, under a name that is free. */
export function summaryPath(title: string, paths: string[], taken: (path: string) => boolean): string {
  const count = new Map<string, number>()
  for (const p of paths) count.set(folderOf(p), (count.get(folderOf(p)) ?? 0) + 1)
  const folder = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  const name = [folder, title.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').replace(/^\.+/, '').trim()].filter(Boolean).join('/')
  let path = name + '.md'
  for (let n = 2; taken(path); n++) path = `${name} ${n}.md`
  return path
}
