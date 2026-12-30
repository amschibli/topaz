/** Logging in with a fingerprint, face or security key. The checks themselves are done by SimpleWebAuthn. */
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from '@simplewebauthn/server'
import { isIP } from 'node:net'
import type { Store, User } from './store.ts'

export class PasskeyError extends Error {}

const MINUTES_5 = 300_000

/** Passkeys belong to one address. It comes from the browser itself, which no page can fake. */
export function passkeyOrigin(origin: string | undefined): { origin: string; rpID: string } {
  let u: URL | null = null
  try { u = new URL(origin ?? '') } catch { /* below */ }
  if (!u || (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === 'localhost')) || isIP(u.hostname.replace(/^\[|\]$/g, ''))) {
    throw new PasskeyError('Passkeys need an address with HTTPS and a name, not an IP address')
  }
  return { origin: u.origin, rpID: u.hostname }
}

const MAX_PASSKEYS = 50

export class Passkeys {
  #store: Store
  /** Separate pools so unauthenticated login requests cannot evict registration challenges. */
  #regOpen = new Map<string, { user: number; until: number }>()
  #loginOpen = new Map<string, { until: number }>()
  constructor(store: Store) { this.#store = store }

  #askReg(challenge: string, user: number, now = Date.now()) {
    for (const [c, x] of this.#regOpen) if (x.until < now) this.#regOpen.delete(c)
    if (this.#regOpen.size >= 500) this.#regOpen.delete(this.#regOpen.keys().next().value!)
    this.#regOpen.set(challenge, { user, until: now + MINUTES_5 })
  }
  #takeReg(challenge: string, user: number, now = Date.now()): boolean {
    const x = this.#regOpen.get(challenge)
    if (!x || x.user !== user) return false
    this.#regOpen.delete(challenge)
    return x.until >= now
  }
  #askLogin(challenge: string, now = Date.now()) {
    for (const [c, x] of this.#loginOpen) if (x.until < now) this.#loginOpen.delete(c)
    // Anyone can ask to log in, so old questions have to make room.
    if (this.#loginOpen.size >= 1000) this.#loginOpen.delete(this.#loginOpen.keys().next().value!)
    this.#loginOpen.set(challenge, { until: now + MINUTES_5 })
  }
  #takeLogin(challenge: string, now = Date.now()): boolean {
    const x = this.#loginOpen.get(challenge)
    if (!x) return false
    this.#loginOpen.delete(challenge)
    return x.until >= now
  }

  async addOptions(user: User, from: string | undefined) {
    const { rpID } = passkeyOrigin(from)
    const existing = this.#store.passkeys(user.id)
    if (existing.length >= MAX_PASSKEYS) throw new PasskeyError('There are too many passkeys. Remove one first')
    const options = await generateRegistrationOptions({
      rpName: 'Topaz', rpID, userName: user.username, userID: this.#store.userHandle(user.id), attestationType: 'none',
      excludeCredentials: existing.filter(k => new URL(k.origin).hostname === rpID).map(k => ({ id: k.id, transports: k.transports })),
      // It takes the place of name and password, so the device has to know the user and ask for a fingerprint, face or PIN.
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    })
    this.#askReg(options.challenge, user.id)
    return options
  }
  async add(user: User, from: string | undefined, name: string, response: unknown) {
    const { origin, rpID } = passkeyOrigin(from)
    if (this.#store.passkeys(user.id).length >= MAX_PASSKEYS) throw new PasskeyError('There are too many passkeys. Remove one first')
    const result = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON, expectedChallenge: c => this.#takeReg(c, user.id), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    }).catch(() => null)
    if (!result?.verified) throw new PasskeyError('The passkey could not be added. Try again')
    const { id, publicKey, counter, transports } = result.registrationInfo.credential
    if (this.#store.passkey(id)) throw new PasskeyError('This passkey is already there')
    this.#store.addPasskey(user.id, { id, name, origin, publicKey, counter, transports: transports ?? [] })
  }

  async loginOptions(from: string | undefined) {
    const options = await generateAuthenticationOptions({ rpID: passkeyOrigin(from).rpID, userVerification: 'required' })
    this.#askLogin(options.challenge)
    return options
  }
  /** Who owns the passkey, or null if it was not accepted. */
  async login(raw: unknown): Promise<User | null> {
    const response = raw as AuthenticationResponseJSON | undefined
    const key = typeof response?.id === 'string' ? this.#store.passkey(response.id) : null
    if (!key) return null
    const result = await verifyAuthenticationResponse({
      response: response!, expectedChallenge: c => this.#takeLogin(c), expectedOrigin: key.origin, expectedRPID: new URL(key.origin).hostname, requireUserVerification: true,
      credential: { id: key.id, publicKey: key.publicKey, counter: key.counter, transports: key.transports },
    }).catch(() => null)
    if (!result?.verified) return null
    this.#store.usedPasskey(key.id, result.authenticationInfo.newCounter)
    return this.#store.user(key.userId)
  }
}
