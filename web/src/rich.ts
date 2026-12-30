import { copyButton } from './clipboard.ts'
import { onForget } from './forget.ts'
import { t } from './i18n.ts'
import { showBase } from './bases/showBase.ts'
import { showInk } from './ink/show.ts'
import { showQuery } from './queries.ts'

/** Formulas and diagrams. Both libraries are large, so they are only loaded when a note needs them. */
type Katex = typeof import('katex').default
let katex: Katex | null = null
let loadingMath: Promise<Katex> | null = null
const loadMath = () => (loadingMath ??= (async () => {
  const [k] = await Promise.all([import('katex'), import('katex/dist/katex.min.css')])
  await import('katex/contrib/mhchem')
  return (katex = k.default)
})().catch(e => { loadingMath = null; throw e }))

/** Shows a formula in `el`, at once if the library is there already. */
export function showMath(el: HTMLElement, tex: string, display: boolean): Promise<void> | void {
  const draw = (k: Katex) => k.render(tex, el, { displayMode: display, throwOnError: false, trust: false, strict: false })
  if (katex) return draw(katex)
  el.textContent = tex
  return loadMath().then(draw, () => {})
}

const dark = () => { const { theme } = document.documentElement.dataset; return theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) }
/** Draws all diagrams again, in the colors of the theme. */
export function redrawDiagrams() { for (const el of document.querySelectorAll<HTMLElement>('.diagram[data-source]')) void showDiagram(el, el.dataset.source!) }
const diagrams = new Map<string, string>()
onForget(() => diagrams.clear())
let counter = 0
// Mermaid can only draw one diagram at a time.
let queue: Promise<unknown> = Promise.resolve()

/** Shows a Mermaid diagram in `el`, or the reason why it cannot be drawn. On paper it is always light. */
export async function showDiagram(el: HTMLElement, code: string, paper = false): Promise<void> {
  if (!paper) el.dataset.source = code
  const theme = dark() && !paper ? 'dark' : 'default'
  const key = theme + code
  try {
    let svg = diagrams.get(key)
    if (svg === undefined) {
      const job = queue.then(async () => {
        const { default: mermaid } = await import('mermaid')
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme, suppressErrorRendering: true, fontFamily: 'system-ui, sans-serif' })
        return (await mermaid.render(`topaz-diagram-${++counter}`, code)).svg
      })
      queue = job.catch(() => {})
      svg = await job
      if (diagrams.size > 50) diagrams.clear()
      diagrams.set(key, svg)
    }
    el.innerHTML = svg
    el.classList.remove('failed')
  } catch (e) {
    const pre = document.createElement('pre')
    pre.textContent = code
    const p = document.createElement('p')
    p.className = 'error'
    p.textContent = t`This diagram cannot be shown: ${e instanceof Error ? e.message.split('\n')[0] : t`unknown error`}`
    el.replaceChildren(pre, p)
    el.classList.add('failed')
  }
}

/** Fills in the formulas, diagrams and colors of HTML made by `render`. `finished` is false while text still arrives. Resolves when all is drawn. */
export function enrich(root: HTMLElement, finished: boolean, paper = false): Promise<unknown> {
  const work: unknown[] = []
  for (const el of root.querySelectorAll<HTMLElement>('.math')) work.push(showMath(el, el.dataset.tex!, el.dataset.display !== undefined))
  if (!finished) return Promise.all(work)
  for (const img of root.querySelectorAll<HTMLImageElement>('img.ink')) work.push(showInk(img, root))
  for (const code of root.querySelectorAll<HTMLElement>('pre > code:not(.language-mermaid, .language-query, .language-base)')) {
    const text = (code.textContent ?? '').replace(/\n$/, '')
    const box = document.createElement('div')
    box.className = 'code-box'
    code.parentElement!.replaceWith(box)
    box.append(code.parentElement!, copyButton(() => text))
    const language = /(?:^|\s)language-(\S+)/.exec(code.className)?.[1]
    if (language) work.push(import('./code.ts').then(m => m.colorCode(code, language)).catch(() => { /* offline, and never used before */ }))
  }
  for (const code of root.querySelectorAll<HTMLElement>('code.language-query, code.language-base')) {
    const el = document.createElement('div')
    ;(code.classList.contains('language-base') ? showBase : showQuery)(el, code.textContent ?? '', root.closest<HTMLElement>('[data-note]')?.dataset.note)
    code.closest('pre')!.replaceWith(el)
  }
  for (const code of root.querySelectorAll<HTMLElement>('code.language-mermaid')) {
    const el = document.createElement('div')
    el.className = 'diagram'
    const pre = code.closest('pre')!
    work.push(showDiagram(el, code.textContent ?? '', paper).then(() => pre.replaceWith(el)))
  }
  return Promise.all(work)
}
