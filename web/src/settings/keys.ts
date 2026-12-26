import { t } from '../i18n.ts'

/** Something the user can do by shortcut or from the command palette. */
export interface Command { id: string; name: string; /** Default shortcut. */ key?: string; run: () => void; /** Only offered if true or missing. */ when?: boolean }

/** "Ctrl+Shift+F" for a key press, where Ctrl also stands for the command key of a Mac. Null for a modifier alone. */
export function comboOf(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string | null {
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'Dead', 'Process', 'Unidentified'].includes(e.key)) return null
  // With Alt, some systems turn letters into other characters. Only then the place of the key counts.
  const key = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+')
}
/** Keys that have a fixed meaning while writing or in the browser. */
const TAKEN = new Set(['S', 'B', 'I', 'Z', 'Y', 'X', 'C', 'V', 'A', 'T', 'W', 'N', 'R', 'L', 'Shift+Z', 'Shift+T', 'Shift+N', 'Shift+W'].map(k => 'Ctrl+' + k))
export function comboProblem(combo: string): string | null {
  if (!/^(Ctrl|Alt)\+/.test(combo) && !/^(Shift\+)?F\d+$/.test(combo)) return t`Use Ctrl or Alt together with another key`
  return TAKEN.has(combo) ? t`${combo} already has a fixed meaning` : null
}
export const keyOf = (c: Command, keys: Record<string, string>) => keys[c.id] ?? c.key ?? ''
/** Gives a command another key and takes that key from any other command. */
export function assign(commands: Command[], keys: Record<string, string>, id: string, combo: string): Record<string, string> {
  const next = { ...keys }
  if (combo) for (const c of commands) if (c.id !== id && keyOf(c, keys) === combo) next[c.id] = ''
  next[id] = combo
  for (const c of commands) if (next[c.id] === (c.key ?? '')) delete next[c.id]
  return next
}
