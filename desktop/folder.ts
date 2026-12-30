import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

const canonical = (p: string) => {
  let out: string
  try { out = realpathSync(p) } catch { out = resolve(p) }
  return process.platform === 'darwin' || process.platform === 'win32' ? out.toLowerCase() : out
}

/** Whether `inner` is this folder or somewhere below it. */
const within = (outer: string, inner: string) => { const r = relative(canonical(outer), canonical(inner)); return r === '' || (!/^\.\.(?:[\\/]|$)/.test(r) && !isAbsolute(r)) }

/** Topaz reads everything in the folder of the notes, and the user can delete it there. So it must not be too much, and not its own data. */
export function folderProblem(path: string, home: string, data: string): 'too-much' | 'own-data' | null {
  const real = canonical(path)
  if (within(path, home) || dirname(real) === real) return 'too-much'
  return within(data, path) || within(path, data) ? 'own-data' : null
}
