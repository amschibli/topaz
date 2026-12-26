const LIMIT = 20
const read = (key: string): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }

/** Notes opened lately on this device, the last one first. */
export const recentNotes = (dbName: string) => read('samidian-recent:' + dbName)
export function addRecent(dbName: string, path: string) {
  localStorage.setItem('samidian-recent:' + dbName, JSON.stringify([path, ...recentNotes(dbName).filter(p => p !== path)].slice(0, LIMIT)))
}
export function renameRecent(dbName: string, from: string, to: string) {
  localStorage.setItem('samidian-recent:' + dbName, JSON.stringify([...new Set(recentNotes(dbName).map(p => (p === from ? to : p)))]))
}
