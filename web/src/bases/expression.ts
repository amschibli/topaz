/** The expressions in Obsidian's Bases, such as `file.hasTag("server") && updated < today() - "90d"`. */
import { t } from '../i18n.ts'

/** Something in a table that Topaz cannot work out. Better no table than a wrong one. */
export class BaseProblem extends Error {}
export type Simple = string | number | boolean | null
export type BaseValue = Simple | Date | BaseValue[]

export type Node =
  | { kind: 'value'; value: BaseValue }
  | { kind: 'list'; items: Node[] }
  | { kind: 'name'; name: string }
  | { kind: 'member'; of: Node; name: string }
  | { kind: 'item'; of: Node; at: Node }
  | { kind: 'call'; of: Node; args: Node[] }
  | { kind: 'not' | 'minus'; of: Node }
  | { kind: 'both'; op: string; a: Node; b: Node }

const unknown = (what: string) => new BaseProblem(t`Topaz does not know “${what}” in tables`)
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([\p{L}_$][\p{L}\p{N}_$-]*)|(&&|\|\||[=!<>]=|[-+*/%<>!().,[\]]))/uy
interface Token { type: 'number' | 'text' | 'name' | 'sign'; text: string }

function tokens(source: string): Token[] {
  const out: Token[] = []
  TOKEN.lastIndex = 0
  while (source.slice(TOKEN.lastIndex).trim()) {
    const at = TOKEN.lastIndex
    const m = TOKEN.exec(source)
    if (!m) throw unknown(source.slice(at).trim().slice(0, 20))
    const quoted = m[2] ?? m[3]
    if (m[1] !== undefined) out.push({ type: 'number', text: m[1] })
    else if (quoted !== undefined) out.push({ type: 'text', text: quoted.replace(/\\(.)/g, (_, c: string) => ({ n: '\n', t: '\t' })[c] ?? c) })
    else if (m[4] !== undefined) {
      // "a-b" is a name in properties, but "a -b" and "a - b" are not.
      out.push({ type: 'name', text: m[4].replace(/-+$/, '') })
      TOKEN.lastIndex -= m[4].length - out.at(-1)!.text.length
    } else out.push({ type: 'sign', text: m[5]! })
  }
  return out
}

const POWER: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 }
const cache = new Map<string, Node>()

export function parseExpression(source: string): Node {
  const known = cache.get(source)
  if (known) return known
  const list = tokens(source)
  let i = 0
  const is = (text: string) => list[i]?.type === 'sign' && list[i]!.text === text
  const need = (text: string) => { if (!is(text)) throw new BaseProblem(t`“${source}” is not complete: “${text}” is missing`); i++ }
  const many = (end: string): Node[] => {
    const out: Node[] = []
    while (!is(end)) { out.push(both(0)); if (!is(end)) need(',') }
    i++
    return out
  }
  function one(): Node {
    const token = list[i++]
    if (!token) throw new BaseProblem(t`“${source}” is not complete`)
    let node: Node
    if (token.type === 'number') node = { kind: 'value', value: Number(token.text) }
    else if (token.type === 'text') node = { kind: 'value', value: token.text }
    else if (token.type === 'name') node = token.text === 'true' || token.text === 'false' ? { kind: 'value', value: token.text === 'true' } : token.text === 'null' ? { kind: 'value', value: null } : { kind: 'name', name: token.text }
    else if (token.text === '!') return { kind: 'not', of: one() }
    else if (token.text === '-') return { kind: 'minus', of: one() }
    else if (token.text === '(') { node = both(0); need(')') }
    else if (token.text === '[') node = { kind: 'list', items: many(']') }
    else throw unknown(token.text)
    for (;;) {
      if (is('.')) {
        i++
        const name = list[i++]
        if (name?.type !== 'name') throw new BaseProblem(t`“${source}” is not complete`)
        node = { kind: 'member', of: node, name: name.text }
      } else if (is('(')) { i++; node = { kind: 'call', of: node, args: many(')') } } else if (is('[')) { i++; node = { kind: 'item', of: node, at: both(0) }; need(']') } else return node
    }
  }
  function both(least: number): Node {
    let a = one()
    for (;;) {
      const op = list[i]?.type === 'sign' ? list[i]!.text : ''
      const power = POWER[op]
      if (!power || power <= least) return a
      i++
      a = { kind: 'both', op, a, b: both(power) }
    }
  }
  const node = both(0)
  if (i < list.length) throw unknown(list[i]!.text)
  if (cache.size > 500) cache.clear()
  cache.set(source, node)
  return node
}

/** Where names lead to. Each is only worked out when it is needed. */
export interface Scope {
  note: (name: string) => BaseValue
  file: (name: string) => BaseValue
  /** file.hasTag and so on. Undefined if there is no such function. */
  fileCall: (name: string, args: BaseValue[]) => BaseValue | undefined
  formula: (name: string) => BaseValue
  now: Date
}

