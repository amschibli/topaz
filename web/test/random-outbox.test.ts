// @vitest-environment jsdom
import { afterEach, vi } from 'vitest'
import { api, ApiError, type EventFile } from '../src/api.ts'
import { isStuck, keyOf, Outbox } from '../src/calendar/outbox.ts'
import { bad, random } from './dice.ts'

const ics = (title: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART:20270104T090000Z\r\nDTEND:20270104T100000Z\r\nSUMMARY:${title}\r\nEND:VEVENT\r\nEND:VCALENDAR`
const titleOf = (text: string | null | undefined) => (text ? /SUMMARY:(.*)/.exec(text)![1]!.trim() : null)
afterEach(() => { vi.restoreAllMocks(); Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }) })

// One device with a bad connection, and somebody else who changes the same calendar.
random('events with a bad connection', 250, async d => {
  localStorage.clear()
  const server = new Map<string, { etag: string; ics: string }>()
  const log: string[] = []
  /** What somebody else wrote, and the user has not seen. */
  const unseen = new Set<string>()
  let n = 0, trouble = 0.3
  const put = (id: string, text: string) => { server.set(id, { etag: `v${++n}`, ics: text }) }
  const over = (id: string) => { const old = titleOf(server.get(id)?.ics); if (old && unseen.has(old)) bad('overwritten without a word', { id, old, log }) }
  const via = async <T>(what: string, fn: () => T): Promise<T> => {
    if (d.chance(trouble)) { log.push(`  ${what}: ${d.chance(0.3) ? 'server in trouble' : 'offline'}`); throw new ApiError(log.at(-1)!.includes('server') ? 503 : 0, 'no') }
    let r: T
    try { r = fn() } catch (e) { log.push(`  ${what}: ${(e as ApiError).status}`); throw e }
    if (d.chance(trouble / 2)) { log.push(`  ${what}: done, answer lost`); throw new ApiError(0, 'lost') }
    log.push(`  ${what}: done`)
    return r
  }
  const save = (e: { id: string; etag: string | null; ics: string }) => {
    if ((server.get(e.id)?.etag ?? null) !== e.etag) throw new ApiError(409, 'changed')
    over(e.id); put(e.id, e.ics)
    return { etag: d.chance(0.8) ? server.get(e.id)!.etag : null }
  }
  vi.spyOn(api, 'saveEvent').mockImplementation(e => via(`save ${e.id} ${titleOf(e.ics)}`, () => save(e)))
  vi.spyOn(api, 'removeEvent').mockImplementation(e => via(`remove ${e.id}`, () => {
    const there = server.get(e.id)
    if (!there) throw new ApiError(404, 'gone')
    if (there.etag !== e.etag) throw new ApiError(409, 'changed')
    over(e.id); server.delete(e.id)
    return {} as never
  }))
  vi.spyOn(api, 'event').mockImplementation((_, id) => via(`ask ${id}`, () => ({ event: server.has(id) ? { ...server.get(id)! } : null })))
  vi.spyOn(api, 'splitEvent').mockImplementation((old, next) => via(`split ${old.id} ${next.id}`, () => { if (server.get(old.id)?.etag !== old.etag) throw new ApiError(409, 'changed'); save({ id: next.id, etag: null, ics: next.ics }); save(old); return {} as never }))
  const start = () => { const b = new Outbox(); b.open('db'); return b }
  let box = start()
  /** What the user wants. Null if it is deleted. */
  const want = new Map<string, string | null>()
  let known: EventFile[] = []
  const load = async () => {
    const at = Date.now()
    if (d.chance(trouble)) return
    known = [...server].map(([id, e]) => ({ calendar: 'c', id, ...e }))
    box.arrived(at)
    for (const e of box.over(known)) if (!('waiting' in e)) { const title = titleOf(e.ics)!; unseen.delete(title); want.set(e.id, title) }
    for (const id of [...want.keys()]) if (!box.get().some(c => c.id === id) && !known.some(e => e.id === id)) want.delete(id)
  }
  for (const id of ['a', 'b', 'c']) put(id, ics('start-' + id))
  await load()
  const act = async (what: string, fn: () => Promise<void>, wants: [string, string | null][]) => {
    log.push(what)
    const before = wants.map(([id]) => [id, want.get(id)] as const)
    for (const [id, title] of wants) want.set(id, title)
    // An error is shown, and the window stays open.
    try { await fn() } catch (e) { log.push('  refused: ' + (e as Error).message); for (const [id, title] of before) if (title === undefined) want.delete(id); else want.set(id, title) }
  }
  for (let i = 0; i < 25; i++) {
    const shown = box.over(known), op = d.below(10), title = 't' + i
    const e = shown.length ? d.of(shown) : null
    if (op === 0) await act(`add n${i}`, () => box.add('c', 'n' + i, ics(title)), [['n' + i, title]])
    else if (op < 4 && e) await act(`change ${e.id} ${title}`, () => box.change(e, ics(title)), [[e.id, title]])
    else if (op === 4 && e) await act(`delete ${e.id}`, () => box.remove(e), [[e.id, null]])
    else if (op === 5 && e) await act(`split ${e.id} s${i}`, () => box.split(e, ics(title), { id: 's' + i, ics: ics(title + 'b') }), [[e.id, title], ['s' + i, title + 'b']])
    else if (op === 6) { log.push('flush'); await box.flush() }
    else if (op === 7) { log.push('load'); await load() }
    else if (op === 8 && server.size) {
      const id = d.of([...server.keys()])
      log.push(`somebody else: ${id}`)
      if (d.chance(0.3)) server.delete(id); else { put(id, ics('other' + i)); unseen.add('other' + i) }
    } else { log.push('started again'); box = start() }
  }
  trouble = 0
  log.push('good connection')
  for (let i = 0; i < 12; i++) {
    await box.flush()
    for (const c of box.get().filter(isStuck)) {
      if (c.error) bad('refused', { c, log })
      if (!log.includes(`somebody else: ${c.id}`)) bad('nobody else has changed it', { c, log })
      // The window shows what somebody else wrote, and the user decides.
      if (c.other) unseen.delete(titleOf(c.other.ics)!)
      if (d.chance(0.7)) { log.push('keep mine ' + c.id); await box.keepMine(c) }
      else {
        log.push('drop ' + c.id)
        const before = box.get().map(keyOf)
        box.drop(c)
        for (const k of before) if (!box.get().some(x => keyOf(x) === k)) want.delete(k.slice(2))
        want.delete(c.id)
      }
    }
  }
  if (box.waiting) bad('never arrives', { list: box.get(), log })
  for (const [id, title] of want) {
    const there = titleOf(server.get(id)?.ics)
    // Changed or deleted by somebody else since then.
    if (there === title || there && unseen.has(there) || !there && title && log.some(l => l === `somebody else: ${id}`)) continue
    bad('not what the user wanted', { id, title, there, log })
  }
})
