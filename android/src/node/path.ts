/** Paths on Android always have "/". */
export const sep = '/'
export const delimiter = ':'
export function relative(from: string, to: string): string {
  const a = resolve(from).split('/').filter(Boolean)
  const b = resolve(to).split('/').filter(Boolean)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return [...Array<string>(a.length - i).fill('..'), ...b.slice(i)].join('/')
}
export function normalize(path: string): string {
  const out: string[] = []
  for (const p of path.split('/')) {
    if (p === '' || p === '.') continue
    if (p === '..' && out.length && out.at(-1) !== '..') out.pop()
    else if (p !== '..' || !path.startsWith('/')) out.push(p)
  }
  return (path.startsWith('/') ? '/' : '') + out.join('/') || '.'
}
export const join = (...parts: string[]) => normalize(parts.filter(Boolean).join('/'))
export const dirname = (path: string) => {
  const norm = normalize(path).replace(/\/+$/, '')
  return norm.replace(/\/?[^/]*$/, '') || (norm.startsWith('/') ? '/' : '.')
}
export const basename = (path: string) => path.replace(/\/+$/, '').split('/').at(-1)!
export const isAbsolute = (path: string) => path.startsWith('/')
export function resolve(...parts: string[]): string {
  let out = ''
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]
    if (!p) continue
    out = out ? `${p}/${out}` : p
    if (p.startsWith('/')) break
  }
  return normalize(out.startsWith('/') ? out : '/' + out)
}
