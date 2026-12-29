import { Document, isAlias, isCollection, isMap, isScalar, isSeq, parseDocument, type Pair, type Scalar } from 'yaml'

export type Value = string | number | boolean | null | (string | number | boolean | null)[]
export interface Property {
  key: string
  value: Value
  kind: 'text' | 'number' | 'checkbox' | 'date' | 'list' | 'complex'
}

/** Position of the YAML between the two "---" lines, or null. */
function yamlBlock(text: string): { from: number; to: number } | null {
  let at = text.startsWith('\uFEFF') ? 1 : 0
  let from = -1
  while (at < text.length) {
    const nl = text.indexOf('\n', at)
    const end = nl < 0 ? text.length : nl
    const isRule = text.slice(at, end).trimEnd() === '---'
    if (from < 0) { if (!isRule || nl < 0) return null; from = nl + 1 } else if (isRule) return { from, to: at }
    if (nl < 0) return null
    at = nl + 1
  }
  return null
}

function parse(text: string) {
  const block = yamlBlock(text)
  if (!block) return { block: null, pairs: [] as Pair<Scalar, unknown>[], ok: true }
  const doc = parseDocument(text.slice(block.from, block.to))
  const map = doc.contents
  const ok = !doc.errors.length && (map === null || (isMap(map) && !map.flow && map.items.every(p => isScalar(p.key))) || (isScalar(map) && map.value === null))
  return { block, ok, pairs: ok && isMap(map) ? map.items as Pair<Scalar, unknown>[] : [] }
}

/** Null if the YAML has errors or a form that cannot be edited field by field. */
export function readProperties(text: string): Property[] | null {
  const { pairs, ok } = parse(text)
  if (!ok) return null
  return pairs.map(p => {
    const key = String(p.key.value)
    const complex: Property = { key, value: null, kind: 'complex' }
    if (p.value === null) return { key, value: null, kind: 'text' }
    if (isAlias(p.value)) return complex
    if (isSeq(p.value)) {
      return p.value.items.every(i => isScalar(i)) ? { key, value: p.value.items.map(i => (i as Scalar).value as string), kind: 'list' } : complex
    }
    if (isCollection(p.value) || !isScalar(p.value)) return complex
    const v = p.value.value as Value
    return {
      key, value: v,
      kind: typeof v === 'boolean' ? 'checkbox' : typeof v === 'number' ? 'number' : typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? 'date' : 'text',
    }
  })
}

function yamlFor(key: string, value: Value, flow: boolean, oneLine = false): string {
  const doc = new Document({ [key]: value })
  const node = doc.get(key, true)
  if (flow && isSeq(node)) node.flow = true
  if (oneLine && isScalar(node) && typeof value === 'string' && value.includes('\n')) node.type = 'QUOTE_DOUBLE'
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false, nullStr: '' }).trimEnd()
}

/**
 * Sets one property and leaves every other line exactly as it is. `undefined` removes it.
 * The text is returned unchanged if its YAML cannot be edited safely.
 */
export function setProperty(text: string, key: string, value: Value | undefined, newKey = key): string {
  const { block, pairs, ok } = parse(text)
  if (!ok) return text
  const nl = /\r\n/.test(text) ? '\r\n' : '\n'
  const pair = pairs.find(p => String(p.key.value) === key)
  if (!pair) {
    if (value === undefined) return text
    const line = yamlFor(newKey, value, false).replaceAll('\n', nl) + nl
    if (block) return text.slice(0, block.to) + line + text.slice(block.to)
    const bom = text.startsWith('\uFEFF') ? 1 : 0
    return `${text.slice(0, bom)}---${nl}${line}---${nl}${text.slice(bom)}`
  }
  const from = block!.from + pair.key.range![0]
  const node = pair.value as { range?: [number, number, number] | null; flow?: boolean; items?: unknown[] } | null
  let to = block!.from + Math.max(pair.key.range![1], node?.range?.[1] ?? 0)
  // An empty value leaves the colon outside of both ranges.
  if (!/:/.test(text.slice(block!.from + pair.key.range![1], to))) to = text.indexOf(':', block!.from + pair.key.range![1]) + 1
  while (/\s/.test(text[to - 1]!)) to--
  if (value === undefined) {
    const end = text.indexOf('\n', to)
    const next = text.slice(0, from) + text.slice(end + 1)
    const rest = yamlBlock(next)
    // Without properties the empty block would only be in the way.
    return rest && !next.slice(rest.from, rest.to).trim() ? next.slice(0, next.startsWith('\uFEFF') ? 1 : 0) + next.slice(rest.to).replace(/^---[ \t]*(\r?\n|$)/, '') : next
  }
  // A comment behind it would become part of a text with several lines.
  const comment = /^[ \t]*#/.test(text.slice(to))
  return text.slice(0, from) + yamlFor(newKey, value, !!node?.flow && !!node.items?.length, comment).replaceAll('\n', nl) + text.slice(to)
}

/** Splits a note into its properties block, with both "---" lines, and the rest. */
export function splitFrontmatter(text: string): { head: string; body: string } {
  const b = yamlBlock(text)
  if (!b) return { head: '', body: text }
  const nl = text.indexOf('\n', b.to)
  const end = nl < 0 ? text.length : nl + 1
  return { head: text.slice(0, end), body: text.slice(end) }
}
