import { t } from '../i18n.ts'
import { problemOf } from '../problem.ts'

/** Obsidian names recordings in the same way. Both apps show a .webm with this name as sound. */
const pad = (n: number) => String(n).padStart(2, '0')
export const recordingName = (d: Date, mime: string) => `Recording ${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${/mp4/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm'}`
/** m4a plays everywhere. Not every browser can record it. */
const KINDS = ['audio/mp4;codecs=mp4a.40.2', 'audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']

interface Info { mime: string; started: number; seconds: number; note: string | null; /** Whose vault it belongs to. */ vault: string }
export interface RecorderState {
  status: 'idle' | 'starting' | 'recording' | 'paused' | 'saving'
  /** The note it goes to, or null for the note for quick notes. */
  note: string | null
  problem: string
  /** What is left of a recording that never ended, for example because the battery was empty. */
  lost: { started: number; seconds: number; note: string | null } | null
}

/** Every few seconds of sound go into a database on the device at once, so that a crash costs almost nothing. */
class Store {
  #db: Promise<IDBDatabase> | null = null
  #open() {
    return this.#db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open('topaz-recording', 1)
      r.onupgradeneeded = () => { r.result.createObjectStore('info'); r.result.createObjectStore('sound', { autoIncrement: true }) }
      // Another window may want to delete it.
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); this.#db = null }; resolve(r.result) }
      r.onerror = () => { this.#db = null; reject(r.error!) }
    })
  }
  async #run<T>(mode: IDBTransactionMode, work: (info: IDBObjectStore, sound: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    const tx = (await this.#open()).transaction(['info', 'sound'], mode)
    const r = work(tx.objectStore('info'), tx.objectStore('sound'))
    return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(r ? r.result : undefined); tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('aborted')) })
  }
  begin = (i: Info) => this.#run('readwrite', (info, sound) => { sound.clear(); info.put(i, 'now') })
  add = (i: Info, b: Blob) => this.#run('readwrite', (info, sound) => { sound.add(b); info.put(i, 'now') })
  info = () => this.#run<Info | undefined>('readonly', info => info.get('now') as IDBRequest<Info | undefined>)
  sound = () => this.#run<Blob[]>('readonly', (_i, sound) => sound.getAll() as IDBRequest<Blob[]>)
  clear = () => this.#run('readwrite', (info, sound) => { sound.clear(); info.clear() })
  async remove() {
    (await this.#db)?.close()
    this.#db = null
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.deleteDatabase('topaz-recording')
      r.onsuccess = r.onblocked = () => resolve()
      r.onerror = () => reject(r.error!)
    })
  }
}

