// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { expect, it, vi } from 'vitest'
import { codeAt, colorCode, fillCode, inCode, languageOf, placeholdersOf } from '../src/code.ts'
import { createState, getText } from '../src/editor.ts'
import { propertyValues } from '../src/Fill.tsx'
import { starterTemplates } from '../src/starter.ts'
import { fillTemplate } from '../src/templates.ts'

it.each([
  ['bash', 'Shell'], ['console', 'Shell'], ['yml', 'YAML'], ['json', 'JSON'], ['py', 'Python'], ['sql', 'SQL'], ['nginx', 'Nginx'], ['Dockerfile', 'Dockerfile'], ['diff', 'diff'],
  ['js {1,3}', 'JavaScript'], ['ini', 'Properties files'], ['toml', 'TOML'], ['powershell', 'PowerShell'], ['', undefined], ['mermaid', undefined], ['constructor', undefined],
])('%j is %s', (info, name) => { expect(languageOf(info)?.name).toBe(name) })

it('colors code and keeps every character', async () => {
  const code = 'if [ -f "/etc/<x>" ]; then # yes & no\n  echo 1\nfi\n'
  const el = document.createElement('code')
  el.textContent = code
  await colorCode(el, 'bash')
  expect(el.textContent).toBe(code)
  expect(el.querySelector('.tok-comment')!.textContent).toBe('# yes & no')
  expect(el.querySelector('.tok-keyword')!.textContent).toBe('if')
})

it('takes the code out of a block', () => {
  const at = (text: string, pos = text.indexOf('```')) => codeAt(createState(text, () => {}, () => {}), pos)
  expect(at('a\n```sh\nls\n\n  cd x\n```\nb')).toBe('ls\n\n  cd x')
  expect(at('a\r\n```sh\r\nls\r\ncd\r\n```\r\n', 3)).toBe('ls\ncd')
  expect(at('> ```sh\n> ls\n>   cd\n> ```')).toBe('ls\n  cd')
  expect(at('- x\n  ```sh\n  ls\n    cd\n  ```')).toBe('ls\n  cd')
  expect(at('```\nnot closed')).toBe('not closed')
  expect(at('```\na\n```\n```\nb\n```')).toBe('a')
})

it('takes the whole code on a slow device too', () => {
  let now = 0
  // Each look at the clock costs more time than the editor takes for the first part of a note.
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 30))
  try {
    const lines = Array.from({ length: 50 }, (_, i) => 'echo ' + i).join('\n')
    expect(codeAt(createState('a\n```sh\n' + lines + '\n```\nb', () => {}, () => {}), 2)).toBe(lines)
  } finally { clock.mockRestore() }
})

it('knows code also inside of other languages', async () => {
  const text = '```js\nconst a = "#tag"\n```\n#tag\n```markdown\n**x** [[y]]\n```'
  await languageOf('js')!.load()
  await languageOf('markdown')!.load()
  const view = new EditorView({ state: createState(text, () => {}, () => {}), parent: document.body })
  forceParsing(view, text.length, 5000)
  expect(inCode(view.state, text.indexOf('#tag'))).toBe(true)
  expect(inCode(view.state, text.lastIndexOf('#tag'))).toBe(false)
  expect(inCode(view.state, text.indexOf('[[y'))).toBe(true)
  expect(view.dom.querySelectorAll('.copy-code')).toHaveLength(2)
  // Markdown shown as code stays as it is.
  expect(view.contentDOM.textContent).toContain('**x** [[y]]')
  expect(getText(view.state)).toBe(text)
  view.destroy()
})

it('fills in placeholders, but not those of other tools', () => {
  const code = 'ssh -p {{port=22}} {{user}}@{{Host}} {{host}} {{ ansible }} {{date:YYYY}}'
  expect(placeholdersOf(code)).toEqual([{ name: 'port', preset: '22' }, { name: 'user', preset: '' }, { name: 'Host', preset: '' }])
  expect(fillCode(code, { port: '2222', user: '$& {{host}}', host: 'a' })).toBe('ssh -p 2222 $& {{host}}@a a {{ ansible }} {{date:YYYY}}')
  expect(propertyValues('---\nHost: web1\nport: 22\ntags: [a]\nuser:\n---\n')).toEqual({ host: 'web1', port: '22' })
})

it('the ready-made templates keep the placeholders of commands', () => {
  const [server] = starterTemplates()
  const text = fillTemplate(server!.text, 'web1.md', { folder: '', dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' })
  expect(text).toContain('# web1\n')
  expect(text).toContain('ssh -p {{port=22}} {{user}}@{{host}}')
  expect(propertyValues(text)).toEqual({ port: '22' })
})