export const truthy = (v: BaseValue) => (Array.isArray(v) ? v.length > 0 : !!v)
/** "2026-12-25", also with a time. Such text in properties is a date. */
export function dateOf(v: BaseValue): Date | null {
  if (v instanceof Date) return v
  const m = typeof v === 'string' ? /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?.*)?$/.exec(v.trim()) : null
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0))
  return Number.isNaN(d.getTime()) ? null : d
}
export const isEmpty = (v: BaseValue) => v === null || v === '' || (Array.isArray(v) && !v.length)
export const plain = (v: BaseValue): string => (v === null ? '' : Array.isArray(v) ? v.map(plain).join(', ') : v instanceof Date ? v.toISOString() : String(v))
export function same(a: BaseValue, b: BaseValue): boolean {
  if (a instanceof Date || b instanceof Date) { const [x, y] = [dateOf(a), dateOf(b)]; return !!x && !!y && x.getTime() === y.getTime() }
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]!))
  return typeof a === typeof b || a === null || b === null ? a === b : String(a) === String(b)
}
const bare = (v: BaseValue) => plain(v).replace(/^\[\[([^\]|]*)(?:\|[^\]]*)?\]\]$/, '$1')

const LENGTHS: [RegExp, (d: Date, n: number) => void][] = [
  [/^(y|years?)$/, (d, n) => d.setFullYear(d.getFullYear() + n)], [/^(M|months?)$/, (d, n) => d.setMonth(d.getMonth() + n)],
  [/^(w|weeks?)$/, (d, n) => d.setDate(d.getDate() + 7 * n)], [/^(d|days?)$/, (d, n) => d.setDate(d.getDate() + n)],
  [/^(h|hours?)$/, (d, n) => d.setHours(d.getHours() + n)], [/^(m|minutes?)$/, (d, n) => d.setMinutes(d.getMinutes() + n)], [/^(s|seconds?)$/, (d, n) => d.setSeconds(d.getSeconds() + n)],
]
/** A date with "7d" or "1 month" added. Null if the text says no such length. */
function shifted(date: Date, by: string, sign: 1 | -1): Date | null {
  const d = new Date(date)
  const parts = [...by.matchAll(/([+-]?\d+)\s*([a-zA-Z]+)/g)]
  if (!parts.length || by.replace(/([+-]?\d+)\s*([a-zA-Z]+)/g, '').trim()) return null
  for (const [, n, unit] of parts) {
    const add = LENGTHS.find(([name]) => name.test(unit!))?.[1]
    if (!add) return null
    add(d, sign * Number(n))
  }
  return d
}
const DAY = 86_400_000

function calculate(op: string, a: BaseValue, b: BaseValue): BaseValue {
  if (op === '==') return same(a, b)
  if (op === '!=') return !same(a, b)
  if (/^[<>]/.test(op)) {
    if (isEmpty(a) || isEmpty(b)) return false
    const [x, y] = [dateOf(a), dateOf(b)]
    const order = x && y ? x.getTime() - y.getTime() : typeof a === 'number' || typeof b === 'number' ? Number(a) - Number(b) : plain(a) < plain(b) ? -1 : plain(a) > plain(b) ? 1 : 0
    return op === '<' ? order < 0 : op === '>' ? order > 0 : op === '<=' ? order <= 0 : order >= 0
  }
  if (op === '+' || op === '-') {
    const date = dateOf(a)
    if (date && typeof b === 'string' && !dateOf(b)) { const d = shifted(date, b, op === '+' ? 1 : -1); if (d) return d }
    const other = dateOf(b)
    // In whole days, which is what people mean between two dates.
    if (op === '-' && date && other) return Math.round((date.getTime() - other.getTime()) / DAY * 100) / 100
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return plain(a) + plain(b)
  }
  if (isEmpty(a) || isEmpty(b)) return null
  const [x, y] = [Number(a), Number(b)]
  const n = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : x % y
  return Number.isFinite(n) ? n : null
}

const FIELDS: Record<string, (d: Date) => number> = { year: d => d.getFullYear(), month: d => d.getMonth() + 1, day: d => d.getDate(), hour: d => d.getHours(), minute: d => d.getMinutes(), second: d => d.getSeconds() }