/** Records with the microphone. It goes on while other notes and pages are open. */
export class Recorder {
  state: RecorderState = { status: 'idle', note: null, problem: '', lost: null }
  #listeners = new Set<() => void>()
  #store = new Store()
  #media: MediaRecorder | null = null
  #info: Info | null = null
  #since = 0
  #writing: Promise<unknown> = Promise.resolve()
  #awake: WakeLockSentinel | null = null
  /** Lets others record again. */
  #release = () => {}
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  #set(s: Partial<RecorderState>) { this.state = { ...this.state, ...s }; for (const fn of this.#listeners) fn() }
  static possible = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  /** How much was recorded, without the pauses. */
  seconds = () => (this.#info?.seconds ?? 0) + (this.state.status === 'recording' ? (Date.now() - this.#since) / 1000 : 0)

  /** Looks for a recording that never ended. In another window it may still go on. */
  async look(vault: string) {
    if (this.state.status !== 'idle') return
    try {
      const i = await this.#store.info()
      const free = !navigator.locks || (await navigator.locks.query()).held?.every(l => l.name !== 'topaz-recording')
      if (i && i.vault === vault && free) this.#set({ lost: { started: i.started, seconds: i.seconds, note: i.note } })
    } catch { /* storage is blocked, so there is none */ }
  }
  /** There is one place for a recording on this device, so only one window may use it. It is held until the recording is saved or discarded. */
  #claim(): Promise<boolean> {
    const { locks } = navigator
    if (!locks) return Promise.resolve(true)
    return new Promise((resolve, reject) => {
      locks.request('topaz-recording', { ifAvailable: true }, lock => {
        resolve(!!lock)
        return lock ? new Promise<void>(done => { this.#release = () => { this.#release = () => {}; done() } }) : undefined
      }).catch(reject)
    })
  }
  async start(note: string | null, vault: string) {
    if (this.state.status !== 'idle') return
    if (this.state.lost) return this.#set({ problem: t`Save or discard the unfinished recording first.` })
    this.#set({ status: 'starting', note, problem: '' })
    let stream: MediaStream | null = null
    try {
      if (!await this.#claim()) return this.#set({ status: 'idle', problem: t`A recording is running in another window. End it there first.` })
      const left = await this.#store.info()
      if (left) {
        this.#release()
        return this.#set(left.vault === vault ? { status: 'idle', lost: { started: left.started, seconds: left.seconds, note: left.note }, problem: t`Save or discard the unfinished recording first.` }
          : { status: 'idle', problem: t`There is an unfinished recording of another vault on this device. Open that vault to save or discard it first.` })
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
      const mime = KINDS.find(k => MediaRecorder.isTypeSupported(k)) ?? ''
      const media = this.#media = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), audioBitsPerSecond: 48_000 })
      const info: Info = this.#info = { mime: media.mimeType || mime, started: Date.now(), seconds: 0, note, vault }
      await this.#store.begin(info)
      media.ondataavailable = e => { if (e.data.size) this.#writing = this.#writing.then(() => this.#store.add({ ...info, seconds: this.seconds() }, e.data)).catch(() => this.#set({ problem: t`This device has no space left for the recording. Stop now to keep what is there.` })) }
      this.#since = Date.now()
      media.start(4000)
      this.#set({ status: 'recording' })
      document.addEventListener('visibilitychange', this.#stayAwake)
      void this.#stayAwake()
    } catch (e) {
      // Nothing was recorded yet, so nothing is left to save.
      if (this.#info) await this.#store.clear().catch(() => {})
      this.#media = null
      this.#info = null
      this.#release()
      for (const x of stream?.getTracks() ?? []) x.stop()
      const name = e instanceof Error ? e.name : ''
      this.#set({ status: 'idle', problem: name === 'NotAllowedError' ? t`Topaz may not use the microphone. Allow it in the settings of the browser for this page` : name === 'NotFoundError' ? t`No microphone was found` : t`The recording did not start.` })
    }
  }
  /** A phone that turns its screen off may stop the recording. */
  #stayAwake = async () => {
    if (this.state.status !== 'recording' || document.visibilityState !== 'visible') return
    try {
      const lock = await navigator.wakeLock?.request('screen') ?? null
      if (this.state.status !== 'recording') { void lock?.release().catch(() => {}); return }
      void this.#awake?.release().catch(() => {})
      this.#awake = lock
    } catch { /* the battery is low */ }
  }
  pause() {
    if (this.state.status !== 'recording') return
    this.#info!.seconds = this.seconds()
    this.#media!.pause()
    this.#set({ status: 'paused' })
  }
  resume() {
    if (this.state.status !== 'paused') return
    this.#since = Date.now()
    this.#media!.resume()
    this.#set({ status: 'recording' })
    void this.#stayAwake()
  }
  /** Ends it. Then `save` or `discard` has to follow. */
  async #end() {
    const media = this.#media
    if (!media) return
    this.#info!.seconds = this.seconds()
    this.#set({ status: 'saving' })
    await new Promise<void>(done => { media.addEventListener('stop', () => done(), { once: true }); if (media.state === 'inactive') done(); else media.stop() })
    for (const x of media.stream.getTracks()) x.stop()
    this.#media = null
    document.removeEventListener('visibilitychange', this.#stayAwake)
    void this.#awake?.release().catch(() => {})
    this.#awake = null
    await this.#writing
  }
  /** Gives the recording to `keep`. It is only forgotten once that worked. */
  async save(keep: (file: File, note: string | null) => Promise<void>) {
    try {
      await this.#end()
      this.#set({ status: 'saving' })
      const i = await this.#store.info()
      const sound = await this.#store.sound() ?? []
      if (i && sound.length) {
        const type = i.mime.split(';')[0]!
        await keep(new File(sound, recordingName(new Date(i.started), type), { type }), i.note)
      }
      await this.#store.clear()
      this.#info = null
      this.#set({ status: 'idle', lost: null, problem: sound.length ? '' : t`Nothing was recorded.` })
    } catch (e) {
      const i = this.#info ?? await this.#store.info().catch(() => undefined)
      this.#info = null
      this.#set({ status: 'idle', lost: i ? { started: i.started, seconds: i.seconds, note: i.note } : null, problem: problemOf(e) })
    } finally { this.#release() }
  }
  async discard() {
    await this.#end()
    await this.#store.clear().catch(() => {})
    this.#info = null
    this.#release()
    this.#set({ status: 'idle', lost: null, problem: '' })
  }
  dismiss() { this.#set({ problem: '' }) }
  /** Whether there is sound that is in no note yet, here or in another window. */
  async unsaved(vault: string): Promise<boolean> {
    try { return (await this.#store.info())?.vault === vault } catch { return false }
  }
  /** For logging out. What belongs to somebody else on this device stays. */
  async erase(vault: string) {
    let i: Info | undefined
    try { i = await this.#store.info() } catch { return /* storage is blocked, so there is nothing */ }
    if (i && i.vault !== vault) return
    await this.discard()
    await this.#store.remove()
  }
}
export const recorder = new Recorder()
