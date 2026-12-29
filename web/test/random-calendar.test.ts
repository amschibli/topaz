import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalVault } from '../../server/src/localVault.ts'
import { OwnCalendar, OWN } from '../../server/src/ownCalendar.ts'
import { addDays, createEvent, expand, formOf, isFirst, removeEvent, splitEvent, timeKey, updateEvent, type EventForm, type Occurrence } from '../src/calendar/events.ts'
import { bad, random, type Dice as D } from './dice.ts'

const TEXT = ['Kurs', 'Zahnarzt, 2. Stock; "neu"', 'Ä 😀 \\n roh', 'a'.repeat(90), 'BEGIN:VEVENT', 'x:y', '\\', 'END:VCALENDAR']
const pad = (n: number) => String(n).padStart(2, '0')
const formFor = (d: D): EventForm => {
  const day = addDays('2026-01-01', d.below(500)); const allDay = d.chance(0.3)
  const day2 = d.chance(0.8) ? day : addDays(day, 1 + d.below(3))
  const h = d.below(23), m = d.of([0, 30, 59])
  const start = `${day}T${pad(h)}:${pad(m)}`
  const e = day2 > day ? `${day2}T${pad(d.below(24))}:00` : `${day}T${pad(h + 1)}:${pad(m)}`
  const repeat = d.of(['none', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const)
  return { title: d.of(TEXT), location: d.chance(0.5) ? d.of(TEXT) : '', description: d.chance(0.3) ? 'eins\nzwei, drei; vier\n\nEND:VEVENT' : '', allDay, start: allDay ? day : start, end: allDay ? day2 : e, repeat, until: repeat !== 'none' && d.chance(0.4) ? addDays(day, 10 + d.below(60)) : '' }
}
const F = (ics: string) => ({ calendar: 'c', id: 'e', etag: '1', ics })
const A = new Date(2025, 11, 1), Z = new Date(2028, 0, 1)
const show = (o: Occurrence) => `${o.allDay ? o.firstDay + '..' + o.lastDay : timeKey(o.start) + '>' + timeKey(o.end)} ${o.title}|${o.location}|${o.description}`
const all = (ics: string) => expand(F(ics), A, Z)
for (const TZ of ['Europe/Zurich', 'America/New_York', 'UTC', 'Australia/Lord_Howe', 'Asia/Kolkata']) random('calendar ' + TZ, 40, d => {
  process.env.TZ = TZ
  const f = formFor(d)
  // Clock times that do not exist are moved by the calendar itself.
  const real = (s: string) => s.length === 10 || timeKey(new Date(s)) === s
  if (!real(f.start) || !real(f.end)) return
  const ics = createEvent(f, 'uid1')
  const list = all(ics)
  if (!list.length) bad('none', { f, ics })
  const o0 = list[0]!; const b0 = formOf(o0)
  for (const k of ['title', 'location', 'description', 'allDay', 'start', 'end', 'repeat', 'until'] as const) if (b0[k] !== f[k]) bad('round ' + k, { want: f[k], got: b0[k], f, ics })
  let now = ics
  for (let i = 0; i < 4; i++) {
    const cur = all(now); if (!cur.length) break
    const o = d.of(cur.slice(0, 30)); const before = formOf(o); const ex = cur.map(show)
    const op = d.below(5)
    if (op === 0) { // remove one
      const next = removeEvent(o, 'one'); const want = ex.filter((_, j) => cur[j] !== o)
      const got = next === null ? [] : all(next).map(show)
      if (o.repeats && got.sort().join('\n') !== want.sort().join('\n')) { bad('remove one', { o: show(o), original: o.original, now, next, missing: want.filter(x => !got.includes(x)).slice(0, 3), extra: got.filter(x => !want.includes(x)).slice(0, 3) }); break }
      if (next === null) break
      now = next
    } else if (op === 1 && o.repeats) { // change one
      const nf = { ...before, title: 'Neu' + i, ...(d.chance(0.5) && !before.allDay ? { start: addDays(before.start.slice(0, 10), 1) + 'T12:00', end: addDays(before.start.slice(0, 10), 1) + 'T13:00' } : {}) }
      const next = updateEvent(o, before, nf, 'one'); const got = all(next).map(show)
      const want = [...ex.filter((_, j) => cur[j] !== o), `${nf.allDay ? nf.start + '..' + nf.end : nf.start + '>' + nf.end} ${nf.title}|${nf.location}|${nf.description}`]
      if (got.sort().join('\n') !== want.sort().join('\n')) { bad('change one', { o: show(o), original: o.original, nf, now, next, missing: want.filter(x => !got.includes(x)).slice(0, 3), extra: got.filter(x => !want.includes(x)).slice(0, 3) }); break }
      now = next
    } else if (op === 2 && o.repeats && !isFirst(o)) { // split without a change
      const { old, next } = splitEvent(o, before, before, 'uid2'); const got = [...all(old), ...all(next)].map(show)
      if (got.sort().join('\n') !== [...ex].sort().join('\n')) { bad('split', { o: show(o), original: o.original, now, old, next, missing: ex.filter(x => !got.includes(x)).slice(0, 3), extra: got.filter(x => !ex.includes(x)).slice(0, 3) }); break }
      now = d.chance(0.5) ? old : next
    } else if (op === 3) { // title for all
      const next = updateEvent(o, before, { ...before, title: 'Alle' + i }, 'all'); const got = all(next)
      if (got.length !== cur.length || got.map(x => x.start.getTime()).join() !== cur.map(x => x.start.getTime()).join()) { bad('title all', { now, next }); break }
      now = next
    } else if (op === 4 && !before.allDay) { // move all by half an hour, and back
      const t = (s: string, m: number) => { const x = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16) + m)); return x.toISOString().slice(0, 16) }
      const nf = { ...before, start: t(before.start, 30), end: t(before.end, 30) }
      if (!real(nf.start) || !real(nf.end) || nf.start.slice(0, 10) !== before.start.slice(0, 10)) continue
      const next = updateEvent(o, before, nf, 'all'); const got = all(next)
      if (got.length !== cur.length) { bad('move all count', { o: show(o), now, next, a: cur.length, b: got.length }); break }
      const hit = got.find(x => timeKey(x.start) === nf.start); if (!hit || timeKey(hit.end) !== nf.end) { bad('move all place', { o: show(o), nf, now, next, got: got.slice(0, 4).map(show) }); break }
      now = next
    }
  }
})
random('own calendar file', 25, async (d, seed) => {
  process.env.TZ = 'Europe/Zurich'
  const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const cal = new OwnCalendar(new LocalVault('local://1/', dir)); const want = new Map<string, string>()
  const file = join(dir, 'Topaz-Calendar.ics')
  try {
    if (d.chance(0.3)) writeFileSync(file, 'BEGIN:VCALENDAR\nVERSION:2.0\nX-WR-CALNAME:Alt\nBEGIN:VTIMEZONE\nTZID:Europe/Berlin\nBEGIN:STANDARD\nDTSTART:19701025T030000\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0100\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\nEND:STANDARD\nEND:VTIMEZONE\nBEGIN:VEVENT\nUID:fremd ding/1\nDTSTART;TZID=Europe/Berlin:20260301T100000\nSUMMARY:Fremd\nEND:VEVENT\nBEGIN:VTODO\nUID:t\nSUMMARY:todo\nEND:VTODO\nEND:VCALENDAR')
    const foreign = existsSync(file)
    for (let i = 0; i < 12; i++) {
      const { events } = await cal.load(A, Z)
      const mine = events.filter(e => want.has(e.id))
      if (mine.length !== want.size) { bad('own lost', { have: mine.map(e => e.id), want: [...want.keys()] }); break }
      for (const e of mine) { const s = expand(e, A, Z).slice(0, 5).map(show).join('\n'); if (s !== want.get(e.id)) { bad('own text', { s, want: want.get(e.id) }) } }
      const op = d.below(4)
      if (op < 2 || !mine.length) { const f = formFor(d); const uid = `${seed}-${i}@topaz`; const ics = createEvent(f, uid); await cal.write(OWN, uid + '.ics', ics, null); const l = all(ics).slice(0, 5).map(show); if (l.length) want.set(uid + '.ics', l.join('\n')) }
      else if (op === 2) { const e = d.of(mine), o = expand(e, A, Z)[0]!, b = formOf(o); const ics = updateEvent(o, b, { ...b, title: 'Geändert ' + i }, 'all'); await cal.write(OWN, e.id, ics, e.etag); want.set(e.id, all(ics).slice(0, 5).map(show).join('\n')) }
      else { const e = d.of(mine); await cal.remove(OWN, e.id, e.etag); want.delete(e.id) }
      const t = readFileSync(file, 'utf8'); if (foreign && (!t.includes('SUMMARY:Fremd') || !t.includes('SUMMARY:todo') || !t.includes('X-WR-CALNAME:Alt'))) { bad('own foreign', t.slice(0, 500)); break }
    }
  } finally { rmSync(dir, { recursive: true }) }
})
