import { t } from './i18n.ts'
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { autocompletion } from '@codemirror/autocomplete'
import { search, searchKeymap } from '@codemirror/search'
import { ChangeSet, Compartment, EditorSelection, EditorState, Text, Transaction, type ChangeSpec } from '@codemirror/state'
import { drawSelection, EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { classHighlighter, tags as tag } from '@lezer/highlight'
import { compactProperties, richBlocks } from './blocks.ts'
import { languageOf } from './code.ts'
import { inkOnPage } from './ink/editor.ts'
import { codeTools } from './codeTools.ts'
import { bold, italic } from './commands.ts'
import { folding } from './fold.ts'
import { lineSeparatorOf } from './lines.ts'
import { selectionBar } from './selectionBar.ts'
import { livePreview, untouched } from './livePreview.ts'
import { tableTools } from './tableEdit.ts'
import { grammar } from './grammar/underline.ts'
import { DEFAULTS, type Settings } from './settings/schema.ts'
import { noteCards } from './simple/cards.ts'
import { schedules } from './simple/schedules.ts'
import { completeSlash } from './slash.ts'
import { completeLink, linkHost, linkLook, linkTools, type LinkHost } from './wikilinks.ts'

const highlight = HighlightStyle.define([
  { tag: tag.strong, fontWeight: '700' },
  { tag: tag.emphasis, fontStyle: 'italic' },
  { tag: tag.strikethrough, textDecoration: 'line-through' },
  { tag: tag.monospace, fontFamily: 'var(--mono)', fontSize: '0.9em' },
  { tag: [tag.url, tag.processingInstruction, tag.comment, tag.contentSeparator], color: 'var(--muted)' },
])

const options = new Compartment()
const checksGrammar = (s: Settings) => s.grammar && s.grammarUrl.trim() !== ''
const optionsFor = (s: Settings) => [
  // Two underlines below the same word would only confuse.
  EditorView.contentAttributes.of({ spellcheck: String(s.spellcheck && !checksGrammar(s)) }),
  checksGrammar(s) ? grammar : [],
  s.markup === 'live' ? [livePreview, richBlocks, linkLook, inkOnPage, compactProperties.of(s.propertiesInText === 'compact')] : [],
  s.lineNumbers ? lineNumbers() : [],
  s.simple ? [noteCards, schedules] : [],
  s.selectionBar ? selectionBar : [],
]
export const applyOptions = (view: EditorView, s: Settings) => view.dispatch({ effects: options.reconfigure(optionsFor(s)) })

/**
 * Text that comes in, such as from the clipboard, gets the line ends of the note. Otherwise the editor would take several lines for one,
 * and the file would have both kinds.
 */
const sameLineEnds = EditorState.transactionFilter.of(tr => {
  if (!tr.docChanged || tr.annotation(Transaction.remote) || tr.isUserEvent('undo') || tr.isUserEvent('redo')) return tr
  let odd = false
  tr.changes.iterChanges((_a, _b, _c, _d, text) => { for (const line of text.iterLines()) if (/[\r\n]/.test(line)) odd = true })
  // A file that has both kinds already stays as it is.
  if (!odd || (tr.startState.lineBreak === '\n' && /\r/.test(tr.startState.doc.toString()))) return tr
  const changes: ChangeSpec[] = []
  /** Where a line end of two characters became one. */
  const shorter: number[] = []
  tr.changes.iterChanges((from, to, start, _end, text) => {
    const whole = text.toString()
    for (const m of whole.matchAll(/\r\n/g)) shorter.push(start + m.index)
    changes.push({ from, to, insert: Text.of(whole.split(/\r\n?|\n/)) })
  })
  const place = (at: number) => at - shorter.filter(s => s < at).length
  const user = tr.annotation(Transaction.userEvent)
  return {
    changes: ChangeSet.of(changes, tr.startState.doc.length), effects: tr.effects, scrollIntoView: tr.scrollIntoView,
    selection: EditorSelection.create(tr.newSelection.ranges.map(r => EditorSelection.range(place(r.anchor), place(r.head))), tr.newSelection.mainIndex),
    ...(user && { userEvent: user }), ...(tr.annotation(isolateHistory) && { annotations: isolateHistory.of('full') }),
  }
})

export function createState(text: string, onChange: () => void, onSave: () => void, links?: LinkHost, s = DEFAULTS): EditorState {
  return EditorState.create({
    doc: text,
    extensions: [
      EditorState.lineSeparator.of(lineSeparatorOf(text)),
      sameLineEnds,
      history(),
      untouched,
      drawSelection(),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': t`Note text`, autocapitalize: 'sentences' }),
      indentUnit.of('\t'),
      placeholder(t`Start writing…`),
      markdown({ base: markdownLanguage, codeLanguages: languageOf }),
      syntaxHighlighting(highlight),
      syntaxHighlighting(classHighlighter),
      codeTools,
      folding(links?.folded?.bind(links)),
      links ? linkHost.of(links) : [],
      options.of(optionsFor(s)),
      linkTools,
      autocompletion({ override: [completeLink, completeSlash], icons: false }),
      tableTools,
      search({ top: true }),
      EditorState.phrases.of({
        next: t`Next`, previous: t`Previous`, all: t`Select all`, 'match case': t`Match case`, regexp: t`Regular expression`, 'by word': t`Whole words`, replace: t`Replace`, 'replace all': t`Replace all`, close: t`Close`,
        Find: t`Find`, Replace: t`Replace`, 'current match': t`current match`, 'on line': t`on line`, Completions: t`Completions`, 'Selection deleted': t`Selection deleted`, 'replaced match on line $': t`replaced match on line $`, 'replaced $ matches': t`replaced $ matches`,
      }),
      keymap.of([
        { key: 'Mod-s', run: () => { onSave(); return true }, preventDefault: true },
        { key: 'Mod-b', run: bold },
        { key: 'Mod-i', run: italic },
        ...searchKeymap, ...markdownKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab,
      ]),
      EditorView.updateListener.of(u => {
        if (u.docChanged && !u.transactions.some(tr => tr.annotation(Transaction.remote))) onChange()
      }),
    ],
  })
}

export const getText = (state: EditorState) => state.sliceDoc()

/** Positions in the text and in the editor differ for CRLF files, where the editor counts a line end as one character. */
export const toEditorPos = (state: EditorState, text: string, pos: number) => (state.lineBreak === '\n' ? pos : pos - (text.slice(0, pos).split('\r\n').length - 1))
export const toTextPos = (state: EditorState, pos: number) => state.sliceDoc(0, pos).length

/** Position of a heading, for links like [[Note#Heading]]. */
export function findHeading(state: EditorState, heading: string): number | null {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const wanted = plain(heading.split('#').at(-1)!)
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n)
    const m = /^#{1,6}\s+(.*)$/.exec(line.text)
    if (m && plain(m[1]!) === wanted) return line.from
  }
  return null
}

/** Replaces only the part that differs, so cursor and scroll position survive. `own` changes can be undone and are saved. */
export function replaceText(view: EditorView, text: string, own = false) {
  const old = view.state.doc
  const next = view.state.toText(text)
  const a = old.toString()
  const b = next.toString()
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  view.dispatch({
    changes: { from: start, to: a.length - end, insert: next.slice(start, b.length - end) },
    annotations: own ? isolateHistory.of('full') : [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  })
}
