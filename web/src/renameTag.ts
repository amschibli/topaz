import { TAG } from './meta.ts'
import { readProperties, setProperty, splitFrontmatter } from './properties.ts'

/** Cleans up a typed tag. Null if it cannot be one. */
export function cleanTag(input: string): string | null {
  const t = input.trim().replace(/^#/, '')
  return /^[\p{L}\p{N}_/-]+$/u.test(t) && /[\p{L}_-]/u.test(t) && t.split('/').every(Boolean) ? t : null
}

/** Renames a tag and everything below it, in the text and in the properties. Code stays as it is. */
export function renameTag(text: string, from: string, to: string): string {
  const old = from.toLowerCase()
  const next = (tag: string): string | null => {
    const t = tag.toLowerCase()
    return t === old || t.startsWith(old + '/') ? to + tag.slice(from.length) : null
  }
  for (const p of readProperties(splitFrontmatter(text).head) ?? []) {
    if (!/^tags?$/i.test(p.key) || p.value === null || p.kind === 'complex') continue
    const swap = (v: string) => { const hash = v.startsWith('#') ? '#' : ''; const n = next(v.slice(hash.length)); return n === null ? v : hash + n }
    if (Array.isArray(p.value)) {
      const list = p.value.map(v => (typeof v === 'string' ? swap(v) : v))
      if (list.some((v, i) => v !== (p.value as unknown[])[i])) text = setProperty(text, p.key, [...new Set(list)])
    } else if (typeof p.value === 'string') {
      const value = p.value.replace(/[^,\s]+/g, swap)
      if (value !== p.value) text = setProperty(text, p.key, value)
    }
  }
  const { head, body } = splitFrontmatter(text)
  let fence = ''
  return head + body.split('\n').map(l => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1]
    if (f && (!fence || l.trim().startsWith(fence))) { fence = fence ? '' : f; return l }
    if (fence || !l.includes('#')) return l
    let out = ''
    let at = 0
    for (const m of l.replace(/`[^`]*`/g, x => ' '.repeat(x.length)).matchAll(TAG)) {
      const n = next(m[1]!)
      if (n === null) continue
      out += l.slice(at, m.index) + '#' + n
      at = m.index + m[0].length
    }
    return out + l.slice(at)
  }).join('\n')
}
