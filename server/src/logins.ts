/** Which devices are logged in, and news about a new one. */
import type { FastifyRequest } from 'fastify'
import type { Reminders } from './reminders.ts'
import type { Store } from './store.ts'

export interface LoginFrom { /** Such as "Firefox · Linux", or empty. */ device: string; address: string; how: 'password' | 'passkey' }
export interface Login extends LoginFrom {
  id: string
  /** 0 if it is from before Topaz kept a list. */
  created: number; seen: number
  /** False until the user has said on another device that it was them. */
  known: boolean
}

const BROWSERS: [RegExp, string][] = [[/SamsungBrowser\//, 'Samsung Internet'], [/Edg(?:e|A|iOS)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/Vivaldi\//, 'Vivaldi'], [/Firefox\/|FxiOS\//, 'Firefox'], [/Chrom(?:e|ium)\/|CriOS\//, 'Chrome'], [/Safari\//, 'Safari']]
const SYSTEMS: [RegExp, string][] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/CrOS/, 'ChromeOS'], [/Windows/, 'Windows'], [/Mac OS X|Macintosh/, 'Mac'], [/Linux/, 'Linux']]
/** What a browser says about itself. It can lie, so this only helps to recognise the own devices. */
export function deviceOf(agent: string | undefined): string {
  const first = (list: [RegExp, string][]) => list.find(([r]) => r.test(agent ?? ''))?.[1]
  return [first(BROWSERS), first(SYSTEMS)].filter(Boolean).join(' · ')
}
export const loginFrom = (req: FastifyRequest, how: LoginFrom['how']): LoginFrom => ({ device: deviceOf(req.headers['user-agent']), address: req.ip, how })

/** Written here and not in the app, because nobody has the app open when it matters. */
const NEWS = {
  en: { title: 'New login to Topaz', body: (d: string, a: string) => `${d || 'An unknown device'}, from ${a}. If this was not you, open Topaz and log that device out.` },
  de: { title: 'Neue Anmeldung bei Topaz', body: (d: string, a: string) => `${d || 'Ein unbekanntes Gerät'}, von ${a}. Wenn du das nicht warst, öffne Topaz und melde das Gerät ab.` },
}
/** Tells all other devices that get reminders. */
export async function tellOthers(store: Store, reminders: Reminders, userId: number, token: string, from: LoginFrom) {
  await Promise.all(store.otherPushDevices(userId, token).map(d => {
    const { title, body } = NEWS[d.language === 'de' ? 'de' : 'en']
    return reminders.send(d, { tag: 'login', title, body: body(from.device, from.address), url: '#home' }, 24 * 3600_000)
  }))
}