function method(v: BaseValue, name: string, args: BaseValue[]): BaseValue {
  const has = (x: BaseValue) => (Array.isArray(v) ? v.some(i => same(i, x) || bare(i) === bare(x)) : plain(v).includes(plain(x)))
  switch (name) {
    case 'isEmpty': return isEmpty(v)
    case 'isTruthy': return truthy(v)
    case 'toString': return plain(v)
    case 'contains': return !isEmpty(v) && has(args[0] ?? null)
    case 'containsAny': return !isEmpty(v) && args.some(has)
    case 'containsAll': return !isEmpty(v) && args.every(has)
    case 'startsWith': return plain(v).startsWith(plain(args[0] ?? ''))
    case 'endsWith': return plain(v).endsWith(plain(args[0] ?? ''))
    case 'lower': return plain(v).toLowerCase()
    case 'trim': return plain(v).trim()
    case 'title': return plain(v).replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    case 'round': { const f = 10 ** Number(args[0] ?? 0); return isEmpty(v) ? null : Math.round(Number(v) * f) / f }
    case 'floor': return isEmpty(v) ? null : Math.floor(Number(v))
    case 'ceil': return isEmpty(v) ? null : Math.ceil(Number(v))
    case 'abs': return isEmpty(v) ? null : Math.abs(Number(v))
    case 'join': return Array.isArray(v) ? v.map(plain).join(plain(args[0] ?? ', ')) : plain(v)
    case 'unique': return Array.isArray(v) ? v.filter((x, i) => v.findIndex(y => same(x, y)) === i) : v
    case 'date': { const d = dateOf(v); return d && new Date(d.getFullYear(), d.getMonth(), d.getDate()) }
    default: throw unknown(name + '()')
  }
}

export function evaluate(node: Node, s: Scope): BaseValue {
  switch (node.kind) {
    case 'value': return node.value
    case 'list': return node.items.map(n => evaluate(n, s))
    case 'name': return s.note(node.name)
    case 'not': return !truthy(evaluate(node.of, s))
    case 'minus': { const v = evaluate(node.of, s); return isEmpty(v) ? null : -Number(v) }
    case 'both': {
      if (node.op === '&&') return truthy(evaluate(node.a, s)) && truthy(evaluate(node.b, s))
      if (node.op === '||') return truthy(evaluate(node.a, s)) || truthy(evaluate(node.b, s))
      return calculate(node.op, evaluate(node.a, s), evaluate(node.b, s))
    }
    case 'item': {
      const at = evaluate(node.at, s)
      if (node.of.kind === 'name' && typeof at === 'string') {
        if (node.of.name === 'note') return s.note(at)
        if (node.of.name === 'formula') return s.formula(at)
      }
      const v = evaluate(node.of, s)
      return Array.isArray(v) ? v[Number(at)] ?? null : null
    }
    case 'member': {
      if (node.of.kind === 'name') {
        const { name } = node.of
        if (name === 'note') return s.note(node.name)
        if (name === 'file') return s.file(node.name)
        if (name === 'formula') return s.formula(node.name)
        if (name === 'this') throw unknown('this')
      }
      const v = evaluate(node.of, s)
      if (node.name === 'length') return Array.isArray(v) ? v.length : plain(v).length
      const field = Object.hasOwn(FIELDS, node.name) ? FIELDS[node.name] : undefined
      if (!field) throw unknown('.' + node.name)
      const d = dateOf(v)
      return d && field(d)
    }
    case 'call': {
      const { of } = node
      const args = () => node.args.map(a => evaluate(a, s))
      if (of.kind === 'member') {
        if (of.of.kind === 'name' && of.of.name === 'file') { const v = s.fileCall(of.name, args()); if (v === undefined) throw unknown(`file.${of.name}()`); return v }
        return method(evaluate(of.of, s), of.name, args())
      }
      if (of.kind !== 'name') throw unknown('()')
      switch (of.name) {
        case 'if': {
          if (node.args.length < 2) throw unknown('if()')
          return truthy(evaluate(node.args[0]!, s)) ? evaluate(node.args[1]!, s) : node.args[2] ? evaluate(node.args[2], s) : null
        }
        case 'today': return new Date(s.now.getFullYear(), s.now.getMonth(), s.now.getDate())
        case 'now': return s.now
        case 'date': return dateOf(args()[0] ?? null)
        case 'number': { const v = args()[0] ?? null; const n = v instanceof Date ? v.getTime() : Number(v); return isEmpty(v) || Number.isNaN(n) ? null : n }
        case 'list': { const v = args()[0] ?? null; return Array.isArray(v) ? v : [v] }
        case 'min': case 'max': { const all = args().filter(v => !isEmpty(v)).map(Number); return all.length ? Math[of.name](...all) : null }
        // What a cell with a link shows is worked out from this form.
        case 'link': { const [to, name] = args(); return /^https?:\/\//.test(plain(to ?? '')) ? plain(to!) : `[[${bare(to ?? '')}${name ? '|' + plain(name) : ''}]]` }
        default: throw unknown(of.name + '()')
      }
    }
  }
}
