export class PathError extends Error {}

/** Validates a vault-relative path. Hidden folders (.obsidian, .trash) are off limits, except for something that must not show up among the notes. */
export function checkPath(path: unknown, hidden = false): string {
  if (typeof path !== 'string' || path === '' || path.length > 2000) throw new PathError('Invalid path')
  for (const seg of path.split('/')) {
    if (seg === '' || (hidden ? /^\.{1,2}$/.test(seg) : seg.startsWith('.')) || /[\\\x00-\x1f]/.test(seg)) throw new PathError('Invalid path')
  }
  return path
}

export function checkNotePath(path: unknown): string {
  const p = checkPath(path)
  if (!/\.md$/i.test(p)) throw new PathError('Only .md notes can be edited')
  return p
}

/** "a/Note.md" -> "a/Note (conflict 2026-12-25 15.30.12).md" */
export function conflictPath(path: string, now: Date, n = 1): string {
  const stamp = now.toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '.')
  return path.replace(/\.md$/i, ext => ` (conflict ${stamp}${n > 1 ? ` ${n}` : ''})${ext}`)
}
