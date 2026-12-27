import type { SyntaxNode } from '@lezer/common'
import { classHighlighter, highlightTree } from '@lezer/highlight'
import { ensureSyntaxTree, LanguageDescription, syntaxTree } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import type { EditorState } from '@codemirror/state'
export * from './clipboard.ts'

/** Names people write after ``` that the language list does not know. */
const ALIASES: Record<string, string> = {
  console: 'shell', 'shell-session': 'shell', shellsession: 'shell', terminal: 'shell', env: 'properties', dotenv: 'properties', conf: 'properties',
  systemd: 'properties', service: 'properties', docker: 'dockerfile', containerfile: 'dockerfile', patch: 'diff', jsonc: 'json', pwsh: 'powershell', postgres: 'postgresql',
}
/** The language for the word after ```, or null. Its parser is only loaded when it is used. */
export function languageOf(info: string): LanguageDescription | null {
  const word = /^[^\s{,:]*/.exec(info.trim())![0].toLowerCase()
  if (!word) return null
  const name = Object.hasOwn(ALIASES, word) ? ALIASES[word]! : word
  return LanguageDescription.matchLanguageName(languages, name, false) ?? languages.find(l => l.extensions.includes(name)) ?? null
}

const TOO_LONG = 100_000
/** Colors the text of `el`. The classes are the same as in the editor. */
export async function colorCode(el: HTMLElement, info: string): Promise<void> {
  const code = el.textContent ?? ''
  const found = languageOf(info)
  // Gaps of a flashcard would get lost.
  if (!found || code.length > TOO_LONG || el.childElementCount) return
  const { language } = found.support ?? await found.load()
  const out = document.createDocumentFragment()
  let at = 0
  highlightTree(language.parser.parse(code), classHighlighter, (from, to, classes) => {
    if (from > at) out.append(code.slice(at, from))
    const span = document.createElement('span')
    span.className = classes
    span.textContent = code.slice(from, to)
    out.append(span)
    at = to
  })
  out.append(code.slice(at))
  el.replaceChildren(out)
}

/** Whether there is code at this place, also inside of a language with its own tree. */
export function inCode(state: EditorState, pos: number, side: -1 | 0 | 1 = 1): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) if (/^(FencedCode|CodeBlock|InlineCode|Code\w+)$/.test(n.name)) return true
  return false
}

/** The code of the block that starts on the line of `pos`, without fences and quote marks. */
export function codeAt(state: EditorState, pos: number): string {
  const first = state.doc.lineAt(pos)
  let code = ''
  // A slow device may not have read the note to the end of the block yet.
  const tree = ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state)
  tree.iterate({ from: first.from, to: first.to, enter(n) {
    if (n.name !== 'FencedCode') return
    if (n.from < first.from || n.from > first.to) return false
    const before = first.text.slice(0, n.from - first.from)
    const quotes = before.split('>').length - 1
    const prefix = new RegExp(`^(?:[ \\t]*> ?){0,${quotes}}[ \\t]{0,${quotes ? /[ \t]*$/.exec(before.replace(/> ?(?=[^>]*$)/, ">"))![0].length : before.length}}`)
    const last = state.doc.lineAt(n.to).number - (n.node.getChildren('CodeMark').length > 1 ? 1 : 0)
    const lines: string[] = []
    for (let i = first.number + 1; i <= last; i++) lines.push(state.doc.line(i).text.replace(prefix, ''))
    code = lines.join('\n')
    return false
  } })
  return code
}
