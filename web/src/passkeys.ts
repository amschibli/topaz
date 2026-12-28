import { api } from './api.ts'
import { t } from './i18n.ts'

/** Browsers only offer passkeys over HTTPS (or on this computer), and not for IP addresses. */
export const passkeysPossible = () => typeof PublicKeyCredential === 'function' && window.isSecureContext && !/^[\d.]+$|^\[/.test(location.hostname)

/** What went wrong in the browser, in words. The original messages are long and in English. */
function explain(e: unknown): Error {
  const name = e instanceof Error ? e.name : ''
  if (name === 'NotAllowedError' || name === 'AbortError') return new Error(t`It was cancelled, or took too long.`)
  if (name === 'InvalidStateError') return new Error(t`This device already has a passkey for Topaz.`)
  if (name === 'NotSupportedError' || name === 'ConstraintError') return new Error(t`This device cannot make a passkey that asks for a fingerprint, face or PIN.`)
  return e instanceof Error ? e : new Error(t`That did not work. Try again.`)
}

export async function addPasskey(name: string, password: string) {
  const optionsJSON = await api.passkeyOptions(password)
  const { startRegistration } = await import('@simplewebauthn/browser')
  const response = await startRegistration({ optionsJSON }).catch(e => { throw explain(e) })
  await api.addPasskey(name, response)
}
export async function loginWithPasskey() {
  const optionsJSON = await api.passkeyLoginOptions()
  const { startAuthentication } = await import('@simplewebauthn/browser')
  const response = await startAuthentication({ optionsJSON }).catch(e => { throw explain(e) })
  await api.passkeyLogin(response)
}
