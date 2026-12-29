/** Paths on Android always have "/". */
export const sep = '/'
export const delimiter = ':'
export const relative = (from: string, to: string) => (to.startsWith(from + '/') ? to.slice(from.length + 1) : to === from ? '' : '../' + basename(to))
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
export const dirname = (path: string) => path.replace(/\/+$/, '').replace(/\/?[^/]*$/, '') || (path.startsWith('/') ? '/' : '.')
export const basename = (path: string) => path.replace(/\/+$/, '').split('/').at(-1)!
export const isAbsolute = (path: string) => path.startsWith('/')
export const resolve = (...parts: string[]) => join('/', ...parts)
