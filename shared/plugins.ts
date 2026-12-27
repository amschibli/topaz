/** What stands at the top of a plugin, and what it may be allowed to do. The server and the page both read it with this. */
export const RIGHTS = ['note:read', 'note:write', 'notes:read', 'notes:write'] as const
export type Right = typeof RIGHTS[number]
/** The colors of a theme. The first ones have to be there. */
export const COLORS = ['bg', 'side', 'raised', 'line', 'edge', 'text', 'muted', 'accent', 'on-accent'] as const
export const MORE_COLORS = ['tint', 'danger', 'code-word', 'code-text', 'code-value', 'code-name', 'code-type'] as const
export type Palette = Record<typeof COLORS[number], string> & Partial<Record<typeof MORE_COLORS[number], string>>
/** With both, it is light or dark like the device. */
export interface PluginTheme { id: string; name: string; light?: Palette; dark?: Palette }

const brightness = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)) as [number, number, number]
  return .2126 * r + .7152 * g + .0722 * b
}
export const contrast = (a: string, b: string) => { const [x, y] = [brightness(a), brightness(b)]; return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Only plain colors, because they go into the styles of the page. And one can read them, so that a theme cannot hide a warning. */
function readPalette(v: unknown, danger: string): Palette | null {
  if (!isRecord(v)) return null
  const known: readonly string[] = [...COLORS, ...MORE_COLORS]
  if (!COLORS.every(c => c in v) || !Object.entries(v).every(([k, c]) => known.includes(k) && typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) return null
  const p = { ...v } as Palette
  const readable = [p.bg, p.side, p.raised].every(back => [p.text, p.muted, p.accent, p.danger ?? danger].every(front => contrast(front, back) >= 3))
  return readable && contrast(p['on-accent'], p.accent) >= 3 && (!p.tint || contrast(p.text, p.tint) >= 3) ? p : null
}
export interface PluginInfo {
  id: string; name: string; version: string; author: string; description: string
  permissions: Right[]
  /** Servers on the internet that it may talk to. */
  hosts: string[]
  themes: PluginTheme[]
}
export const LARGEST = 512 * 1024

// Signs that turn the direction of text around could make a name look like another one.
const clear = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\x00-\x1f\x7f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/.test(v)

/** Reads the block at the top of the file. The messages are translated in the browser. */
export function readPlugin(code: string): PluginInfo {
  const bad = (what: string): never => { throw new Error(what) }
  if (code.length > LARGEST) bad('This plugin is too large')
  const block = /^\uFEFF?\s*\/\*\s*topaz-plugin\s*(\{[\s\S]*?\})\s*\*\//.exec(code)?.[1] ?? bad('This file is not a plugin for Topaz')
  let raw: Record<string, unknown>
  try { raw = JSON.parse(block) as Record<string, unknown> } catch { return bad('The description at the top of the plugin cannot be read') }
  const line = (key: string, max: number, optional = false): string => {
    const v = raw[key]
    if (optional && v === undefined) return ''
    if (!clear(v, max)) return bad(`“${key}” is missing or wrong at the top of the plugin`)
    return v.trim()
  }
  const list = (key: string, max: number, ok: (v: string) => boolean): string[] => {
    const v = raw[key] ?? []
    if (!Array.isArray(v) || v.length > max || !v.every(x => typeof x === 'string' && ok(x))) return bad(`“${key}” is missing or wrong at the top of the plugin`)
    return [...new Set(v as string[])]
  }
  const themes = (): PluginTheme[] => {
    const all = raw.themes ?? []
    if (!Array.isArray(all) || all.length > 20) return bad('“themes” is missing or wrong at the top of the plugin')
    const out = all.map((v: unknown): PluginTheme => {
      if (!isRecord(v) || typeof v.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(v.id) || !clear(v.name, 40) || !(v.light || v.dark)) return bad('“themes” is missing or wrong at the top of the plugin')
      const name = v.name.trim()
      const palette = (p: unknown, danger: string) => readPalette(p, danger) ?? bad(`The colors of the theme “${name}” are missing, wrong or too hard to read`)
      return { id: v.id, name, ...(v.light ? { light: palette(v.light, '#a8321f') } : {}), ...(v.dark ? { dark: palette(v.dark, '#f0907f') } : {}) }
    })
    if (new Set(out.map(x => x.id)).size !== out.length) return bad('“themes” is missing or wrong at the top of the plugin')
    return out
  }
  const id = line('id', 40)
  if (!/^[a-z][a-z0-9-]*$/.test(id)) bad('“id” is missing or wrong at the top of the plugin')
  return {
    id, name: line('name', 40), version: line('version', 20), author: line('author', 60, true), description: line('description', 300, true),
    themes: themes(),
    permissions: list('permissions', 10, v => (RIGHTS as readonly string[]).includes(v)) as Right[],
    // Whole names only: no wildcards, no addresses in the own network, no ports.
    hosts: list('hosts', 10, v => v.length <= 200 && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(v) && !/\.(?:local|internal|lan|home|localhost)$/.test(v)),
  }
}
/** What a new version wants that the user has not allowed yet. */
export const wantsMore = (now: Pick<PluginInfo, 'permissions' | 'hosts'>, then: Pick<PluginInfo, 'permissions' | 'hosts'>) =>
  now.permissions.some(p => !then.permissions.includes(p)) || now.hosts.some(h => !then.hosts.includes(h))
