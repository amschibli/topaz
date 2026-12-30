import { onForget } from '../forget.ts'
import { locale, notesText, t } from '../i18n.ts'
import { hashOf, nameOf } from '../links.ts'
import { live, type BaseHost } from '../queries.ts'
import { readBase, tableOf, type Base, type Sort } from './base.ts'
import { BaseProblem, dateOf, isEmpty, type BaseValue } from './expression.ts'

const LIMIT = 200
const DAY = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
const TIME = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const NUMBER = new Intl.NumberFormat(locale, { maximumFractionDigits: 10, useGrouping: false })

const anchor = (href: string, text: string) => { const a = document.createElement('a'); a.href = href; a.textContent = text; return a }
/** Text with its links to notes and to the web. Never as HTML, because it comes from notes. */
function linked(text: string, source: string, host: BaseHost): (Node | string)[] {
  if (/^https?:\/\/\S+$/.test(text)) { const a = anchor(text, text.replace(/^https?:\/\/(www\.)?|\/$/g, '')); a.target = '_blank'; a.rel = 'noopener noreferrer'; return [a] }
  return text.split(/(\[\[[^\]]+\]\])/).filter(Boolean).map(part => {
    const m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(part)
    if (!m) return part
    const href = host.href(m[1]!, source)
    const name = m[2] ?? nameOf(m[1]!)
    return href ? anchor(href, name) : name
  })
}
/** What stands in a cell. */
export function cell(v: BaseValue, id: string, source: string, host: BaseHost): (Node | string)[] {
  if (isEmpty(v)) return []
  if (Array.isArray(v)) return v.flatMap((x, i) => [...(i ? [', '] : []), ...cell(x, id, source, host)])
  if (typeof v === 'boolean') return [v ? '✓' : '✗']
  if (typeof v === 'number') return [id === 'file.size' ? NUMBER.format(Math.ceil(v / 1000)) + ' KB' : NUMBER.format(v)]
  const date = dateOf(v)
  if (date) return [(typeof v === 'string' ? v.length <= 10 : !(date.getHours() || date.getMinutes())) ? DAY.format(date) : TIME.format(date)]
  return linked(String(v), source, host)
}

/** The view that was chosen last, by the place of the table. A table is drawn anew whenever its note changes. */
const chosen = new Map<string, number>()
onForget(() => chosen.clear())
/** Fills `el` with a table of notes, and keeps it up to date. `source` is the note it is in. A `file` is a table of its own, and cannot be changed here. */
export function showBase(el: HTMLElement, code: string, source: string | undefined, place: 'note' | 'preview' | 'file' = 'note') {
  el.className = 'live-list base'
  let own: Sort | null = null
  const key = `${source}\n${place === 'file' ? '' : code}`
  let drawn = ''
  const button = (text: string, run: () => void, props: Partial<HTMLButtonElement> = {}) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, ...props })
    // Otherwise the editor would show the text of the table.
    b.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
    b.addEventListener('click', e => { e.stopPropagation(); run() })
    return b
  }
  const draw = (host: BaseHost | null) => {
    if (!host) return
    let base: Base
    let table
    let at = 0
    try {
      base = readBase(code)
      at = Math.min(chosen.get(key) ?? 0, Math.max(0, base.views.length - 1))
      if (at) base = readBase(code, at)
      table = tableOf(base, host.files(), own)
    } catch (e) {
      if (!(e instanceof BaseProblem)) throw e
      drawn = ''
      const p = document.createElement('p')
      p.className = 'error'
      p.textContent = e.message
      return el.replaceChildren(p)
    }
    const now = JSON.stringify([own, at, table.total, table.groups.map(g => [g.name, g.rows.map(r => [r.file.path, r.cells])])])
    if (now === drawn) return
    drawn = now
    const head = document.createElement('p')
    head.className = 'live-head'
    let name: HTMLElement
    if (base.views.length > 1 && place !== 'preview') {
      const select = document.createElement('select')
      select.setAttribute('aria-label', t`View`)
      select.append(...base.views.map((v, i) => new Option(v, String(i), false, i === at)))
      select.addEventListener('mousedown', e => e.stopPropagation())
      select.addEventListener('change', () => { chosen.set(key, Number(select.value)); own = null; draw(host); el.querySelector<HTMLElement>('.live-head select')?.focus() })
      name = select
    } else {
      name = document.createElement('strong')
      name.textContent = base.name && !/^(table|tabelle)$/i.test(base.name) ? base.name : ''
    }
    const right = document.createElement('span')
    right.append(notesText(table.total))
    // The dialog only knows the first view.
    if (place === 'note' && source && !at) right.append(' ', button(t`Change table`, () => host.edit(source, code)))
    head.append(name, right)
    const sort = own ?? base.sort[0] ?? null
    const tag = (name: string, ...children: (Node | string)[]) => { const x = document.createElement(name); x.append(...children); return x }
    const top = document.createElement('tr')
    for (const c of table.columns) {
      const direction = sort?.property === c.id ? sort.direction : null
      const th = tag('th', button(c.name, () => { own = { property: c.id, direction: direction === 'ASC' ? 'DESC' : 'ASC' }; draw(host) }, { title: t`Sort by ${c.name}` }))
      if (direction) th.setAttribute('aria-sort', direction === 'ASC' ? 'ascending' : 'descending')
      top.append(th)
    }
    const body = document.createElement('tbody')
    let left = LIMIT
    for (const g of table.groups) {
      if (!left) break
      if (base.groupBy) { const th = tag('th', ...(isEmpty(g.value) ? [t`Without`] : cell(g.value, base.groupBy.property, source ?? '', host))); th.setAttribute('colspan', String(table.columns.length)); body.append(Object.assign(tag('tr', th), { className: 'group' })) }
      for (const r of g.rows.slice(0, left)) {
        left--
        body.append(tag('tr', ...r.cells.map((v, i) => {
          const { id } = table.columns[i]!
          return tag('td', ...(id === 'file.name' || id === 'file.basename' ? [anchor(hashOf(r.file.path), nameOf(r.file.path))] : cell(v, id, r.file.path, host)))
        })))
      }
    }
    const grid = tag('table', tag('thead', top), body)
    const box = tag('div', grid)
    box.className = 'base-scroll'
    el.replaceChildren(head, ...(table.total ? [box] : []))
    const rows = table.groups.reduce((n, g) => n + g.rows.length, 0)
    if (rows > LIMIT) el.append(tag('p', t`Only the first ${LIMIT} are shown.`))
  }
  live(el, draw)
}
