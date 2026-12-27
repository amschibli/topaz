/**
 * Reminders on the phone. The app works out what to say and when, so the server never has to read notes for this.
 * It only hands the message, encrypted for the device, to the push service of the browser.
 */
import { generateRequestDetails, generateVAPIDKeys } from 'web-push'
import type { PushDevice, Store } from './store.ts'

export interface Reminder {
  at: number; tag: string; title: string; body: string; url: string
  /** Events it is about, as the app knew them, and what to add if they were changed since. */
  events?: { calendar: string; id: string; etag: string }[]
  changed?: string
}
/** What one looks like on the screen. */
export type Notice = Pick<Reminder, 'tag' | 'title' | 'body' | 'url'>
/** "backup" is written by the app in advance too, and put off by each good backup. So it only arrives if there was none. */
export const GROUPS = ['plan', 'focus', 'backup', 'expiry', 'events']
/** A server that was down must not send old news. A finished timer is old sooner. */
const MAX_AGE = { plan: 3 * 3600_000, focus: 15 * 60_000, backup: 7 * 24 * 3600_000, expiry: 3 * 24 * 3600_000, events: 10 * 60_000 } as Record<string, number>
const RETRY = 60_000
/** Shown to the push service as a contact. It must not say anything about the user. */
const SUBJECT = 'mailto:topaz@example.org'

/** The push services of Chrome, Firefox, Edge and Safari. Any other address could be a machine in the own network. */
const SERVICES = /^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*notify\.windows\.com|(?:[\w-]+\.)*push\.apple\.com)$/
export function isPushService(endpoint: string, alsoAllowed?: string): boolean {
  let u: URL
  try { u = new URL(endpoint) } catch { return false }
  if (alsoAllowed && u.origin === alsoAllowed) return true
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.test(u.hostname)
}

/** Two weeks of lessons are more than what the other groups need. */
export const MOST = { events: 400 } as Record<string, number>
export function checkReminders(raw: unknown, group = ''): Reminder[] | null {
  if (!Array.isArray(raw) || raw.length > (MOST[group] ?? 60)) return null
  const isEvent = (e: any) => !!e && [e.calendar, e.id, e.etag].every(x => typeof x === 'string' && x !== '' && x.length <= 500)
  const ok = raw.every((r: Partial<Reminder> | null) => r && typeof r === 'object'
    && Number.isSafeInteger(r.at) && r.at! > 0
    && typeof r.tag === 'string' && /^[a-z]{1,20}$/.test(r.tag)
    && typeof r.title === 'string' && r.title !== '' && r.title.length <= 100
    && typeof r.body === 'string' && r.body.length <= 1000
    && typeof r.url === 'string' && /^#[\w/%.-]{0,300}$/.test(r.url)
    && (r.events === undefined || (Array.isArray(r.events) && r.events.length <= 10 && r.events.every(isEvent)))
    && (r.changed === undefined || (typeof r.changed === 'string' && r.changed.length <= 200)))
  return ok ? (raw as Reminder[]).map(({ at, tag, title, body, url, events, changed }) => ({
    at, tag, title, body, url, ...(events?.length && { events: events.map(({ calendar, id, etag }) => ({ calendar, id, etag })), changed: changed ?? '' }),
  })) : null
}

export type Sent = 'ok' | 'gone' | 'unreachable' | 'refused'
export class Reminders {
  #store: Store
  #alsoAllowed: string | undefined
  #waiting = new Map<number, number>()
  #busy = false
  /** The version of an event in the calendar now. Null if it is gone. Set by app.ts, which knows the calendars. */
  look: ((userId: number, calendar: string, id: string) => Promise<string | null>) | null = null
  #notify: ((r: Notice) => void) | undefined
  constructor(store: Store, alsoAllowed?: string, notify?: (r: Notice) => void) { this.#store = store; this.#alsoAllowed = alsoAllowed; this.#notify = notify }

  allowed(endpoint: string) { return isPushService(endpoint, this.#alsoAllowed) }
  publicKey() { return this.#keys().publicKey }
  #keys() { return this.#store.pushKeys(generateVAPIDKeys) }

  async send(device: PushDevice, r: Omit<Reminder, 'at'>, ttl: number): Promise<Sent> {
    if (!this.allowed(device.endpoint)) return 'refused'
    let res: Response
    try {
      const { headers, body } = generateRequestDetails(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify({ tag: r.tag, title: r.title, body: r.body, url: r.url }),
        { TTL: Math.max(0, Math.round(ttl / 1000)), urgency: 'high', topic: r.tag, vapidDetails: { subject: SUBJECT, ...this.#keys() } },
      )
      delete headers['Content-Length']
      res = await fetch(device.endpoint, { method: 'POST', headers: headers as Record<string, string>, body: new Uint8Array(body!), redirect: 'error', signal: AbortSignal.timeout(10_000) })
      await res.body?.cancel()
    } catch { return 'unreachable' }
    if (res.ok) return 'ok'
    // The browser was reset, or the user took the permission back.
    if (res.status === 404 || res.status === 410) { this.#store.removePushDevice(device.token); return 'gone' }
    return res.status === 429 || res.status >= 500 ? 'unreachable' : 'refused'
  }

  /** A lesson may have been moved or cancelled since the app was open. Null if there is nothing left to remind of. */
  async #current<T extends Reminder & { userId: number }>(r: T): Promise<T | null> {
    if (!this.look || !r.events?.length) return r
    // If the calendar does not answer, the old plan is better than nothing.
    const now = await Promise.all(r.events.map(e => this.look!(r.userId, e.calendar, e.id).then(etag => (etag === null ? 'gone' : etag === e.etag ? 'same' : 'changed'), () => 'same')))
    if (now.every(x => x === 'gone')) return null
    return now.every(x => x === 'same') || !r.changed ? r : { ...r, body: `${r.body}\n${r.changed}` }
  }

  /** Sends what is due. If no device can be reached, it is tried again until the reminder is too old. */
  async sendDue(now = Date.now()) {
    if (this.#busy) return
    this.#busy = true
    try {
      await Promise.all(this.#store.dueReminders(now).map(async r => {
        const left = r.at + MAX_AGE[r.group]! - now
        const done = () => { this.#store.removeReminder(r.id); this.#waiting.delete(r.id) }
        if (left <= 0) return done()
        if ((this.#waiting.get(r.id) ?? 0) > now) return
        if (this.#notify) {
          const current = await this.#current(r)
          if (current) this.#notify(current)
          return done()
        }
        const devices = this.#store.pushDevices(r.userId, now)
        const current = devices.length ? await this.#current(r) : r
        if (!current) return done()
        const results = await Promise.all(devices.map(d => this.send(d, current, left)))
        if (results.includes('unreachable') && !results.includes('ok')) this.#waiting.set(r.id, now + RETRY)
        else done()
      }))
    } finally { this.#busy = false }
  }
}
