/** What stands at the top of a plugin, and what it may be allowed to do. The server and the page both read it with this. */
export const RIGHTS = ['note:read', 'note:write', 'notes:read', 'notes:write'] as const
export type Right = typeof RIGHTS[number]
export interface PluginInfo {
  id: string; name: string; version: string; author: string; description: string
  permissions: Right[]
  /** Servers on the internet that it may talk to. */
  hosts: string[]
}
export const LARGEST = 512 * 1024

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
    // Signs that turn the direction of text around could make a name look like another one.
    if (typeof v !== 'string' || !v.trim() || v.length > max || /[\x00-\x1f\x7f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/.test(v)) return bad(`“${key}” is missing or wrong at the top of the plugin`)
    return v.trim()
  }
  const list = (key: string, max: number, ok: (v: string) => boolean): string[] => {
    const v = raw[key] ?? []
    if (!Array.isArray(v) || v.length > max || !v.every(x => typeof x === 'string' && ok(x))) return bad(`“${key}” is missing or wrong at the top of the plugin`)
    return [...new Set(v as string[])]
  }
  const id = line('id', 40)
  if (!/^[a-z][a-z0-9-]*$/.test(id)) bad('“id” is missing or wrong at the top of the plugin')
  return {
    id, name: line('name', 40), version: line('version', 20), author: line('author', 60, true), description: line('description', 300, true),
    permissions: list('permissions', 10, v => (RIGHTS as readonly string[]).includes(v)) as Right[],
    // Whole names only: no wildcards, no addresses in the own network, no ports.
    hosts: list('hosts', 10, v => v.length <= 200 && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(v) && !/\.(?:local|internal|lan|home|localhost)$/.test(v)),
  }
}
/** What a new version wants that the user has not allowed yet. */
export const wantsMore = (now: Pick<PluginInfo, 'permissions' | 'hosts'>, then: Pick<PluginInfo, 'permissions' | 'hosts'>) =>
  now.permissions.some(p => !then.permissions.includes(p)) || now.hosts.some(h => !then.hosts.includes(h))
