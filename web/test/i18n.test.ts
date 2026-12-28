import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseAst } from 'rolldown/parseAst'
import { expect, test } from 'vitest'
import { de, deServer } from '../src/de.ts'
import { t, translate, translateMessage } from '../src/i18n.ts'

type Node = { type: string; start: number; [key: string]: unknown }
const root = join(import.meta.dirname, '../..')
const files = globSync('web/src/**/*.{ts,tsx}', { cwd: root }).map(f => ({ f, src: readFileSync(join(root, f), 'utf8') }))
/** Calls back for each node of a file. If it returns true, what is inside is skipped. */
function visit(file: { f: string; src: string }, fn: (n: Node, parent: Node | null) => boolean | void) {
  const walk = (n: unknown, parent: Node | null) => {
    if (Array.isArray(n)) { for (const x of n) walk(x, parent); return }
    if (!n || typeof n !== 'object') return
    const node = n as Node
    if (node.type && fn(node, parent)) return
    for (const [k, v] of Object.entries(node)) if (k !== 'type') walk(v, node.type ? node : parent)
  }
  walk(parseAst(file.src, { lang: file.f.endsWith('x') ? 'tsx' : 'ts' }).body, null)
}
const places = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join()

test('fills in values, in the order of each language', () => {
  expect(t`Deleted “${'Plan'}”.`).toBe('Deleted “Plan”.')
  const parts = ['Renamed #', ' to #', ' in ', '.']
  expect(translate(parts, ['a', 'b', '3 Notizen'], 'de')).toBe('#a in 3 Notizen zu #b umbenannt.')
  expect(translate(['Not in the list ', ''], [1], 'de')).toBe('Not in the list 1')
  // Text of the user that looks like a placeholder stays as it is.
  expect(translate(['Deleted “', '”.'], ['{0} $& {1}'], 'de')).toBe('«{0} $& {1}» gelöscht.')
})

test('translates messages of the server', () => {
  expect(translateMessage('Please log in', 'de')).toBe('Bitte melde dich an')
  expect(translateMessage('Username is missing or invalid', 'de')).toBe('Benutzername fehlt oder ist ungültig')
  expect(translateMessage('The AI service does not know the model “x (y)”', 'de')).toBe('Der KI-Dienst kennt das Modell «x (y)» nicht')
  expect(translateMessage('The backup could not be written (EACCES)', 'de')).toBe('Die Sicherung konnte nicht geschrieben werden (EACCES)')
  expect(translateMessage('Something nobody knows', 'de')).toBe('Something nobody knows')
  expect(translateMessage('Please log in', 'en')).toBe('Please log in')
})

test('each text has a German one, and none is left over', () => {
  const used = new Set<string>()
  for (const file of files) visit(file, n => {
    if (n.type !== 'TaggedTemplateExpression' || (n.tag as Node).name !== 't') return
    const quasis = (n.quasi as { quasis: { value: { cooked: string } }[] }).quasis
    used.add(quasis.reduce((all, q, i) => all + (i ? `{${i - 1}}` : '') + q.value.cooked, ''))
  })
  expect([...used].filter(k => !Object.hasOwn(de, k))).toEqual([])
  expect(Object.keys(de).filter(k => !used.has(k))).toEqual([])
})

test('the German texts are Swiss and keep all values', () => {
  for (const [k, v] of Object.entries({ ...de, ...deServer })) {
    expect(v).not.toMatch(/[ßẞ“”„"](?! < >)/)
    // "retry in" is given in English, so it is left out.
    if (!k.startsWith('Rate limit')) expect(places(v), k).toBe(places(k))
  }
})

test('no text on the screen is written without t`…`', () => {
  const shown = new Set(['aria-label', 'title', 'placeholder', 'label', 'hint', 'note', 'about', 'intro', 'submit', 'alt'])
  // Names stay the same in all languages. Some are examples.
  const names = new Set(['YYYY-MM-DD', 'Nextcloud', 'Topaz', 'Templates', 'Enter', 'https://mail.example.org', 'https://outlook.example.com/calendar.ics', 'https://cloud.example.org', 'web01', 'runbook, server', '#flashcards', '#review', 'topaz add "Backup done"',
    'ab', 'Scratchpad', 'Mail', 'http://languagetool:8010', 'https://cloud.example.com', 'imap.example.com', 'anna@example.com'])
  const found: string[] = []
  for (const file of files) visit(file, (n, parent) => {
    if (n.type === 'TaggedTemplateExpression' && (n.tag as Node).name === 't') return
    const attribute = parent?.type === 'JSXAttribute' ? String((parent.name as Node).name) : parent?.type === 'Property' ? String((parent.key as Node).name) : ''
    const text = n.type === 'JSXText' ? String(n.value).trim() : n.type === 'Literal' && shown.has(attribute) && typeof n.value === 'string' && parent!.key !== n ? n.value : ''
    if (/[A-Za-z]{2,}/.test(text) && !names.has(text)) found.push(`${file.f}: ${text}`)
  })
  expect(found).toEqual([])
})

test('each message of the server has a German one', () => {
  const missing: string[] = []
  for (const f of globSync('server/src/*.ts', { cwd: root }).filter(f => !/mock|main|dev/.test(f))) {
    const src = readFileSync(join(root, f), 'utf8')
    for (const m of src.matchAll(/new (?:Http|Dav|Ai|Apkg|Calendar|Path|Backup|Offsite|Passkey|Outside)Error\((?:[\w.]+, )?(?:'((?:[^'\\]|\\.)*)'|`([^`]*)`)/g)) {
      const text = (m[1] ?? m[2]!).replace(/\$\{[^}]*\}/g, 'x')
      if (translateMessage(text, 'de') === text) missing.push(`${f}: ${text}`)
    }
  }
  expect(missing).toEqual([])
})
