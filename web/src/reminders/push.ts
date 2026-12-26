import { useSyncExternalStore } from 'react'
import { api } from '../api.ts'
import { language, t } from '../i18n.ts'
import type { Focus } from '../learn/focus.ts'
import { settings } from '../settings/store.ts'

/** Whether this browser gets reminders, and on how many devices they arrive. Null while unknown. */
export interface PushState { publicKey: string; devices: number; on: boolean }
let state: PushState | null = null
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const usePush = () => useSyncExternalStore(subscribe, () => state)
/** Remembers that the user wants reminders here, to register again after a new login. */
const WANTED = 'samidian-push:'

export async function refreshPush() {
  state = await api.reminders()
  for (const fn of listeners) fn()
  return state
}
/** The service worker exists only in the built app, over HTTPS or on localhost. */
export async function pushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

async function register(reg: ServiceWorkerRegistration, publicKey: string) {
  const options = { userVisibleOnly: true, applicationServerKey: publicKey }
  let sub: PushSubscription
  try { sub = await reg.pushManager.subscribe(options) } catch (e) {
    // Registered with the key of another server, for example before Topaz was set up anew.
    const old = (e as Error).name === 'InvalidStateError' ? await reg.pushManager.getSubscription() : null
    if (!old) throw new Error(t`This browser could not register with its push service. Some browsers have it turned off for privacy.`)
    await old.unsubscribe()
    sub = await reg.pushManager.subscribe(options)
  }
  const { keys } = sub.toJSON()
  await api.addDevice({ endpoint: sub.endpoint, p256dh: keys!.p256dh!, auth: keys!.auth!, language })
}
export async function turnOn(dbName: string) {
  const reg = await pushRegistration()
  if (!reg) return
  if (await Notification.requestPermission() !== 'granted') throw new Error(t`Notifications are blocked. Allow them for Topaz in the settings of your browser or phone.`)
  await register(reg, (state ?? await refreshPush()).publicKey)
  localStorage.setItem(WANTED + dbName, '1')
  await refreshPush()
}
export async function turnOff(dbName: string) {
  await api.removeDevice()
  localStorage.removeItem(WANTED + dbName)
  await (await (await pushRegistration())?.pushManager.getSubscription())?.unsubscribe()
  await refreshPush()
}
/** When the app starts: the login or the address at the push service may have changed. */
export async function keepPush(dbName: string) {
  const { publicKey } = await refreshPush()
  if (!localStorage.getItem(WANTED + dbName)) return
  const reg = await pushRegistration()
  if (!reg || Notification.permission !== 'granted') return
  await register(reg, publicKey)
  await refreshPush()
}

/** Rings on all devices when the timer is over, also if the app is closed. Null takes it back. */
export function remindFocus(focus: Focus | null) {
  if (!state?.devices || (focus && !settings.get().remindFocus)) return
  const list = focus ? [{ at: focus.from + focus.minutes * 60_000, tag: 'focus', title: t`${focus.minutes} minutes done`, body: focus.topic ? t`${focus.topic}. Take a short break!` : t`Take a short break!`, url: '#learn' }] : []
  // Without a connection there is no reminder, but the timer in the app still works.
  void api.setReminders('focus', list).catch(() => {})
}
