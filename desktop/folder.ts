import { dirname, isAbsolute, relative, resolve } from 'node:path'

/** Whether `inner` is this folder or somewhere below it. */
const within = (outer: string, inner: string) => { const r = relative(resolve(outer), resolve(inner)); return r === '' || (!/^\.\.(?:[\\/]|$)/.test(r) && !isAbsolute(r)) }

/** Topaz reads everything in the folder of the notes, and the user can delete it there. So it must not be too much, and not its own data. */
export function folderProblem(path: string, home: string, data: string): 'too-much' | 'own-data' | null {
  if (within(path, home) || dirname(resolve(path)) === resolve(path)) return 'too-much'
  return within(data, path) || within(path, data) ? 'own-data' : null
}
