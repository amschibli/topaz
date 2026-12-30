/**
 * Calendars that are published under a link, as Outlook, Microsoft 365, Google and many schools do. They can only be read.
 * Whoever knows the link can read the calendar, so it is kept like a password and never sent to the browser.
 */
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { CalendarError, checkName, type EventFile } from './caldav.ts'
import type { Loaded } from './calendarAccounts.ts'

export interface CalendarLink { id: number; name: string; url: string }

const TIMEOUT = 15_000
/** A school year of a whole school has a few megabytes. */
const MAX = 15 * 1024 * 1024
/** Outlook itself only updates its links every few hours. */
const FRESH_MS = 10 * 60_000
/** After an error, so that a server that is down is not asked for every view. */
const RETRY_MS = 60_000
const DAY = 86_400_000

const COLORS = ['#2563eb', '#b45309', '#7c3aed', '#0f766e', '#be185d', '#4d7c0f']

/** The link as it was copied. What follows the "?" is often the key, so it stays. */
export function linkUrl(typed: string): URL {
  let u: URL
  try { u = new URL(typed.trim().replace(/^webcals?:\/\//i, 'https://')) } catch { throw new CalendarError('The address is not a valid URL') }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname) throw new CalendarError('The address must be a plain http(s) URL')
  u.hash = ''
  return u
}

const inside = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) inside.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 96], ['::ffff:0:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) inside.addSubnet(net, bits, 'ipv6')
/** Whether an address belongs to this computer or its own network. */
export const isInside = (address: string) => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1]
  if (v4) return inside.check(v4, 'ipv4')
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address)
  if (hex) {
    const [hi, lo] = [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16)]
    return inside.check(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`, 'ipv4')
  }
  return isIP(address) === 0 || inside.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
}
/** Links often lead to another address. The owner of a link must not be able to send Topaz to the devices next to it that way. */
async function mayFollow(from: URL, to: URL): Promise<boolean> {
  if (to.origin === from.origin) return true
  if (to.protocol !== 'https:' || to.username || to.password) return false
  try { return (await lookup(to.hostname.replace(/^\[|\]$/g, ''), { all: true })).every(a => !isInside(a.address)) } catch { return false }
}

/** Fetches a cross-origin HTTPS redirect while validating the resolved IP at connect time (defeating DNS rebinding). */
function fetchOutsideHttps(url: URL, signal: AbortSignal): Promise<{ status: number; location: string | null; body: AsyncIterable<Uint8Array>; cancel: () => void }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, {
      method: 'GET',
      signal,
      headers: { Accept: 'text/calendar, */*;q=0.5' },
      lookup: (host, opts, cb) => {
        void lookup(host, { all: true }).then(list => {
          const first = list[0]
          if (!first || list.some(a => isInside(a.address))) return cb(new CalendarError('The link leads to an address that is not allowed'), '', 4)
          if (opts && typeof opts === 'object' && opts.all) (cb as unknown as (e: null, a: typeof list) => void)(null, list)
          else cb(null, first.address, first.family)
        }, e => cb(e as NodeJS.ErrnoException, '', 4))
      },
    }, res => {
      const loc = res.headers.location
      resolve({ status: res.statusCode ?? 0, location: Array.isArray(loc) ? loc[0] ?? null : loc ?? null, body: res, cancel: () => res.destroy() })
    })
    req.on('error', reject)
    req.end()
  })
}

async function load(link: URL, only: string | undefined): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT)
  let at = link
  let crossOrigin = false
  try {
    for (let i = 0; i < 5; i++) {
      if (only && at.origin !== only) throw new CalendarError('Development mode only uses the made-up school calendar')
      let status: number
      let location: string | null
      let body: AsyncIterable<Uint8Array>
      let cancel: () => Promise<void> | void
      if (crossOrigin) {
        const r = await fetchOutsideHttps(at, signal)
        status = r.status; location = r.location; body = r.body; cancel = r.cancel
      } else {
        const res = await fetch(at, { redirect: 'manual', signal, headers: { Accept: 'text/calendar, */*;q=0.5' } })
        status = res.status; location = res.headers.get('location'); body = (res.body ?? []) as unknown as AsyncIterable<Uint8Array>; cancel = () => res.body?.cancel()
      }
      if (status >= 300 && status < 400 && location) {
        await cancel()
        const next = new URL(location, at)
        if (!await mayFollow(at, next)) throw new CalendarError('The link leads to an address that is not allowed')
        if (next.origin !== link.origin) crossOrigin = true
        at = next
        continue
      }
      if (status < 200 || status >= 300) {
        await cancel()
        throw new CalendarError(status === 401 || status === 403 || status === 404 || status === 410 ? 'This link does not work, or no longer. Publish the calendar again and copy the new link' : 'The server of the link reported a problem. Try again later')
      }
      let size = 0
      let text = ''
      const decoder = new TextDecoder()
      for await (const part of body) {
        size += part.length
        if (size > MAX) { await cancel(); throw new CalendarError('This calendar is too large') }
        text += decoder.decode(part, { stream: true })
      }
      return text + decoder.decode()
    }
  } catch (e) {
    // The message of the original error could contain the link.
    throw e instanceof CalendarError ? e : new CalendarError('The server of the link could not be reached')
  }
  throw new CalendarError('The link leads in circles')
}

interface Block { lines: string[]; uid: string; from: number; to: number; endless: boolean }
interface Feed { name: string; color: string; files: (Omit<EventFile, 'calendar'> & { uid: string; spans: Pick<Block, 'from' | 'to' | 'endless'>[] })[] }
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32)
const nameOf = (line: string) => /^[^:;]*/.exec(line)![0].toUpperCase()
const valueOf = (line: string | undefined) => (line === undefined ? '' : /^(?:"[^"]*"|[^":])*:(.*)$/s.exec(line)?.[1] ?? '').trim()
/** The day of a time, as if it were in UTC. That is wrong by less than a day. */
const dayOf = (value: string) => { const m = /^(\d{4})(\d\d)(\d\d)/.exec(value); return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN }
function lengthOf(duration: string): number {
  const m = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(duration)
  return m ? Number(m[1] ?? 0) * 7 * DAY + Number(m[2] ?? 0) * DAY + Number(m[3] ?? 0) * 3_600_000 + Number(m[4] ?? 0) * 60_000 : 0
}

/** Takes a calendar apart into one file per event, as CalDAV servers have them. */
export function readFeed(text: string): Feed {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  if (nameOf(lines.find(l => l.trim()) ?? '') !== 'BEGIN' || !/^BEGIN:VCALENDAR/im.test(text)) throw new CalendarError('There is no calendar at this address. Copy the link that ends with .ics, not the one for a web page')
  const zones = new Map<string, string[]>()
  const groups = new Map<string, Block[]>()
  const calendar: Record<string, string> = {}
  let block: string[] | null = null
  let kind = ''
  /** Parts of an event, such as alarms, are left out. Topaz has its own reminders. */
  let inner = 0
  for (const line of lines) {
    const name = nameOf(line)
    if (name === 'BEGIN') {
      const what = valueOf(line).toUpperCase()
      if (!block) { if (what === 'VEVENT' || what === 'VTIMEZONE') { block = [line]; kind = what; inner = 0 } } else { inner++; if (kind === 'VTIMEZONE') block.push(line) }
      continue
    }
    if (!block) { if (name && name !== 'END') calendar[name] ??= valueOf(line); continue }
    if (name === 'END' && inner) { inner--; if (kind === 'VTIMEZONE') block.push(line); continue }
    if (kind === 'VTIMEZONE' || !inner) if (line.trim()) block.push(line)
    if (name !== 'END') continue
    const get = (n: string) => block!.find(l => nameOf(l) === n)
    if (kind === 'VTIMEZONE') zones.set(valueOf(get('TZID')), block)
    else {
      const from = dayOf(valueOf(get('DTSTART')))
      if (!Number.isNaN(from)) {
        const uid = valueOf(get('UID')) || hash(block.join('\n'))
        const rule = valueOf(get('RRULE'))
        const until = dayOf(/(?:^|;)UNTIL=(\w+)/i.exec(rule)?.[1] ?? '')
        const end = dayOf(valueOf(get('DTEND')))
        const long = Number.isNaN(end) ? lengthOf(valueOf(get('DURATION'))) : Math.max(0, end - from)
        const repeats = !!rule || !!get('RDATE')
        const one = { lines: block, uid, from, to: (Number.isNaN(until) ? from : until) + long, endless: repeats && Number.isNaN(until) }
        const list = groups.get(uid)
        if (list) list.push(one)
        else groups.set(uid, [one])
      }
    }
    block = null
  }
  const files = [...groups].map(([uid, blocks]) => {
    const all = blocks.flatMap(b => b.lines)
    const used = [...new Set(all.flatMap(l => /^[^:]*;TZID=(?:"([^"]*)"|([^;:]*))/i.exec(l)?.slice(1).filter(Boolean) ?? []))]
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Topaz//Calendar link//EN', ...used.flatMap(z => zones.get(z!) ?? []), ...all, 'END:VCALENDAR', ''].join('\r\n')
    // Many servers write the time of the download into every event. That is no change.
    return { uid, id: hash(uid) + '.ics', etag: hash(ics.replace(/^DTSTAMP.*$/gm, '')), ics, spans: blocks.map(({ from, to, endless }) => ({ from, to, endless })) }
  })
  const color = calendar['X-APPLE-CALENDAR-COLOR'] ?? ''
  return { name: (calendar['X-WR-CALNAME'] ?? '').replace(/\\([,;\\])/g, '$1').slice(0, 60), color: /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : '', files }
}

/** Whether one of its events may be between these times. The browser works out the exact times and all repetitions. */
export function happens(f: Pick<Feed['files'][number], 'spans'>, from: Date, to: Date): boolean {
  const [a, b] = [from.getTime() - 2 * DAY, to.getTime() + 2 * DAY]
  return f.spans.some(s => s.from < b && (s.endless || s.to >= a))
}

/** Calendars behind links, kept in memory for a few minutes. */
export class CalendarLinks {
  #kept = new Map<string, { at: number; feed: Feed | null; error: boolean; loading: Promise<void> | null }>()
  readonly #only: string | undefined
  /** `only` is the one server that is allowed while developing. */
  constructor(only?: string) { this.#only = only }

  /** Tries a new link, and says how the calendar is called there. */
  async look(typed: string): Promise<{ url: string; name: string }> {
    const url = linkUrl(typed)
    const feed = readFeed(await load(url, this.#only))
    this.#trim()
    this.#kept.set(url.href, { at: Date.now(), feed, error: false, loading: null })
    return { url: url.href, name: feed.name }
  }
  forget(url: string) { this.#kept.delete(url) }
  #trim() {
    const now = Date.now()
    for (const [u, k] of this.#kept) if (!k.loading && now - k.at > 6 * FRESH_MS) this.#kept.delete(u)
    while (this.#kept.size >= 200) this.#kept.delete(this.#kept.keys().next().value!)
  }

  async #feed(url: string): Promise<{ feed: Feed | null; error: boolean }> {
    let k = this.#kept.get(url)
    if (!k) { this.#trim(); this.#kept.set(url, (k = { at: 0, feed: null, error: false, loading: null })) }
    if (Date.now() - k.at >= (k.error ? RETRY_MS : FRESH_MS)) {
      const mine = k
      mine.loading ??= load(new URL(url), this.#only).then(readFeed).then(feed => { mine.feed = feed; mine.error = false }, () => { mine.error = true }).finally(() => { mine.at = Date.now(); mine.loading = null })
      await mine.loading
    }
    return k
  }
  async load(link: CalendarLink, from: Date, to: Date): Promise<Loaded> {
    const { feed, error } = await this.#feed(link.url)
    const calendar = `link-${link.id}/feed`
    return {
      calendars: feed ? [{ id: calendar, name: link.name, color: feed.color || COLORS[link.id % COLORS.length]!, writable: false }] : [],
      events: (feed?.files ?? []).filter(f => happens(f, from, to)).map(({ id, etag, ics }) => ({ calendar, id, etag, ics })),
      // What is known from before is shown all the same.
      failed: error ? [link.name] : [],
    }
  }
  /** One event as it is now, or null if it is gone. */
  async read(link: CalendarLink, id: unknown): Promise<{ etag: string; ics: string } | null> {
    const name = checkName(id)
    const { feed, error } = await this.#feed(link.url)
    if (!feed || error) throw new CalendarError('The server of the link could not be reached')
    const f = feed.files.find(x => x.id === name)
    return f ? { etag: f.etag, ics: f.ics } : null
  }
}
/** The number of a link in the id of its calendar, such as "link-3/feed". */
export const linkOf = (calendar: unknown) => { const m = typeof calendar === 'string' && /^link-(\d{1,15})\/feed$/.exec(calendar); return m ? Number(m[1]) : null }
