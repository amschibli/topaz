import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { EditorSelection, Text } from '@codemirror/state'
import type { Command, EditorView } from '@codemirror/view'
import { formatDate } from '../../shared/dates.ts'
import { inCode } from './code.ts'
import { link, quote, setLine } from './commands.ts'
import { t } from './i18n.ts'
import { frontmatterEnd } from './livePreview.ts'
import { fold } from './search.ts'
import { insertFootnote, insertTable, tableAt } from './tableEdit.ts'
import { linkHost } from './wikilinks.ts'

/** Something the menu inserts. `sign` is what it writes, so the menu also teaches the short way. */
export interface SlashItem {
  name: string
  sign: string
  /** Other words it is found by, also in English when the app speaks German. */
  words: string
  run: Command
  /** Only offered if the app around the editor can do it. */
  needs?: 'template' | 'file' | 'search' | 'table' | 'record' | 'drawing'
}

/** Puts lines on a line of their own, with empty lines around them. "|" marks where the cursor goes. */
function block(...lines: string[]): Command {
  return view => {
    const { doc, selection } = view.state
    const line = doc.lineAt(selection.main.head)
    const before = line.text.trim() ? ['', ''] : line.number > 1 && doc.line(line.number - 1).text.trim() ? [''] : []
    const after = line.number < doc.lines && doc.line(line.number + 1).text.trim() ? [''] : []
    const row = lines.findIndex(l => l.includes('|'))
    const column = row < 0 ? 0 : lines[row]!.indexOf('|')
    const clean = lines.map((l, i) => (i === row ? l.replace('|', '') : l))
    const from = line.text.trim() ? line.to : line.from
    const at = from + [...before, ...clean.slice(0, Math.max(0, row))].reduce((n, l) => n + l.length + 1, 0) + column
    view.dispatch({
      changes: { from, to: line.to, insert: Text.of([...before, ...clean, ...after]) },
      selection: { anchor: at }, scrollIntoView: true, userEvent: 'input',
    })
    return true
  }
}
/** Writes something within the line. */
const words = (text: () => string, select?: [from: number, to: number]): Command => view => {
  const insert = text()
  const { from, to } = view.state.selection.main
  view.dispatch({ changes: { from, to, insert }, selection: select ? EditorSelection.range(from + select[0], from + select[1]) : EditorSelection.cursor(from + insert.length), userEvent: 'input' })
  return true
}
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return formatDate(d, 'YYYY-MM-DD') }
export const host = (what: 'template' | 'file' | 'table' | 'record' | 'drawing'): Command => view => { view.state.facet(linkHost)?.insert?.(what); return true }
export const insertBlock = (view: EditorView, lines: string[]) => void block(...lines)(view)
const callout = (kind: string) => block(`> [!${kind}] |`, '> ')

