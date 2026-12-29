export interface WikiLink {
  from: number
  to: number
  /** Position of the target text, for rewriting it. */
  targetFrom: number
  targetTo: number
  target: string
  heading: string
  alias: string
}

// Code comes first, so links inside it are swallowed and ignored.
export const CODE_AND_LINKS = /(?:^|\n)[ \t]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n[ \t]*\1[`~]*[ \t\r]*(?=\n|$)|$)|$)|(`+)(?!`)[^\n]*?[^`\n]\2(?!`)|(!?\[\[)([^[\]\n|#]*)(#[^[\]\n|]*)?(\|[^[\]\n]*)?\]\]/g

export function findWikilinks(text: string): WikiLink[] {
  const out: WikiLink[] = []
  for (const m of text.matchAll(CODE_AND_LINKS)) {
    if (m[3] === undefined) continue
    // Inside tables the separator is written "\|".
    const strip = (s: string) => (m[6] && s.endsWith('\\') ? s.slice(0, -1) : s)
    const heading = m[5] ? strip(m[5]).slice(1).trim() : ''
    const target = m[5] ? m[4]! : strip(m[4]!)
    if (!target.trim() && !heading) continue
    const targetFrom = m.index + m[3].length
    out.push({
      from: m.index, to: m.index + m[0].length,
      targetFrom, targetTo: targetFrom + target.length,
      target: target.trim(), heading, alias: m[6]?.slice(1).trim() ?? '',
    })
  }
  return out
}

const ATTACHMENT = /\.(png|jpe?g|gif|svg|webp|avif|bmp|pdf|mp[34]|m4a|wav|og[ga]|opus|flac|webm|mov|canvas|base|excalidraw|docx?|xlsx?|pptx?|od[tsp]|csv|txt|zip|epub)$/i
export const isAttachment = (target: string) => ATTACHMENT.test(target)

/** How a file can be shown inside a note, or null. */
export function mediaKind(path: string): 'image' | 'audio' | 'video' | null {
  if (/\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i.test(path)) return 'image'
  if (/\.(mp3|m4a|wav|ogg|oga|opus|flac)$/i.test(path)) return 'audio'
  // Recordings, of Topaz and of Obsidian.
  if (/(^|\/)Recording \d{14}( \d+)?\.webm$/i.test(path)) return 'audio'
  return /\.(mp4|webm|mov)$/i.test(path) ? 'video' : null
}

/** Files that have their own page in the app, as notes do. */
export const isPdf = (path: string) => /\.pdf$/i.test(path)
export const isSlides = (path: string) => /\.pptx$/i.test(path)
export const isOffice = (path: string) => /\.(docx|pptx)$/i.test(path)
export const isDocument = (path: string) => isPdf(path) || isOffice(path)
/** Tables and canvases of Obsidian. */
export const isBase = (path: string) => /\.base$/i.test(path)
export const isCanvas = (path: string) => /\.canvas$/i.test(path)
/** Everything that opens inside the app without being a note. */
export const isPage = (path: string) => isDocument(path) || isBase(path) || isCanvas(path)
/** The address of a note within the app. */
/** What an office program in Nextcloud can change. Topaz itself shows some of them. */
export const isEditable = (path: string) => /\.(?:docx?|xlsx?|pptx?|od[tsp]|rtf|csv)$/i.test(path)
/** Leads to the file in Nextcloud. The server of Topaz looks up where that is. */
export const nextcloudLink = (path: string) => '/api/nextcloud?path=' + encodeURIComponent(path)
export const hashOf = (path: string) => '#/' + path.split('/').map(encodeURIComponent).join('/')
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
export const folderOf = (path: string) => path.split('/').slice(0, -1).join('/')
const key = (s: string) => s.replace(/\.md$/i, '').normalize('NFC').toLowerCase()

/** Finds the note a link means. Like Obsidian: by name anywhere in the vault, or by (partial) path. */
export class LinkIndex {
  #byName = new Map<string, string[]>()
  #byAlias = new Map<string, string[]>()
  constructor(paths: Iterable<string>, aliases: Iterable<[alias: string, path: string]> = []) {
    for (const [alias, path] of aliases) {
      const list = this.#byAlias.get(key(alias))
      if (list) list.push(path)
      else this.#byAlias.set(key(alias), [path])
    }
    for (const p of paths) {
      const k = key(nameOf(p))
      const list = this.#byName.get(k)
      if (list) list.push(p)
      else this.#byName.set(k, [p])
    }
  }
  resolve(target: string, source: string): string | null {
    if (!target) return source
    const t = key(target.replace(/^\/+/, ''))
    let found = (this.#byName.get(t.split('/').at(-1)!) ?? []).filter(p => key(p) === t || key(p).endsWith('/' + t))
    // A real name always wins over another note's alias.
    if (!found.length) found = [...this.#byAlias.get(t) ?? []]
    const rank = (p: string) => (key(p) === t ? 0 : folderOf(p) === folderOf(source) ? 1 : 2)
    return found.sort((a, b) => rank(a) - rank(b) || a.split('/').length - b.split('/').length || a.localeCompare(b))[0] ?? null
  }
  /** Shortest link text that leads to `path`. */
  linkText(path: string, source: string): string {
    const name = nameOf(path)
    return this.resolve(name, source) === path ? name : path.replace(/\.md$/i, '')
  }
}

/** Links to notes and files as in "[text](folder/file.png)", with the position of the path. Those to the internet are left out. */
export function findPathLinks(text: string): { from: number; to: number; target: string; bare: boolean }[] {
  if (!text.includes('](')) return []
  const code = [...text.matchAll(CODE_AND_LINKS)].filter(m => m[3] === undefined).map(m => [m.index, m.index + m[0].length] as const)
  const out = []
  // Names may have brackets, such as "Copy (1).pdf".
  for (const m of text.matchAll(/\]\((?:(<)([^<>\n]+?)(?=#[^<>\n]*>|>)|()((?:[^()<>\n]|\([^()<>\n]*\))+?)(?=#[^()<>\n]*\)|\)|[ \t]+["']))/g)) {
    const angle = !!m[1]
    const path = (m[2] ?? m[4])!
    const from = m.index + 2 + (angle ? 1 : 0)
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(path) || code.some(([x, y]) => from > x && from < y)) continue
    try { out.push({ from, to: from + path.length, target: angle ? path : decodeURIComponent(path), bare: !angle }) } catch { /* broken % escape */ }
  }
  return out
}
/** Follows a path that starts at the folder of a note, such as "../img/a.png". Null if it does not start with a dot. */
export function fromHere(target: string, source: string): string | null {
  if (!/^\.\.?\//.test(target)) return null
  const parts = folderOf(source).split('/').filter(Boolean)
  for (const p of target.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p) }
  return parts.join('/')
}
export function pathFrom(source: string, path: string): string {
  const [here, there] = [folderOf(source).split('/').filter(Boolean), path.split('/')]
  let same = 0
  while (same < here.length && same < there.length - 1 && here[same] === there[same]) same++
  return (here.length > same ? '../'.repeat(here.length - same) : './') + there.slice(same).join('/')
}

/**
 * Changes needed so that every link still means the same note or file after some of them moved.
 * The answer has the new texts by the new paths.
 */
export function relink(notes: Iterable<{ path: string; text: string }>, moves: ReadonlyMap<string, string>, files: Iterable<string> = []): Map<string, string> {
  const [all, names] = [[...notes], [...files]]
  const now = (path: string) => moves.get(path) ?? path
  const index = (paths: string[]) => ({ has: new Set(paths), find: new LinkIndex(paths) })
  const before = { notes: index(all.map(n => n.path)), files: index(names) }
  const after = { notes: index(all.map(n => now(n.path))), files: index(names.map(now)) }
  const changed = new Map<string, string>()
  for (const n of all) {
    const source = now(n.path)
    const edits: { from: number; to: number; text: string }[] = []
    for (const l of findWikilinks(n.text)) {
      if (!l.target) continue
      const kind = isAttachment(l.target) ? 'files' : 'notes'
      const old = before[kind].find.resolve(l.target, n.path)
      if (!old || after[kind].find.resolve(l.target, source) === now(old)) continue
      edits.push({ from: l.targetFrom, to: l.targetTo, text: after[kind].find.linkText(now(old), source) })
    }
    for (const l of findPathLinks(n.text)) {
      const kind = /\.md$/i.test(l.target) ? 'notes' : 'files'
      const follow = (where: typeof before, from: string) => {
        const exact = fromHere(l.target, from)
        return exact !== null && where[kind].has.has(exact) ? exact : where[kind].find.resolve(l.target.replace(/^(\.\.?\/)+/, ''), from)
      }
      const old = follow(before, n.path)
      if (!old || follow(after, source) === now(old)) continue
      const path = l.target.startsWith('.') ? pathFrom(source, now(old)) : now(old)
      edits.push({ from: l.from, to: l.to, text: l.bare ? path.replace(/[ %()<>]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()) : path })
    }
    let text = n.text
    for (const e of edits.sort((x, y) => y.from - x.from)) text = text.slice(0, e.from) + e.text + text.slice(e.to)
    if (text !== n.text) changed.set(source, text)
  }
  return changed
}

/** The files that a note shows in its text, by the name it uses for them. `files` is all there is in the vault. */
export function embeddedFiles(text: string, source: string, files: Iterable<string>): Map<string, string> {
  const paths = new Set(files)
  let index: LinkIndex | undefined
  const out = new Map<string, string>()
  const targets = [
    ...findWikilinks(text).filter(l => text[l.from] === '!').map(l => l.target),
    ...findPathLinks(text).filter(l => /!\[[^[\]\n]*\]\(<?$/.test(text.slice(text.lastIndexOf('\n', l.from - 1) + 1, l.from))).map(l => l.target),
  ].filter(isAttachment)
  for (const target of new Set(targets)) {
    const exact = fromHere(target, source)
    const path = exact !== null && paths.has(exact) ? exact : (index ??= new LinkIndex(paths)).resolve(target.replace(/^(\.\.?\/)+/, ''), source)
    if (path) out.set(target, path)
  }
  return out
}
