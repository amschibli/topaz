import type { AiStyle, AiTool, Turn } from '../api.ts'
import { onForget } from '../forget.ts'
import { smallDb } from '../smallDb.ts'
import type { Paper } from './document.ts'
import type { Proposal } from './tools.ts'

export type Status = 'open' | 'applied' | 'rejected' | 'undone'
/** What the chat shows. The AI service gets the turns instead. */
export type Item =
  | { kind: 'mine'; text: string }
  | { kind: 'answer'; text: string; /** The note it was saved in. */ saved?: string }
  | { kind: 'step'; text: string; path?: string; /** A command. */ code?: string }
  | { kind: 'paper'; paper: Paper; /** The note it was saved in. */ saved?: string }
  | { kind: 'tool'; id: string; title: string; server: string; host: string; input: string; status: 'open' | 'running' | 'done' | 'failed' | 'rejected'; result?: string }
  | { kind: 'proposal'; id: string; proposal: Proposal; before: string; after: string; status: Status; /** How many flashcards it adds, and to which deck. */ cards?: number; deck?: string; /** The user had approved it together with those before it. */ together?: boolean }
export interface Chat { id: string; /** When something was last said. */ at: number; items: Item[]; turns: Turn[]; style: AiStyle; /** The tools of the user that it began with. Older chats have none. */ own?: AiTool[]; /** Claude Code works in the folder of the notes. */ full?: boolean; /** And decides itself what it may do. */ auto?: boolean }

/** So many are kept. They hold text of notes, so they stay on this device and go when the user logs out. */
export const KEEP = 30
export const titleOf = (c: Pick<Chat, 'items'>) => { const s = c.items.find(i => i.kind === 'mine')?.text.trim().split('\n')[0] ?? ''; return s.length > 90 ? s.slice(0, 89).trimEnd() + '…' : s }
/** A change that nobody decided on can no longer be decided, because the AI does not wait for it any more. */
export const settled = (c: Chat): Chat => ({ ...c, items: c.items.map(i => ((i.kind === 'proposal' || i.kind === 'tool') && i.status === 'open' ? { ...i, status: 'rejected' } : i.kind === 'tool' && i.status === 'running' ? { ...i, status: 'failed' } : i)) })
/** An answer as a part of a note, under what was asked. */
export function answerText(question: string, answer: string): string {
  const title = titleOf({ items: [{ kind: 'mine', text: question.replace(/[[\]#*_`]/g, '') }] })
  return (title ? `## ${title}\n\n` : '') + answer.trim()
}

const store = (dbName: string) => smallDb<Chat>(dbName + '-chats', 'chats', 'id')

/** The newest first. */
export const allChats = async (dbName: string) => (await store(dbName).all()).sort((a, b) => b.at - a.at)
export async function keepChat(dbName: string, chat: Chat) {
  await store(dbName).use('readwrite', s => { s.put(chat) })
  const old = (await allChats(dbName)).slice(KEEP)
  if (old.length) await store(dbName).use('readwrite', s => { for (const c of old) s.delete(c.id) })
}
export const forgetChat = (dbName: string, id: string) => store(dbName).use('readwrite', s => { s.delete(id) })
export const forgetChats = (dbName: string) => store(dbName).drop()

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
/** What was typed, but not sent yet, for each tab. Closing the panel does not lose it. */
export const drafts = new Map<string, string>()
onForget(() => drafts.clear())

/** The tabs of the chat, so that closing the panel or loading the page again does not end them. A new window starts without any. */
export interface Tab { key: string; /** The kept chat in it. */ chat: string | null }
export interface Tabs { tabs: Tab[]; /** The key of the one on the screen. */ at: string }
const KEY = 'topaz-chat:'
export function openTabs(dbName: string): Tabs {
  let saved: unknown = null
  try {
    const text = sessionStorage.getItem(KEY + dbName)
    // Before there were tabs, this was just the chat.
    if (text) saved = text.startsWith('{') ? JSON.parse(text) : { tabs: [{ key: newId(), chat: text }] }
  } catch { /* storage is blocked, or holds something else */ }
  const { tabs, at } = (saved ?? {}) as { tabs?: unknown; at?: unknown }
  const list = (Array.isArray(tabs) ? tabs as Tab[] : []).filter(x => typeof x?.key === 'string' && (typeof x.chat === 'string' || drafts.get(x.key)))
  if (!list.length) list.push({ key: newId(), chat: null })
  return { tabs: list, at: list.some(x => x.key === at) ? at as string : list.at(-1)!.key }
}
export const setOpenTabs = (dbName: string, tabs: Tabs) => { try { sessionStorage.setItem(KEY + dbName, JSON.stringify(tabs)) } catch { /* storage is blocked */ } }
/** The one next to it takes its place. One tab always stays. */
export function withoutTab(o: Tabs, key: string): Tabs {
  const i = o.tabs.findIndex(x => x.key === key)
  if (i < 0 || o.tabs.length < 2) return o
  const tabs = o.tabs.filter(x => x.key !== key)
  return { tabs, at: o.at === key ? tabs[Math.min(i, tabs.length - 1)]!.key : o.at }
}
