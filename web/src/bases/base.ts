/** Tables from the properties of notes, written like the "Bases" of Obsidian, so that both show the same. */
import { isMap, isSeq, parseDocument, type Document } from 'yaml'
import { t } from '../i18n.ts'
import { folderOf, nameOf } from '../links.ts'
import { metaOf } from '../meta.ts'
import { readProperties, splitFrontmatter } from '../properties.ts'
import { BaseProblem, dateOf, evaluate, isEmpty, parseExpression, plain, truthy, type BaseValue, type Scope } from './expression.ts'

type NoteText = { path: string; text: string }
/** A note, or another file, which has no properties. */
export interface BaseFile { path: string; note: NoteText | null; modified: number | null; size: number }
type Filter = string | { and?: Filter[]; or?: Filter[]; not?: Filter[] }
export interface Sort { property: string; direction: 'ASC' | 'DESC' }
export interface Base {
  filters: Filter[]
  formulas: Record<string, string>
  /** Names for the head of a column. */
  names: Record<string, string>
  name: string
  order: string[]
  sort: Sort[]
  groupBy: Sort | null
  limit: number
  /** The names of all views. The rest is about one of them. */
  views: string[]
}
export interface Row { file: BaseFile; cells: BaseValue[] }
export interface Table { columns: { id: string; name: string }[]; groups: { name: string; value: BaseValue; rows: Row[] }[]; total: number }

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : [])
/** One name for each property: "note.ip", "note["ip"]" and "ip" are the same. */
export const idOf = (s: string) => /^note\[\s*(["'])(.*)\1\s*\]$/.exec(s.trim())?.[2] ?? s.trim().replace(/^note\.(?!file\.|formula\.|note\.)/, '')
const sortOf = (v: unknown): Sort | null => {
  const s = typeof v === 'string' ? { property: v } as Record<string, unknown> : record(v)
  // Early versions of Obsidian wrote "column".
  const property = s.property ?? s.column
  return typeof property === 'string' ? { property: idOf(property), direction: /^desc/i.test(String(s.direction ?? '')) ? 'DESC' : 'ASC' } : null
}

/** `at` is the view to read. */
export function readBase(code: string, at = 0): Base {
  const doc = parseDocument(code)
  if (doc.errors.length) throw new BaseProblem(t`This table is not valid YAML: ${doc.errors[0]!.message.split('\n')[0]!}`)
  const raw = record(doc.toJS({ maxAliasCount: 50 }))
  // Topaz shows every kind of view as a table.
  const views = Array.isArray(raw.views) ? raw.views.map(record) : []
  const view = views[at] ?? views[0] ?? {}
  const names: Record<string, string> = {}
  for (const [k, v] of Object.entries(record(raw.properties))) { const { displayName } = record(v); if (typeof displayName === 'string') names[idOf(k)] = displayName }
  const order = texts(view.order).map(idOf)
  return {
    filters: [raw.filters, view.filters].filter(Boolean) as Filter[],
    formulas: Object.fromEntries(Object.entries(record(raw.formulas)).map(([k, v]) => [k, String(v)])), names,
    name: typeof view.name === 'string' ? view.name : '',
    order: order.length ? order : ['file.name'],
    sort: (Array.isArray(view.sort) ? view.sort : []).map(sortOf).filter(s => s !== null),
    groupBy: view.groupBy ? sortOf(view.groupBy) : null,
    limit: Number(view.limit) > 0 ? Number(view.limit) : Infinity,
    views: views.map((v, i) => (typeof v.name === 'string' && v.name.trim() ? v.name : t`View ${i + 1}`)),
  }
}

function passes(f: Filter, s: Scope): boolean {
  if (typeof f === 'string') return !f.trim() || truthy(evaluate(parseExpression(f), s))
  const { and, or, not } = record(f) as Exclude<Filter, string>
  return (!Array.isArray(and) || and.every(x => passes(x, s))) && (!Array.isArray(or) || !or.length || or.some(x => passes(x, s))) && (!Array.isArray(not) || !not.some(x => passes(x, s)))
}

// Notes never change in place, so their properties can be kept.
const cache = new WeakMap<NoteText, Map<string, BaseValue>>()
/** The properties of a note by their name in small letters. */
export function propertiesOf(note: NoteText): Map<string, BaseValue> {
  let map = cache.get(note)
  if (!map) {
    map = new Map()
    if (/^\uFEFF?---/.test(note.text)) for (const p of readProperties(splitFrontmatter(note.text).head) ?? []) map.set(p.key.toLowerCase(), p.value)
    cache.set(note, map)
  }
  return map
}

const inside = (path: string, folder: string) => { const f = folder.replace(/^\/+|\/+$/g, '').toLowerCase(); return !f || path.toLowerCase().startsWith(f + '/') }
function scopeOf(file: BaseFile, base: Base, now: Date): Scope {
  const { path, note } = file
  const busy = new Set<string>()
  const s: Scope = {
    now,
    note: name => (note && propertiesOf(note).get(name.toLowerCase())) ?? null,
    file: name => {
      switch (name) {
        case 'name': return path.split('/').at(-1)!
        case 'basename': return path.split('/').at(-1)!.replace(/\.[^.]+$/, '')
        case 'path': return path
        case 'folder': return folderOf(path)
        case 'ext': return /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
        case 'size': return file.size
        // WebDAV does not tell when a file was made.
        case 'mtime': case 'ctime': return file.modified ? new Date(file.modified) : null
        case 'tags': return note ? metaOf(note as never).tags.map(x => '#' + x) : []
        case 'links': return note ? metaOf(note as never).links.map(l => `[[${l.target}]]`) : []
        default: throw new BaseProblem(t`Topaz does not know “${'file.' + name}” in tables`)
      }
    },
    fileCall: (name, args) => {
      const words = args.map(plain)
      switch (name) {
        case 'hasTag': { const tags = note ? metaOf(note as never).tags.map(x => x.toLowerCase()) : []; return words.some(w => { const tag = w.replace(/^#/, '').toLowerCase(); return tags.some(x => x === tag || x.startsWith(tag + '/')) }) }
        case 'inFolder': return inside(path, words[0] ?? '')
        case 'hasProperty': return !!note && propertiesOf(note).has((words[0] ?? '').toLowerCase())
        case 'hasLink': { const to = nameOf((words[0] ?? '').replace(/^\[\[|\]\]$/g, '')).toLowerCase(); return !!note && metaOf(note as never).links.some(l => nameOf(l.target).toLowerCase() === to) }
        case 'asLink': return `[[${path}|${words[0] || nameOf(path)}]]`
        default: return undefined
      }
    },
    formula: name => {
      const code = Object.hasOwn(base.formulas, name) ? base.formulas[name] : undefined
      if (code === undefined || busy.has(name)) throw new BaseProblem(code === undefined ? t`There is no formula “${name}”` : t`The formula “${name}” uses itself`)
      busy.add(name)
      try { return evaluate(parseExpression(code), s) } finally { busy.delete(name) }
    },
  }
  return s
}
function valueOf(id: string, s: Scope): BaseValue {
  if (id.startsWith('file.')) return s.file(id.slice(5))
  if (id.startsWith('formula.')) return s.formula(id.slice(8))
  return s.note(id)
}

const words = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
/** Numbers by size, dates by day, and in text the numbers by size too, so that 10.0.0.9 comes before 10.0.0.10. */
export function compare(a: BaseValue, b: BaseValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  const [x, y] = [dateOf(a), dateOf(b)]
  if (x && y) return x.getTime() - y.getTime()
  return words.compare(plain(a), plain(b))
}
/** Empty ones are always last. */
const ordered = (s: Sort, a: BaseValue, b: BaseValue) => (isEmpty(a) || isEmpty(b) ? Number(isEmpty(a)) - Number(isEmpty(b)) : compare(a, b) * (s.direction === 'DESC' ? -1 : 1))

const FILE_NAMES: Record<string, () => string> = {
  'file.name': () => t`Name`, 'file.basename': () => t`Name`, 'file.path': () => t`Path`, 'file.folder': () => t`Folder`, 'file.mtime': () => t`Changed`, 'file.ctime': () => t`Changed`,
  'file.tags': () => t`Tags`, 'file.size': () => t`Size`, 'file.ext': () => t`Type`, 'file.links': () => t`Links`,
}
export const columnName = (id: string, base?: Pick<Base, 'names'>) => base?.names[id] ?? FILE_NAMES[id]?.() ?? id.replace(/^formula\./, '')

/** `own` sorts in another way than the text says. */
export function tableOf(base: Base, files: Iterable<BaseFile>, own: Sort | null = null, now = new Date()): Table {
  const sort = own ? [own] : base.sort
  const rows: { row: Row; keys: BaseValue[]; group: BaseValue }[] = []
  for (const file of files) {
    const s = scopeOf(file, base, now)
    if (!base.filters.every(f => passes(f, s))) continue
    rows.push({ row: { file, cells: base.order.map(id => valueOf(id, s)) }, keys: sort.map(x => valueOf(x.property, s)), group: base.groupBy ? valueOf(base.groupBy.property, s) : null })
  }
  rows.sort((a, b) => {
    for (const [i, s] of sort.entries()) { const n = ordered(s, a.keys[i]!, b.keys[i]!); if (n) return n }
    return words.compare(a.row.file.path, b.row.file.path)
  })
  const shown = rows.slice(0, base.limit)
  const groups = new Map<string, Table['groups'][number]>()
  for (const r of shown) {
    const name = plain(r.group)
    const g = groups.get(name)
    if (g) g.rows.push(r.row)
    else groups.set(name, { name, value: r.group, rows: [r.row] })
  }
  const list = [...groups.values()]
  if (base.groupBy) list.sort((a, b) => ordered(base.groupBy!, a.value, b.value))
  return { columns: base.order.map(id => ({ id, name: columnName(id, base) })), groups: list, total: rows.length }
}

// ---- Changing a table in the dialog ----

/** What the dialog can show. `rule` is a filter it cannot, which then stays as it is. */
export interface TableForm { folder: string; tag: string; columns: string[]; sort: Sort | null; rule: string }
export const EMPTY_FORM: TableForm = { folder: '', tag: '', columns: ['file.name'], sort: null, rule: '' }
const NOTES_ONLY = 'file.ext == "md"'

export function formOf(code: string): TableForm {
  const base = readBase(code)
  const form: TableForm = { ...EMPTY_FORM, columns: base.order, sort: base.sort[0] ?? null }
  const list = base.filters.length === 1 && typeof base.filters[0] === 'object' && Object.keys(base.filters[0]).join() === 'and' ? base.filters[0].and! : base.filters
  const other: Filter[] = []
  for (const f of list) {
    const m = typeof f === 'string' ? /^\s*file\.(hasTag|inFolder)\(\s*"([^"\\]*)"\s*\)\s*$/.exec(f) : null
    if (m?.[1] === 'hasTag' && !form.tag) form.tag = m[2]!.replace(/^#/, '')
    else if (m?.[1] === 'inFolder' && !form.folder) form.folder = m[2]!
    else if (f !== NOTES_ONLY) other.push(f)
  }
  if (other.length) return { ...form, folder: '', tag: '', rule: JSON.stringify(base.filters) }
  return form
}

/** Writes the form into the YAML and keeps everything else in it, such as formulas and names. */
export function writeBase(form: TableForm, old = ''): string {
  let doc: Document = parseDocument(old)
  if (doc.errors.length || !isMap(doc.contents)) doc = parseDocument('{}')
  if (isMap(doc.contents)) doc.contents.flow = false
  if (!form.rule) {
    const quoted = (s: string) => JSON.stringify(s)
    const rules = [...(form.folder ? [`file.inFolder(${quoted(form.folder)})`] : []), ...(form.tag ? [`file.hasTag(${quoted(form.tag.replace(/^#/, ''))})`] : [NOTES_ONLY])]
    doc.set('filters', doc.createNode({ and: rules }))
  }
  if (!isSeq(doc.get('views')) || !isMap(doc.getIn(['views', 0]))) doc.set('views', doc.createNode([{ type: 'table', name: t`Table` }]))
  if (!form.rule && doc.hasIn(['views', 0, 'filters'])) doc.deleteIn(['views', 0, 'filters'])
  doc.setIn(['views', 0, 'order'], doc.createNode(form.columns.map(c => (/^(note|file|formula)\b/.test(c) && !/^(file|formula)\./.test(c) ? 'note.' + c : c))))
  if (form.sort) doc.setIn(['views', 0, 'sort'], doc.createNode([form.sort]))
  else if (doc.hasIn(['views', 0, 'sort'])) doc.deleteIn(['views', 0, 'sort'])
  return doc.toString({ lineWidth: 0 }).trimEnd()
}

/** The properties that notes in a folder or with a tag have, the most used first. */
export function knownProperties(form: Pick<TableForm, 'folder' | 'tag' | 'rule'>, files: Iterable<BaseFile>): { key: string; count: number }[] {
  const base = readBase(writeBase({ ...EMPTY_FORM, folder: form.folder, tag: form.tag }))
  if (form.rule) base.filters = JSON.parse(form.rule) as Filter[]
  const found = new Map<string, { key: string; count: number }>()
  const now = new Date()
  for (const f of files) {
    if (!f.note || !/^\uFEFF?---/.test(f.note.text)) continue
    try { if (!base.filters.every(x => passes(x, scopeOf(f, base, now)))) continue } catch { continue }
    for (const { key } of readProperties(splitFrontmatter(f.note.text).head) ?? []) {
      const p = found.get(key.toLowerCase())
      if (p) p.count++
      else found.set(key.toLowerCase(), { key, count: 1 })
    }
  }
  return [...found.values()].filter(p => !/^(tags?|alias(es)?|cssclass(es)?)$/i.test(p.key)).sort((a, b) => b.count - a.count || words.compare(a.key, b.key))
}
