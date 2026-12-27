/** What a plugin can put into its panel. It only describes it: Topaz draws it, and all texts stay plain text. */
export type Block =
  | { kind: 'heading' | 'text'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'progress'; label: string; value: number }
  | { kind: 'note'; path: string; label: string }
  | { kind: 'input' | 'area'; name: string; label: string; value: string }
  | { kind: 'select'; name: string; label: string; value: string; options: string[] }
  | { kind: 'button'; label: string; main: boolean; run: number }

const text = (v: unknown, max = 20_000) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '')
const texts = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).map(x => text(x, 2000)) : [])
/** Takes over what it knows. Anything else is left out. */
export function readBlocks(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 500).flatMap((b): Block[] => {
    if (typeof b === 'string') return [{ kind: 'text', text: text(b) }]
    if (!b || typeof b !== 'object') return []
    const label = text(b.label, 200)
    if ('heading' in b) return [{ kind: 'heading', text: text(b.heading, 200) }]
    if ('text' in b) return [{ kind: 'text', text: text(b.text) }]
    if ('list' in b) return [{ kind: 'list', items: texts(b.list, 1000) }]
    if ('table' in b) return [{ kind: 'table', head: texts(b.head, 20), rows: (Array.isArray(b.table) ? b.table.slice(0, 1000) : []).map((r: unknown) => texts(r, 20)) }]
    if ('progress' in b) return [{ kind: 'progress', label, value: Math.max(0, Math.min(1, Number(b.progress) || 0)) }]
    if ('note' in b) return [{ kind: 'note', path: text(b.note, 2000), label: label || text(b.note, 2000) }]
    if ('input' in b) return [{ kind: b.large === true ? 'area' : 'input', name: text(b.input, 100), label: label || text(b.input, 100), value: text(b.value) }]
    if ('select' in b) return [{ kind: 'select', name: text(b.select, 100), label: label || text(b.select, 100), value: text(b.value, 2000), options: texts(b.options, 200) }]
    if ('button' in b && Number.isInteger(b.run)) return [{ kind: 'button', label: text(b.button, 100), main: b.main === true, run: b.run as number }]
    return []
  })
}
