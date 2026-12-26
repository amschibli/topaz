import type { BaseFile } from './bases/base.ts'
import { notesText, t } from './i18n.ts'
import { folderOf, hashOf, nameOf } from './links.ts'
import type { Results } from './search.ts'

/** A search the user keeps in the sidebar. */
export interface SavedSearch { name: string; query: string }
export const isSavedSearch = (v: unknown): v is SavedSearch => {
  const s = v as SavedSearch | null
  return !!s && typeof s === 'object' && typeof s.name === 'string' && s.name !== '' && typeof s.query === 'string' && s.query !== ''
}

/** What tables of notes need from the app. */
export interface BaseHost {
  files: () => Iterable<BaseFile>
  /** Address of what a link leads to, or null. */
  href: (target: string, source: string) => string | null
  /** Opens the dialog for a table in a note. */
  edit: (source: string, code: string) => void
}
/** What ```query and ```base blocks need from the app. */
interface Runner {
  base: BaseHost
  find: (query: string, limit: number) => Results
  /** Calls back after notes have changed. */
  watch: (fn: () => void) => () => void
  /** Shows a search in the sidebar. */
  show: (query: string) => void
}
let runner: Runner | null = null
const LIMIT = 30
/** The lists on the screen. Those that are gone are dropped at the next change. */
const lists = new Set<() => boolean>()

export function onQueries(r: Runner): () => void {
  runner = r
  let timer: ReturnType<typeof setTimeout> | undefined
  const refresh = () => { timer = undefined; for (const update of lists) if (!update()) lists.delete(update) }
  // While someone writes, a list that is one second old is good enough.
  const stop = r.watch(() => { if (lists.size) timer ??= setTimeout(refresh, 1000) })
  return () => { stop(); clearTimeout(timer); if (runner === r) runner = null }
}

/** Fills `el` with the notes that match, and keeps it up to date. `source` is the note it is in, which would always find itself. */
export function showQuery(el: HTMLElement, code: string, source: string | undefined) {
  const query = code.trim().replace(/\s*\n\s*/g, ' ')
  el.className = 'live-list'
  let drawn = ''
  const draw = () => {
    const r = query && runner ? runner.find(query, LIMIT + 1) : null
    const own = r?.hits.some(h => h.path === source) ? 1 : 0
    const hits = r?.hits.filter(h => h.path !== source).slice(0, LIMIT) ?? []
    const total = (r?.total ?? 0) - own
    const now = JSON.stringify([total, hits.map(h => h.path)])
    if (now === drawn) return
    drawn = now
    const head = document.createElement('p')
    head.className = 'live-head'
    const what = document.createElement('code')
    what.textContent = query
    head.append(...(query ? [what, notesText(total)] : [t`Write a search here, for example tag:server changed:7d`]))
    const list = document.createElement('ul')
    for (const h of hits) {
      const li = document.createElement('li')
      const a = document.createElement('a')
      a.href = hashOf(h.path)
      a.textContent = nameOf(h.path)
      const folder = document.createElement('small')
      folder.textContent = folderOf(h.path).replaceAll('/', ' / ')
      li.append(a, ' ', folder)
      list.append(li)
    }
    el.replaceChildren(head, ...(hits.length ? [list] : []))
    if (total > hits.length) {
      const more = document.createElement('button')
      more.type = 'button'
      more.textContent = t`Show all in the search`
      more.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
      more.addEventListener('click', e => { e.stopPropagation(); runner?.show(query) })
      el.append(more)
    }
  }
  live(el, draw)
}
/** Draws now, and again after notes have changed, as long as `el` is on the screen. */
export function live(el: HTMLElement, draw: (base: BaseHost | null) => void) {
  const now = () => draw(runner?.base ?? null)
  now()
  lists.add(() => { if (!el.isConnected) return false; now(); return true })
}
