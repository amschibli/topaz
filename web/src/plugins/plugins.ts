import { useSyncExternalStore } from 'react'
import { readPlugin, type PluginInfo } from '../../../shared/plugins.ts'
import { api } from '../api.ts'
import { setPluginThemes } from '../settings/store.ts'
import { PluginHost, type Desk } from './host.ts'

export interface Installed { info: PluginInfo; on: boolean; code: string }
/** A plugin with nothing but comments, such as its description and a license, has nothing to run. */
export const runs = (p: Pick<Installed, 'code'>) => p.code.replace(/\/\*[\s\S]*?\*\//g, '').trim() !== ''
/** The themes of the plugins that are on, by the value that the setting has. */
export const themesOf = (list: Installed[]) => list.filter(p => p.on).flatMap(({ info }) => info.themes.map(theme => ({ value: `plugin:${info.id}:${theme.id}` as const, name: `${theme.name} · ${info.name}`, theme })))

/** All plugins of this window. Nothing runs before the workspace is there, and nothing after it is gone. */
class Plugins {
  installed: Installed[] = []
  running: PluginHost[] = []
  #desk: Desk | null = null
  #version = 0
  #listeners = new Set<() => void>()
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  version = () => this.#version
  #changed = () => { this.#version++; for (const fn of this.#listeners) fn() }

  setDesk(desk: Desk | null) { this.#desk = desk }
  /** Asks the server, and starts and stops what is different from now. */
  async load() {
    const list = (await api.plugins()).flatMap(p => { try { return [{ ...p, info: readPlugin(p.code) }] } catch { return [] } })
    const wanted = this.#desk ? list.filter(p => p.on && runs(p)) : []
    const codeOf = (id: string) => this.installed.find(p => p.info.id === id)?.code
    this.running = this.running.filter(h => { const stays = wanted.some(p => p.info.id === h.info.id && p.code === codeOf(p.info.id)); if (!stays) h.stop(); return stays })
    this.installed = list
    setPluginThemes(Object.fromEntries(themesOf(list).map(x => [x.value, x.theme])))
    for (const p of wanted) if (!this.running.some(h => h.info.id === p.info.id)) this.running.push(new PluginHost(p.info, p.code, () => this.#desk, this.#changed))
    this.#changed()
  }
  stop() {
    for (const h of this.running) h.stop()
    this.running = []
    this.installed = []
    this.#desk = null
    this.#changed()
  }
}
export const plugins = new Plugins()
export const usePlugins = () => { useSyncExternalStore(plugins.subscribe, plugins.version); return plugins }
