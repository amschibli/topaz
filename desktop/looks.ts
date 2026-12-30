import { contrast } from '../shared/plugins.ts'

/** How the question of Claude Code looks. The names are those of the colors in web/src/styles.css. */
export const COLORS = ['bg', 'raised', 'line', 'edge', 'text', 'muted', 'accent', 'on-accent', 'code', 'new-bg', 'old-bg'] as const
export type Colors = Record<typeof COLORS[number], string>
export interface Looks { dark: boolean; size: number; colors: Colors }

const LIGHT: Colors = { bg: '#ffffff', raised: '#ffffff', line: '#dcdfe3', edge: '#8b8f8d', text: '#191c1c', muted: '#5d6463', accent: '#2a50a8', 'on-accent': '#ffffff', code: '#f1f1f1', 'new-bg': '#dcf1e4', 'old-bg': '#fbe3de' }
const DARK: Colors = { bg: '#1b1e20', raised: '#212425', line: '#303436', edge: '#6d7375', text: '#e4e8e7', muted: '#9ca4a2', accent: '#98b6f8', 'on-accent': '#10201c', code: '#272a2c', 'new-bg': '#1d3a2a', 'old-bg': '#45231d' }

/** Runs in the page: its colors as #rrggbb, also those that are mixed. */
export const ASK_PAGE = `(() => {
  const root = document.documentElement, dot = document.createElement('i'), pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const dark = getComputedStyle(root).colorScheme === 'dark' || (getComputedStyle(root).colorScheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  const own = { 'new-bg': 'light-dark(#dcf1e4, #1d3a2a)', 'old-bg': 'light-dark(#fbe3de, #45231d)' }, colors = {}
  root.append(dot)
  try {
    for (const name of ${JSON.stringify(COLORS)}) {
      dot.style.color = own[name] ?? 'var(--' + name + ')'
      pen.fillStyle = getComputedStyle(dot).color
      pen.fillRect(0, 0, 1, 1)
      colors[name] = '#' + [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(n => n.toString(16).padStart(2, '0')).join('')
    }
  } finally { dot.remove() }
  return { dark, size: parseFloat(getComputedStyle(root).fontSize), colors }
})()`

/**
 * The page says how it looks, but something in it could lie to make a text invisible.
 * So only plain colors count, and only if one can read everything with them. Otherwise it is the usual light or dark.
 */
export function readLooks(said: unknown): Looks {
  const v = (typeof said === 'object' && said !== null ? said : {}) as { dark?: unknown; size?: unknown; colors?: unknown }
  const dark = v.dark === true
  const size = typeof v.size === 'number' && Number.isFinite(v.size) ? Math.min(22, Math.max(12, v.size)) : 15
  const given = (typeof v.colors === 'object' && v.colors !== null ? v.colors : {}) as Record<string, unknown>
  const usual = { dark, size, colors: dark ? DARK : LIGHT }
  if (!COLORS.every(c => typeof given[c] === 'string' && /^#[0-9a-f]{6}$/i.test(given[c]))) return usual
  const c = Object.fromEntries(COLORS.map(name => [name, given[name]])) as Colors
  const readable = [c.bg, c.raised, c.code, c['new-bg'], c['old-bg']].every(back => contrast(c.text, back) >= 4.5) && contrast(c.accent, c.bg) >= 3 && contrast(c['on-accent'], c.accent) >= 3
  if (!readable) return usual
  // The small text has the warning in it.
  return { dark, size, colors: contrast(c.muted, c.bg) >= 4.5 ? c : { ...c, muted: c.text } }
}
