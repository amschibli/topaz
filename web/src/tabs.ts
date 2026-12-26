/** The notes and PDF files that are open next to each other on a PC. Kept on the device, so everything is there again after a restart. */
export interface Tabs {
  tabs: string[]
  /** The one that was used last. The address decides whether it is shown, or a page like the calendar. */
  active: string | null
  /** What is in the other half of the window, and in which half. */
  other: string | null
  side: 'left' | 'right'
  /** How much of the width the left half gets, in percent. */
  share: number
}
export const NO_TABS: Tabs = { tabs: [], active: null, other: null, side: 'right', share: 50 }
const flip = (s: Tabs['side']) => (s === 'left' ? 'right' : 'left')
const after = (tabs: string[], mark: string | null, path: string) => { const i = mark === null ? -1 : tabs.indexOf(mark); return i < 0 ? [...tabs, path] : [...tabs.slice(0, i + 1), path, ...tabs.slice(i + 1)] }

/** Shows a note. It takes the place of the one that was open, except in a new tab. What is open already only comes to the front. */
export function visit(o: Tabs, path: string, newTab = false): Tabs {
  if (path === o.active && o.tabs.includes(path)) return o
  if (path === o.other) return { ...o, tabs: o.tabs.includes(path) ? o.tabs : [...o.tabs, path], active: path, other: o.active, side: flip(o.side) }
  if (o.tabs.includes(path)) return { ...o, active: path }
  const at = o.active === null ? -1 : o.tabs.indexOf(o.active)
  return { ...o, active: path, tabs: newTab || at < 0 ? after(o.tabs, o.active, path) : o.tabs.map((t, i) => (i === at ? path : t)) }
}
/** Shows a note in the other half. The one that was open stays where it is. */
export function beside(o: Tabs, path: string): Tabs {
  if (path === o.active || o.active === null) return visit(o, path)
  if (path === o.other) return visit(o, path)
  const tabs = o.tabs.includes(path) ? o.tabs : after(o.tabs, o.active, path)
  return { ...o, tabs, active: path, other: o.active, side: o.other === null ? 'left' : flip(o.side) }
}
/** Ends the two halves. The note goes from the window, but keeps its tab. */
export function unsplit(o: Tabs, path: string): Tabs {
  if (o.other === null) return o
  return path === o.active ? { ...o, active: o.other, other: null, side: flip(o.side) } : { ...o, other: null }
}
export function close(o: Tabs, path: string): Tabs {
  const at = o.tabs.indexOf(path)
  const tabs = o.tabs.filter(t => t !== path)
  if (path === o.other) return { ...o, tabs, other: null }
  if (path !== o.active) return { ...o, tabs }
  if (o.other !== null) return { ...unsplit(o, path), tabs }
  return { ...o, tabs, active: tabs[at] ?? tabs[at - 1] ?? null }
}
export const renamed = (o: Tabs, from: string, to: string): Tabs => {
  const name = <T extends string | null>(p: T) => (p === from ? to : p)
  return { ...o, tabs: o.tabs.map(name), active: name(o.active), other: name(o.other) }
}
/** Moves a tab to the place of another one. */
export function moved(o: Tabs, path: string, to: string): Tabs {
  const [a, b] = [o.tabs.indexOf(path), o.tabs.indexOf(to)]
  if (a < 0 || b < 0 || a === b) return o
  const tabs = o.tabs.filter(t => t !== path)
  return { ...o, tabs: [...tabs.slice(0, b), path, ...tabs.slice(b)] }
}
/** Drops what is gone. Returns the same object if everything is still there. */
export function existing(o: Tabs, has: (path: string) => boolean): Tabs {
  if (o.tabs.every(has) && (o.other === null || has(o.other)) && (o.active === null || has(o.active))) return o
  return [...new Set([...o.tabs, o.other, o.active])].filter(p => p !== null && !has(p)).reduce((x, p) => close(x, p!), o)
}

const KEY = 'samidian-tabs:'
const clean = (raw: string | null): Tabs | null => {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Tabs> | null
    if (!o || !Array.isArray(o.tabs) || !o.tabs.every(t => typeof t === 'string')) return null
    const known = (p: unknown) => (typeof p === 'string' && o.tabs!.includes(p) ? p : null)
    const [active, other] = [known(o.active), known(o.other)]
    return { tabs: [...new Set(o.tabs)], active, other: active === null || other === active ? null : other, side: o.side === 'left' ? 'left' : 'right', share: Number(o.share) >= 20 && Number(o.share) <= 80 ? Number(o.share) : 50 }
  } catch { return null }
}
/** Each window has its own tabs. A new window starts with those of the last one. */
export const readTabs = (dbName: string): Tabs => clean(sessionStorage.getItem(KEY + dbName)) ?? clean(localStorage.getItem(KEY + dbName)) ?? NO_TABS
export function keepTabs(dbName: string, o: Tabs) {
  try { for (const store of [sessionStorage, localStorage]) store.setItem(KEY + dbName, JSON.stringify(o)) } catch { /* no space; only the tabs are lost */ }
}
