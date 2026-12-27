import type { AiStyle, AiTool, Turn } from '../api.ts'
import { smallDb } from '../smallDb.ts'
import type { Proposal } from './tools.ts'

export type Status = 'open' | 'applied' | 'rejected' | 'undone'
/** What the chat shows. The AI service gets the turns instead. */
export type Item =
  | { kind: 'mine'; text: string }
  | { kind: 'answer'; text: string; /** The note it was saved in. */ saved?: string }
  | { kind: 'step'; text: string; path?: string }
  | { kind: 'tool'; id: string; title: string; server: string; host: string; input: string; status: 'open' | 'running' | 'done' | 'failed' | 'rejected'; result?: string }
  | { kind: 'proposal'; id: string; proposal: Proposal; before: string; after: string; status: Status }
export interface Chat { id: string; /** When something was last said. */ at: number; items: Item[]; turns: Turn[]; style: AiStyle; /** The tools of the user that it began with. Older chats have none. */ own?: AiTool[] }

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

/** The chat that is on the screen, so that closing the panel or loading the page again does not end it. A new window starts without one. */
const KEY = 'topaz-chat:'
export const openChat = (dbName: string) => { try { return sessionStorage.getItem(KEY + dbName) } catch { return null } }
export const setOpenChat = (dbName: string, id: string | null) => { try { if (id) sessionStorage.setItem(KEY + dbName, id); else sessionStorage.removeItem(KEY + dbName) } catch { /* storage is blocked */ } }
