/** Several notes as one document, with a title page and contents. Printing and Word both start from this. */
import type { Links } from '../cards/markdown.ts'
import { linksFor } from '../embeds.ts'
import { locale, t } from '../i18n.ts'
import { CODE_AND_LINKS, nameOf } from '../links.ts'
import { headingIndex, outlineOf, sameTitle } from '../outline.ts'
import { readingHtml } from '../Reading.tsx'
import { enrich } from '../rich.ts'
import type { Vault } from '../vault.ts'

export type Notes = Pick<Vault, 'links' | 'findFile' | 'fileUrl' | 'notes'>
export interface Plan { title: string; paths: string[]; titlePage: boolean; contents: boolean; /** Those of flashcards. They mean nothing on paper. */ tags: string[] }

/** Without the tags of decks, which would only be in the way. Code stays as it is. */
export function withoutDecks(text: string, tags: string[]): string {
  if (!tags.length) return text
  const names = tags.map(x => x.replace(/^#/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const tag = new RegExp(`(^|[ \\t])#(?:${names})(?:/[\\p{L}\\p{N}_/-]*)?(?![\\p{L}\\p{N}_/-])`, 'gmu')
  let out = ''
  let at = 0
  for (const m of text.matchAll(CODE_AND_LINKS)) { out += text.slice(at, m.index).replace(tag, '') + m[0]; at = m.index + m[0].length }
  return out + text.slice(at).replace(tag, '')
}

/** Fills `root`. Pictures, formulas and diagrams come later, see `finish`. */
export function fillBook(root: HTMLElement, vault: Notes, plan: Plan): void {
  const el = (tag: string, name: string, text = '') => { const e = document.createElement(tag); if (name) e.className = name; e.textContent = text; return e }
  root.className = 'book reading'
  root.replaceChildren()
  if (plan.titlePage) {
    const page = root.appendChild(el('header', 'book-title'))
    page.append(el('p', 'book-name', plan.title), el('p', 'book-date', new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date())))
  }
  const texts = plan.paths.flatMap(path => { const n = vault.notes.get(path); return n ? [{ path, text: withoutDecks(n.text, plan.tags) }] : [] })
  const chapter = new Map(texts.map((n, i) => [n.path, i]))
  const outlines = texts.map(n => outlineOf(n.text))
  const goal = (path: string, heading: string) => {
    const i = chapter.get(path)
    if (i === undefined) return null
    const h = heading && !heading.startsWith('^') ? headingIndex(outlines[i]!, heading) : -1
    return `#book-${i}${h < 0 ? '' : `-${h}`}`
  }
  const contents = plan.contents && texts.length ? root.appendChild(el('nav', 'book-contents')) : null
  const list = contents && (contents.append(el('p', 'book-contents-title', t`Contents`)), contents.appendChild(document.createElement('ul')))
  const entry = (level: number, id: string, text: string) => {
    if (!list || level > 2) return
    const a = document.createElement('a')
    a.href = '#' + id
    a.textContent = text
    const li = el('li', `book-level-${level}`)
    li.append(a)
    list.append(li)
  }
  texts.forEach(({ path, text }, i) => {
    const section = root.appendChild(el('section', 'book-chapter md'))
    section.dataset.note = path
    const from = linksFor(vault, path)
    const links: Links = { ...from, note: (target, heading) => { const p = vault.links.resolve(target, path); return p && goal(p, heading) } }
    section.innerHTML = readingHtml(text, links)
    // Those of embedded notes are not in the outline.
    const own = [...section.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].filter(h => !h.closest('.note-embed'))
    const outline = outlines[i]!
    const same = own[0] && section.firstElementChild === own[0] && sameTitle(outline[0]?.title ?? '', nameOf(path))
    const top = own.length > (same ? 1 : 0) ? Math.min(...own.slice(same ? 1 : 0).map(h => Number(h.tagName[1]))) : 1
    const title = el('h1', '', nameOf(path))
    title.id = `book-${i}`
    entry(1, title.id, nameOf(path))
    own.forEach((h, n) => {
      if (same && n === 0) { title.replaceChildren(...h.childNodes); return }
      // Below the title of the chapter.
      const level = Math.min(6, Number(h.tagName[1]) - top + 2)
      const now = document.createElement(`h${level}`)
      now.append(...h.childNodes)
      if (own.length === outline.length) now.id = `book-${i}-${n}`
      h.replaceWith(now)
      if (now.id) entry(level, now.id, now.textContent ?? '')
    })
    if (same) own[0]!.replaceWith(title); else section.prepend(title)
    // The first heading is the title of the chapter, so links to it go there.
    if (same) for (const a of root.querySelectorAll(`a[href="#book-${i}-0"]`)) a.setAttribute('href', `#book-${i}`)
  })
  tidy(root)
  // Later chapters may be named before they are there.
  for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href^="#book-"]')) {
    const id = a.getAttribute('href')!.slice(1)
    if (!root.querySelector('#' + id)) a.setAttribute('href', '#' + id.replace(/^(book-\d+)-\d+$/, '$1'))
  }
}
/** What only works on a screen. */
function tidy(root: HTMLElement) {
  for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href^="#/"]')) a.replaceWith(...a.childNodes)
  for (const a of root.querySelectorAll('a[data-footnote-back]')) a.remove()
  for (const d of root.querySelectorAll('details')) d.open = true
  for (const m of root.querySelectorAll<HTMLElement>('audio, video')) m.replaceWith(`[${m.tagName === 'AUDIO' ? t`Recording` : t`Video`}]`)
}

/** Draws formulas and diagrams, and waits for the pictures. Word cannot put writing over a text, so there it is a picture below it. One that never comes must not hold up everything. */
export async function finish(root: HTMLElement, word = false): Promise<void> {
  if (word) for (const img of root.querySelectorAll('img.ink')) img.classList.remove('ink')
  await enrich(root, true, true)
  tidy(root)
  for (const b of root.querySelectorAll('.copy-code, .live-list button')) b.remove()
  const wait = Promise.all([...root.querySelectorAll('img')].map(img => img.decode().catch(() => { /* shown as its name */ })))
  await Promise.race([wait, new Promise(r => setTimeout(r, 30_000))])
  await document.fonts?.ready
}
