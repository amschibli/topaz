import type { PluginInfo, Right } from '../../../shared/plugins.ts'
import { api } from '../api.ts'
import { t } from '../i18n.ts'
import { readBlocks, type Block } from './blocks.ts'

/** What plugins can reach of the open notes. The workspace provides it. */
export interface Desk {
  /** The open note, as it is on the screen. */
  current(): { path: string; text: string; selection: string } | null
  /** Puts text at the cursor, or in place of what is selected. */
  insert(text: string): boolean
  paths(): string[]
  read(path: string): string | null
  /** Only if the note still has the text `before`. */
  change(path: string, before: string, after: string): boolean
  create(path: string, text: string): void
  open(path: string): void
  notice(text: string): void
}
const LONGEST = 5_000_000
/** More than this in ten seconds is a mistake in the plugin, which would make Topaz slow. */
const BUSY = 5000

/**
 * One running plugin. It lives in a worker inside a frame without rights (server/src/pluginFrame.ts) and can only send messages.
 * This is the only place that answers them, so every right is checked here.
 */
export class PluginHost {
  readonly info: PluginInfo
  commands: { id: string; name: string }[] = []
  panel: Block[] | null = null
  problem = ''
  /** When it was used last. The newest panel is in front of the others. */
  used = 0
  #desk: () => Desk | null
  #changed: () => void
  #frame: HTMLIFrameElement
  #port: MessagePort | null = null
  #data: Promise<Record<string, unknown>> | null = null
  #saving: Promise<unknown> = Promise.resolve()
  #count = 0
  #since = 0

  constructor(info: PluginInfo, code: string, desk: () => Desk | null, changed: () => void) {
    this.info = info
    this.#desk = desk
    this.#changed = changed
    const frame = this.#frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.hidden = true
    frame.title = info.name
    frame.src = '/api/plugins/frame?id=' + encodeURIComponent(info.id)
    frame.addEventListener('load', () => {
      const { port1, port2 } = new MessageChannel()
      this.#port = port1
      port1.onmessage = e => void this.#receive(e.data)
      frame.contentWindow?.postMessage(code, '*', [port2])
    }, { once: true })
    window.addEventListener('message', this.#early)
    document.body.append(frame)
  }
  /** Mistakes before the plugin could even start. */
  #early = (e: MessageEvent) => { if (e.source && e.source === this.#frame.contentWindow && e.data?.failed !== undefined) this.#fail(e.data.failed) }
  stop() {
    window.removeEventListener('message', this.#early)
    this.#port?.close()
    this.#port = null
    // This also ends the worker.
    this.#frame.remove()
    this.commands = []
    this.panel = null
  }

  runCommand(id: string) { this.used = Date.now(); this.#changed(); this.#port?.postMessage({ command: id }) }
  press(button: number, values: Record<string, string>) { this.#port?.postMessage({ button, values }) }
  /** Another note is open, or its text has changed. */
  noteChanged(path: string | null) { if (this.#may('note:read')) this.#port?.postMessage({ note: { path } }) }
  closePanel() { this.panel = null; this.#changed() }

  #fail(text: unknown) { this.problem = String(text).slice(0, 500); this.#changed() }
  /** The right for all notes contains the one for the open note. */
  #may(right: Right) { const has = this.info.permissions; return has.includes(right) || (right.startsWith('note:') && has.includes(right.replace('note:', 'notes:') as Right)) }
  #need(right: Right) { if (!this.#may(right)) throw new Error(`This plugin has not asked for the permission "${right}"`) }

  async #receive(m: { id?: unknown; ask?: unknown; args?: unknown; failed?: unknown }) {
    const now = Date.now()
    if (now - this.#since > 10_000) { this.#since = now; this.#count = 0 }
    if (++this.#count > BUSY) { this.stop(); return this.#fail(t`Topaz stopped this plugin, because it did not stop asking for things.`) }
    if (!m || typeof m !== 'object') return
    if (m.failed !== undefined) return this.#fail(m.failed)
    try {
      const value = await this.#answer(String(m.ask), Array.isArray(m.args) ? m.args : [])
      this.#port?.postMessage({ id: m.id, value })
    } catch (e) { this.#port?.postMessage({ id: m.id, error: e instanceof Error ? e.message : 'It did not work' }) }
  }
  async #answer(what: string, args: unknown[]): Promise<unknown> {
    const desk = this.#desk()
    if (!desk) throw new Error('No notes are open')
    const word = (n: number, max = LONGEST): string => {
      const v = args[n]
      if (typeof v !== 'string' || v.length > max) throw new Error('A text is missing or too long')
      return v
    }
    switch (what) {
      case 'command': {
        const c = args[0] as { id?: unknown; name?: unknown } | null
        const [id, name] = [String(c?.id ?? ''), String(c?.name ?? '').trim().slice(0, 80)]
        if (!/^[\w-]{1,40}$/.test(id) || !name || (this.commands.length >= 30 && !this.commands.some(x => x.id === id))) throw new Error('The command has no proper id or name')
        this.commands = [...this.commands.filter(x => x.id !== id), { id, name }]
        this.#changed()
        return
      }
      case 'notice': return desk.notice(`${this.info.name}: ${word(0).slice(0, 300)}`)
      case 'panel':
        this.panel = args[0] === null ? null : readBlocks(args[0])
        this.#changed()
        return
      case 'note.current': this.#need('note:read'); return desk.current()
      case 'note.insert':
        this.#need('note:write')
        if (!desk.insert(word(0))) throw new Error('No note is open for writing')
        return
      case 'notes.list': this.#need('notes:read'); return desk.paths()
      case 'notes.read': {
        this.#need('notes:read')
        const text = desk.read(word(0, 2000))
        if (text === null) throw new Error('There is no such note')
        return text
      }
      case 'notes.change': {
        const [path, before, after] = [word(0, 2000), word(1), word(2)]
        // With the smaller right, only the note that is on the screen.
        if (desk.current()?.path === path) this.#need('note:write'); else this.#need('notes:write')
        return desk.change(path, before, after)
      }
      case 'notes.create': this.#need('notes:write'); return desk.create(word(0, 2000), word(1))
      // It is on the screen then, so the user sees it. But it could find out this way which notes there are.
      case 'notes.open': this.#need('notes:read'); return desk.open(word(0, 2000))
      case 'storage.get': return JSON.stringify(await this.#stored())
      case 'storage.set': {
        const [key, value] = [word(0, 200), JSON.parse(word(1, 300_000)) as unknown]
        const data = await this.#stored()
        Object.defineProperty(data, key, { value, enumerable: true, configurable: true, writable: true })
        // One after the other, so that an older state never comes last.
        const next = this.#saving.catch(() => {}).then(() => api.setPluginData(this.info.id, JSON.stringify(data)))
        this.#saving = next
        await next
        return
      }
      default: throw new Error('Topaz does not know this request')
    }
  }
  #stored() {
    return this.#data ??= api.pluginData(this.info.id).then(d => JSON.parse(d.data) as Record<string, unknown>).catch(e => { this.#data = null; throw e })
  }
}
