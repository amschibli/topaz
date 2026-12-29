import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalVault } from '../../server/src/localVault.ts'
import type { Entry } from '../../server/src/webdav.ts'
import { zipVault } from '../../server/src/zip.ts'
import { readQuick } from '../src/calendar/quick.ts'
import { readZip } from '../src/restore.ts'
import { beside, close, existing, moved, NO_TABS, renamed, unsplit, visit, type Tabs } from '../src/tabs.ts'
import { bad, random } from './dice.ts'

random('all notes as a ZIP file and back', 25, async d => {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  try {
    const vault = new LocalVault('local://1/', dir), want = new Map<string, string>()
    for (let i = d.below(12); i >= 0; i--) {
      const path = d.of(['', 'A/', 'Ü b/c/', "D'e & f/"]) + d.of(['Notiz', 'ä 😀', 'x (1)', '100%', 'a#b', 'è']) + i + d.of(['.md', '.png', '.canvas'])
      const text = d.of(['', 'ä\r\nö\n', '\uFEFFmit BOM', 'x'.repeat(d.below(200_000)), '😀'.repeat(50)])
      if (path.includes('/')) await vault.mkdirs(path.split('/').slice(0, -1).join('/'))
      await vault.write(path, Buffer.from(text), null)
      want.set(path, text)
    }
    const entries = [...want].map(([path, text]) => ({ path, size: Buffer.byteLength(text) })) as Entry[]
    const parts: Uint8Array[] = []
    for await (const p of zipVault(vault, entries)) parts.push(p)
    const { files } = await readZip(new File(parts as BlobPart[], 'x.zip'))
    if (files.length !== want.size) bad('files', { want: [...want.keys()], got: files.map(f => f.path) })
    for (const f of files) if (Buffer.from(await f.file.arrayBuffer()).toString() !== want.get(f.path)) bad('content', f.path)
  } finally { rmSync(dir, { recursive: true }) }
})

random('tabs', 400, d => {
  const N = ['a', 'b', 'c', 'd', 'e']
  let o: Tabs = NO_TABS
  const log: string[] = []
  for (let i = 0; i < 25; i++) {
    const p = d.of(N), q = d.of(N), op = d.below(7)
    log.push(`${['visit', 'new tab', 'beside', 'unsplit', 'close', 'renamed', 'moved'][op]} ${p} ${q}`)
    o = op === 0 ? visit(o, p) : op === 1 ? visit(o, p, true) : op === 2 ? beside(o, p) : op === 3 ? unsplit(o, p) : op === 4 ? close(o, p) : op === 5 ? renamed(o, p, 'n' + i) : moved(o, p, q)
    const wrong = new Set(o.tabs).size !== o.tabs.length || (o.active !== null && !o.tabs.includes(o.active)) || (o.active === null && o.tabs.length > 0) || (o.other !== null && (!o.tabs.includes(o.other) || o.other === o.active))
    if (wrong) bad('tabs', { log, o })
    if (op === 4 && o.tabs.includes(p)) bad('not closed', { log, o })
  }
  const left = existing(o, p => p === 'a')
  if (left.tabs.some(x => x !== 'a') || (left.active && left.active !== 'a')) bad('gone notes', left)
})

random('quick entries', 2000, d => {
  const W = ['morgen', 'heute', 'übermorgen', 'Montag', 'am 3.4.', '31.2.', '29.2.', '3.4.2027', 'um 14 Uhr', '14:30', '14-16 Uhr', 'halb 8', 'von 22 bis 2 Uhr', '25:00', '14:75', 'jeden Tag', 'jede Woche', 'every Monday', 'tomorrow', 'at 3pm', '3pm-5pm', 'in 2 Wochen', 'in drei Tagen', 'abends', 'Zahnarzt', 'Test 5', 'in Bern', '@ Aula', '2027-02-31', '2027-03-01', 'bis Freitag', '3.-5.4.', 'Raum 12.3', '24 Uhr', '0 Uhr', '1h', '90 min', 'für 2 Stunden', 'nächsten Montag', '00:00', '😀', '-', '.', '1.1.1']
  const line = Array.from({ length: 1 + d.below(5) }, () => d.of(W)).join(' ')
  const now = new Date(2027, d.below(12), 1 + d.below(28), d.below(24), d.below(60))
  const r = readQuick(line, now, 60, d.chance(0.3))
  const ok = (s: string) => /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) === s.slice(0, 10)
  if (/undefined|NaN/.test(JSON.stringify(r))) bad('nonsense', { line, r })
  for (const s of [r.start, r.end]) if (s !== undefined && !ok(s)) bad('no such day', { line, r })
  if (r.start && r.end && (r.allDay ? r.end < r.start : r.end < r.start)) bad('ends before it starts', { line, now: now.toString(), r })
  if (r.start && r.allDay !== undefined && r.allDay !== (r.start.length === 10)) bad('all day or not', { line, r })
})