export const SLASH: SlashItem[] = [
  { name: t`Task`, sign: '- [ ]', words: 'task todo checkbox', run: setLine('- [ ] ') },
  { name: t`List`, sign: '-', words: 'list bullet', run: setLine('- ') },
  { name: t`Numbered list`, sign: '1.', words: 'numbered steps ordered', run: setLine('1. ') },
  { name: t`Heading 1`, sign: '#', words: 'h1 heading title', run: setLine('# ') },
  { name: t`Heading 2`, sign: '##', words: 'h2 heading', run: setLine('## ') },
  { name: t`Heading 3`, sign: '###', words: 'h3 heading', run: setLine('### ') },
  { name: t`Table`, sign: '| |', words: 'table grid', run: insertTable },
  { name: t`Code block`, sign: '```', words: 'code script command', run: block('```|', '```') },
  { name: t`Link to note`, sign: '[[ ]]', words: 'link wikilink', run: link },
  { name: t`Template…`, sign: '', words: 'template', run: host('template'), needs: 'template' },
  { name: t`Image or file…`, sign: '', words: 'image file picture photo pdf attach upload', run: host('file'), needs: 'file' },
  { name: t`Today’s date`, sign: inDays(0), words: 'date today now', run: words(() => inDays(0)) },
  { name: t`Tomorrow’s date`, sign: inDays(1), words: 'date tomorrow', run: words(() => inDays(1)) },
  { name: t`Time`, sign: '', words: 'time now clock', run: words(() => formatDate(new Date(), 'HH:mm')) },
  { name: t`Due date`, sign: '📅', words: 'due date deadline', run: words(() => `📅 ${inDays(0)}`, [3, 13]) },
  { name: t`Callout: note`, sign: '> [!note]', words: 'callout note info box', run: callout('note') },
  { name: t`Callout: tip`, sign: '> [!tip]', words: 'callout tip hint box', run: callout('tip') },
  { name: t`Callout: warning`, sign: '> [!warning]', words: 'callout warning danger box', run: callout('warning') },
  { name: t`Quote`, sign: '>', words: 'quote citation', run: quote },
  { name: t`Flashcard`, sign: '::', words: 'flashcard card question anki', run: words(() => '::', [0, 0]) },
  { name: t`Formula`, sign: '$$', words: 'formula math latex equation', run: block('$$', '|', '$$') },
  { name: t`Diagram`, sign: 'mermaid', words: 'diagram mermaid chart flowchart', run: block('```mermaid', 'graph LR', '\tA[|] --> B[]', '```') },
  { name: t`List of notes that match a search`, sign: '```query', words: 'query search live list notes', run: block('```query', '|', '```'), needs: 'search' },
  { name: t`Drawing`, sign: '✎', words: 'draw drawing handwriting pen sketch ink paper write', run: host('drawing'), needs: 'drawing' },
  { name: t`Voice note`, sign: '🎙', words: 'record recording voice audio sound microphone lecture', run: host('record'), needs: 'record' },
  { name: t`Table from notes…`, sign: '```base', words: 'table base bases dataview properties notes', run: host('table'), needs: 'table' },
  { name: t`Footnote`, sign: '[^1]', words: 'footnote reference', run: insertFootnote },
  { name: t`Divider`, sign: '---', words: 'divider line rule', run: block('---', '|') },
]

/** Entries with a word that starts with what was typed. Paths like /etc or /tmp must not find anything by chance. */
export function slashItems(typed: string, items = SLASH): SlashItem[] {
  const q = fold(typed)
  if (!q) return items
  const rank = (i: SlashItem) => { const name = fold(i.name); return name.startsWith(q) ? 0 : `${name} ${i.words}`.split(/[^\p{L}\p{N}]+/u).some(w => w.startsWith(q)) ? 1 : 2 }
  return items.map(i => [rank(i), i] as const).filter(([r]) => r < 2).sort((a, b) => a[0] - b[0]).map(([, i]) => i)
}

const choose = (item: SlashItem) => (view: EditorView, _c: Completion, _from: number, to: number) => {
  const { doc } = view.state
  const line = doc.lineAt(to)
  const from = line.from + line.text.slice(0, to - line.from).lastIndexOf('/')
  view.dispatch({ changes: { from, to }, selection: { anchor: from }, userEvent: 'input.complete' })
  item.run(view)
}

/** The menu that opens with "/" at the start of a word. */
export function completeSlash(ctx: CompletionContext): CompletionResult | null {
  const typed = ctx.matchBefore(/(?:^|\s)\/[\p{L}\p{N}]*$/u)
  if (!typed) return null
  const from = typed.from + typed.text.indexOf('/')
  const { state } = ctx
  if (from < frontmatterEnd(state) || inCode(state, from, -1) || inCode(state, from) || tableAt(state)) return null
  const app = state.facet(linkHost)
  const items = slashItems(state.sliceDoc(from + 1, ctx.pos)).filter(i => !i.needs || (i.needs === 'search' ? app : app?.insert))
  if (!items.length) return null
  return { from: from + 1, filter: false, options: items.map(i => ({ label: i.name, detail: i.sign, apply: choose(i) })) }
}

/** Opens the menu without having to find the "/" on the keyboard of a phone. */
export const openSlash: Command = view => {
  const { head } = view.state.selection.main
  const line = view.state.doc.lineAt(head)
  const insert = /(^|\s)$/.test(line.text.slice(0, head - line.from)) ? '/' : ' /'
  view.dispatch({ changes: { from: head, insert }, selection: { anchor: head + insert.length }, userEvent: 'input.type' })
  startCompletion(view)
  return true
}
