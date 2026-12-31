import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from '@simplewebauthn/browser'
import { t, translateMessage } from './i18n.ts'
import type { DeckCopy } from './share/deck.ts'
import type { AnkiExport, AnkiNote, MediaPaths } from './cards/convert.ts'

import type { Piece as GrammarPiece, Problem as GrammarProblem } from './grammar/text.ts'
import type { Mail } from './mail/mail.ts'
import type { IssueAccount, Issues } from './tasks/issues.ts'
import type { McpServer, Mode } from './own/mcp.ts'
import type { OwnTool, ToolAnswer } from './own/ownTools.ts'
import type { Link, TodoState, Write } from './tasks/todos.ts'
import type { VaultSettings } from './vaultSettings.ts'
import type { Reminder } from './reminders/plan.ts'

export interface MailAccount { id: number; name: string; host: string; username: string; folder: string; as: 'note' | 'task' }
export interface TaskLists { on: { list: string; name: string } | null; /** Turned on for another vault. */ elsewhere?: boolean; lists: { id: string; name: string }[] | null }
/** `skipped`: it is there, but Topaz cannot use its name. */
export interface Entry { path: string; type: 'file' | 'folder' | 'skipped'; etag: string | null; size: number; modified?: number }
export interface RemoteFile { content: string; etag: string }
export type SaveResult = RemoteFile & (
  | { status: 'saved' | 'merged' | 'restored' }
  | { status: 'conflict'; conflictPath: string }
)
export type ReadResult = { path: string } & (RemoteFile | { error: string; status: number })
export interface SaveRequest { path: string; content: string; baseEtag: string | null; baseContent: string }
export type Session = { /** Whether anyone can log in with a passkey. */ passkeys?: boolean } & (
  | { state: 'setup' | 'login' }
  | { state: 'ready'; username: string; /** Looks after the other accounts. */ manages?: boolean; vaultLocked: boolean; vault: { url: string; username: string } | null })

export class ApiError extends Error {
  /** 0 means the server could not be reached. */
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

let onLoggedOut = () => {}
export const setLoggedOutHandler = (fn: () => void) => { onLoggedOut = fn }

let onOtherVault = () => {}
/** Called when the account has another vault than this window, for example because it was changed on another device. */
export const setOtherVaultHandler = (fn: () => void) => { onOtherVault = fn }
/** The name of the vault that this window shows. The server refuses requests that are meant for another one. */
let shownVault: string | null = null
export const showVault = (dbName: string | null) => { shownVault = dbName }

/** `secret` is that of a link, for someone without a login. */
async function request(method: string, url: string, body?: object, signal?: AbortSignal, secret?: string): Promise<Response> {
  const file = body instanceof Blob
  try {
    return await fetch('/api' + url, {
      method, signal,
      headers: { ...(body && { 'Content-Type': file ? 'application/octet-stream' : 'application/json' }), ...(secret && { Authorization: 'Bearer ' + secret }), ...(shownVault && { 'X-Topaz-Vault': encodeURIComponent(shownVault) }) },
      body: file ? body : body && JSON.stringify(body),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ApiError(0, t`Topaz cannot be reached at the moment. Check your connection and try again.`)
  }
}
async function call<T>(method: string, url: string, body?: object, signal?: AbortSignal, secret?: string): Promise<T> {
  const res = await request(method, url, body, signal, secret)
  const data = await res.json().catch(() => null)
  if (res.ok && data !== null) return data as T
  return fail(res, data)
}
function fail(res: Response, data: { error?: string } | null): never {
  if (res.status === 401) onLoggedOut()
  // As without a connection: what is on this device stays there and waits for its own vault.
  if (res.status === 412) { onOtherVault(); throw new ApiError(0, t`Another vault is connected now.`) }
  // No JSON means the answer came from a proxy, so Topaz itself is unreachable.
  if (data === null) throw new ApiError(0, t`Topaz cannot be reached at the moment. Check your connection and try again.`)
  throw new ApiError(res.status, res.status === 413 ? t`This is too large.` : data.error ? translateMessage(data.error) : t`That did not work. Try again.`)
}

/** The server as one vault sees it. What is left of a sync must not end up in another vault, once the window shows that one. */
export const remoteOf = (dbName: string): typeof api => new Proxy(api, {
  get: (o, k: keyof typeof api) => (...a: unknown[]) => (shownVault === dbName ? (o[k] as (...a: unknown[]) => unknown)(...a) : Promise.reject(new ApiError(0, t`Another vault is connected now.`))),
})

export type AiProvider = 'anthropic' | 'gemini' | 'openai' | 'ollama' | 'claude-code'
export const AI_NAMES: Record<AiProvider, string> = { anthropic: 'Claude', gemini: 'Gemini', openai: t`OpenAI or compatible`, ollama: 'Ollama', 'claude-code': 'Claude Code' }
/** `id` is the provider, or "own-…" for one of several servers of the user. Only those have a name. */
export interface SavedAi { id: string; name: string; provider: AiProvider; model: string; baseUrl: string; hasKey: boolean }
export interface AiStatus {
  locked: boolean
  defaultModel: string
  /** Null if this account may not use it. */
  claudeCode: 'found' | 'missing' | null
  /** Whether Claude Code may work in the folder with the notes, if the user wants it. Only in the desktop app. */
  full: boolean
  /** The one in use. */
  ai: SavedAi | null
  saved: SavedAi[]
}
export const aiName = (a: Pick<SavedAi, 'name' | 'provider'>) => a.name || AI_NAMES[a.provider]
/** With a name it is a server of the user: a new one without `id`. */
export interface AiForm { id?: string; name?: string; provider: AiProvider; model: string; baseUrl: string; apiKey: string }
export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface ChatContext { front: string; back: string; note: string; title: string; excerpt: boolean }

/** Hands over each line of a streamed answer as it arrives. */
async function stream<T>(url: string, body: object, onItem: (item: T) => void, signal?: AbortSignal) {
  const res = await request('POST', url, body, signal)
  if (!res.ok || !res.body) fail(res, await res.json().catch(() => null))
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  try {
    for (;;) {
      let part: ReadableStreamReadResult<string>
      try { part = await reader.read() } catch (e) {
        if (signal?.aborted) throw e
        throw new ApiError(0, t`The connection broke off`)
      }
      if (part.done) throw new ApiError(0, t`The connection broke off`)
      const lines = (rest + part.value).split('\n')
      rest = lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        let m: T & { error?: string; done?: boolean | number }
        try { m = JSON.parse(line) as T & { error?: string; done?: boolean | number } } catch { throw new ApiError(0, t`The connection broke off`) }
        if (m.error) throw new ApiError(502, translateMessage(m.error))
        if (m.done === true) return
        onItem(m)
      }
    }
  } finally { void reader.cancel().catch(() => {}) }
}

/** How answers should be. Must match server/src/ai.ts. */
export interface AiStyle { length: string; effort: string; language: string; instructions: string; spoken?: boolean }

const chat = (context: ChatContext, messages: ChatMessage[], style: AiStyle, onText: (t: string) => void, signal: AbortSignal) =>
  stream<{ text: string }>('/ai/chat', { context, messages, style }, m => onText(m.text), signal)

/** Must match server/src/assistant.ts. */
export type Turn =
  | { role: 'user'; text: string; open?: string; selection?: string; day?: string }
  | { role: 'assistant'; service: string; raw: unknown }
  | { role: 'tools'; results: { id: string; text: string; failed?: boolean }[] }
/** A tool of a server of the user, as the AI learns about it. */
export interface AiTool { name: string; description: string; schema: Record<string, unknown> }
export interface ToolCall { id: string; name: string; input: Record<string, unknown> }
interface Answer { answer: Turn; calls: ToolCall[] }
/** What Claude Code did in the full mode. */
export interface FullStep { tool: string; detail: string; path?: string; ok: boolean }
async function assistant(turns: Turn[], style: AiStyle, tools: AiTool[], onText: (t: string) => void, signal: AbortSignal, full?: (s: FullStep) => void, auto = false): Promise<Answer> {
  let answer: Answer | undefined
  await stream<{ text: string } | { step: FullStep } | Answer>('/ai/assistant', { turns, style, tools, ...(full && { full: true, auto }) }, m => { if ('answer' in m) answer = m; else if ('step' in m) full?.(m.step); else onText(m.text) }, signal)
  if (!answer) throw new ApiError(0, t`The connection broke off`)
  return answer
}

/** Must match server/src/caldav.ts. */
/** `account` is the name of another account, if it is not next to the notes. */
/** What the AI suggests as the outcome of a meeting. */
/** Whether the notes cover a learning goal, with the numbers of the passages where it is, counted from 1. */
/** The tasks of an old exam. Without points, the exam does not say how many there are. */
export interface PaperTasks { title: string; minutes: number | null; tasks: { number: string; text: string; points: number | null; solution: string }[] }
export interface PaperCheck { points: number; good: string; missing: string; cards: { front: string; back: string }[] }
export interface GoalCheck { state: 'covered' | 'partly' | 'missing'; missing: string; sources: number[] }
export interface Minutes { summary: string[]; decisions: string[]; tasks: { text: string; who: string; due: string }[] }
/** Its events are in a file next to the notes. */
export const OWN_CALENDAR = 'own/events'
export interface CalendarInfo { id: string; name: string; color: string; writable: boolean; account?: string }
export interface CalendarAccount { id: number; name: string; url: string; username: string; readOnly: boolean }
/** A calendar behind a link. The link itself stays on the server. */
export interface CalendarLink { id: number; name: string; host: string }
export interface EventFile { calendar: string; id: string; etag: string; ics: string; /** Not in the calendar yet, only on this device. */ waiting?: boolean }
/** `calendars` is null if the vault is not in Nextcloud and there is no other account. */
export interface CalendarData { calendars: CalendarInfo[] | null; events: EventFile[]; failed: string[] }

export interface Passkey { id: string; name: string; host: string; created: number; used: number | null }
export interface Share { id: number; path: string; created: number; expires: number; opened: number; last: number | null; secret: string }
export interface DeckLink { id: number; deck: string; name: string; cards: number; created: number; updated: number; expires: number; opened: number; last: number | null; secret: string }
/** Another account on this server. */
export interface Person { id: number; username: string; seen: number | null; here: boolean }
/** With a name it is for a new password of that person. */
export interface OpenInvite { id: number; username: string | null; created: number; expires: number }
export interface AccessToken { id: number; name: string; add: boolean; read: boolean; note: string; folder: string; created: number; expires: number | null; used: number | null; usedFrom: string | null }
export interface NewToken { name: string; add: boolean; read: boolean; note: string; folder: string; days: number; zone: string; password: string }
/** Must match server/src/backup.ts. */
export interface BackupStatus { on: boolean; running: boolean; last: { at: number; notes: number; others: number; bytes: number } | null; kept: number; problem: string | null
  offsite: { place: string; form: Pick<OffsiteForm, 'kind' | 'url' | 'folder'>; username: string; keep: number; every: number; whole: boolean | null; running: boolean; last: { at: number; bytes: number; name: string } | null; problem: string | null } | null
  whole: 'always' | 'choice' | 'never' }
export interface OffsiteForm { kind: 'same' | 'nextcloud' | 'webdav'; url: string; username: string; password: string; folder: string; passphrase: string; keep: number; every: number; whole?: boolean; accountPassword: string }

/** Must match server/src/store.ts. What is written in a picture or PDF file, page by page. Null is a scanned page that nobody has read yet. No pages: the file cannot be read. */
export interface FileText { rev: number; path: string; etag: string; size: number; at: number; pages: (string | null)[] }
export interface Version { id: number; at: number }
export interface DeletedNote extends Version { path: string }
export interface DeletedFile { id: number; path: string; at: number; size: number }
/** For each day the number of answers, and how many of them were "Again". */
/** A device that is logged in. `created` is 0 if it is from before Topaz kept a list. */
export interface Login { id: string; here: boolean; device: string; address: string; how: 'password' | 'passkey'; created: number; seen: number; known: boolean }
export type DayCounts = Record<string, [count: number, again: number, seconds?: number]>

interface ImportedDeck { notes: AnkiNote[]; media: MediaPaths; missingMedia: number }
async function importDeck(file: Blob, onProgress: (done: number, total: number) => void): Promise<ImportedDeck> {
  let result: ImportedDeck | undefined
  await stream<{ done: number; total: number } | { result: ImportedDeck }>('/apkg/import', file, m => {
    if ('result' in m) result = m.result
    else onProgress(m.done, m.total)
  })
  if (!result) throw new ApiError(0, t`The connection broke off`)
  return result
}

const q = encodeURIComponent
export const api = {
  session: () => call<Session>('GET', '/session'),
  setup: (b: { code: string; username: string; password: string }) => call('POST', '/setup', b),
  login: (b: { username: string; password: string }) => call('POST', '/login', b),
  logout: () => call('POST', '/logout'),
  logoutOthers: () => call('POST', '/logout-others'),
  logins: () => call<Login[]>('GET', '/logins'),
  endLogin: (id: string) => call('DELETE', `/logins?id=${q(id)}`),
  knowLogin: (id: string) => call('POST', '/logins/known', { id }),
  /** `copies` is where encrypted copies of the backup go on being sent. */
  changePassword: (current: string, next: string, removeKeys: boolean) => call<{ copies: string | null }>('POST', '/password', { current, next, removeKeys }),
  people: () => call<{ users: Person[]; invites: OpenInvite[] }>('GET', '/users'),
  invitePerson: (password: string, user?: number) => call<{ secret: string }>('POST', '/invites', { password, user }),
  removeInvite: (id: number) => call('DELETE', `/invites?id=${id}`),
  /** Answers in which folder of the server the notes are now, if there are any. */
  removePerson: (id: number, password: string) => call<{ kept: string | null }>('POST', '/users/remove', { id, password }),
  invite: (secret: string) => call<{ username: string | null }>('GET', '/invite', undefined, undefined, secret),
  useInvite: (secret: string, b: { username?: string; password: string }) => call('POST', '/invite', b, undefined, secret),
  passkeyLoginOptions: () => call<PublicKeyCredentialRequestOptionsJSON>('POST', '/login/passkey/options', {}),
  passkeyLogin: (response: AuthenticationResponseJSON) => call('POST', '/login/passkey', { response }),
  passkeys: () => call<Passkey[]>('GET', '/passkeys'),
  passkeyOptions: (password: string) => call<PublicKeyCredentialCreationOptionsJSON>('POST', '/passkeys/options', { password }),
  addPasskey: (name: string, response: RegistrationResponseJSON) => call('POST', '/passkeys', { name, response }),
  removePasskey: (id: string) => call('DELETE', `/passkeys?id=${q(id)}`),
  tokens: () => call<AccessToken[]>('GET', '/tokens'),
  addToken: (k: NewToken) => call<{ token: string }>('POST', '/tokens', k),
  removeToken: (id: number) => call('DELETE', `/tokens?id=${id}`),
  backup: () => call<BackupStatus>('GET', '/backup'),
  startBackup: () => call<BackupStatus>('POST', '/backup', {}),
  setOffsite: (form: OffsiteForm) => call<BackupStatus>('PUT', '/backup/offsite', form),
  removeOffsite: () => call<BackupStatus>('DELETE', '/backup/offsite'),
  preferences: () => call<unknown>('GET', '/preferences'),
  savePreferences: (changes: Record<string, unknown>) => call('PATCH', '/preferences', changes),
  connectVault: (b: { kind: string; url?: string; username?: string; password?: string; folder?: string }) => call('PUT', '/vault', b),
  tree: (full: boolean) => call<Entry[]>('GET', full ? '/tree?full=1' : '/tree'),
  read: (paths: string[]) => call<ReadResult[]>('POST', '/read', { paths }),
  save: (b: SaveRequest) => call<SaveResult>('PUT', '/file', b),
  createFolder: (path: string) => call('POST', '/folder', { path }),
  move: (from: string, to: string) => call('POST', '/move', { from, to }),
  moveFolder: (from: string, to: string) => call('POST', '/move-folder', { from, to }),
  removeFolder: (path: string) => call('DELETE', `/folder?path=${q(path)}`),
  cardSettings: () => call<{ settings: unknown }>('GET', '/card-settings'),
  vaultSettings: () => call<VaultSettings>('GET', '/vault-settings'),
  attach: (path: string, file: Blob) => call<{ path: string }>('POST', `/attachment?path=${q(path)}`, file),
  checkGrammar: (what: { pieces: GrammarPiece[]; language: string; variants: string[]; picky: boolean; mother: string }) => call<{ language: string; problems: GrammarProblem[] }>('POST', '/grammar', what),
  taskLists: () => call<TaskLists>('GET', '/todos/lists'),
  countTodos: (list: string) => call<{ open: number }>('GET', `/todos/count?list=${encodeURIComponent(list)}`),
  useTaskList: (list: string | null) => call('POST', '/todos/on', { list }),
  leaveTaskList: () => call('DELETE', '/todos'),
  todos: (tz: string) => call<{ on: false } | ({ on: true } & TodoState)>('GET', `/todos?tz=${encodeURIComponent(tz)}`),
  saveTodos: (o: { version: number; links: Link[]; writes: Write[]; tz: string }) => call<{ version: number; failed: string[]; problem?: string }>('POST', '/todos', o),
  mailAccounts: () => call<MailAccount[]>('GET', '/mail-accounts'),
  mailFolders: (a: { host: string; port: string; username: string; password: string }) => call<{ folders: string[] }>('POST', '/mail-accounts/folders', a),
  addMailAccount: (a: { host: string; port: string; username: string; password: string; name: string; folder: string; as: string; all: boolean }) => call<{ count: number }>('POST', '/mail-accounts', a),
  removeMailAccount: (id: number) => call('DELETE', `/mail-accounts?id=${id}`),
  mails: (fresh: boolean) => call<{ accounts: number; mails: Mail[]; failed: { name: string; error: string }[] }>('GET', '/mails' + (fresh ? '?fresh=1' : '')),
  mailDone: (account: number, uid: number) => call('POST', '/mails/done', { account, uid }),
  async mailFile(account: number, uid: number, n: number): Promise<Blob> {
    const res = await fetch(`/api/mails/file?account=${account}&uid=${uid}&n=${n}`).catch(() => { throw new ApiError(0, t`Topaz cannot be reached at the moment. Check your connection and try again.`) })
    if (!res.ok) throw new ApiError(res.status, t`That did not work. Try again.`)
    return res.blob()
  },
  issues: (fresh: boolean) => call<Issues>('GET', '/issues' + (fresh ? '?fresh=1' : '')),
  issueAccounts: () => call<IssueAccount[]>('GET', '/issue-accounts'),
  addIssueAccount: (a: { service: string; name: string; url: string; token: string }) => call<{ count: number }>('POST', '/issue-accounts', a),
  removeIssueAccount: (id: number) => call('DELETE', `/issue-accounts?id=${id}`),
  ownTools: () => call<OwnTool[]>('GET', '/own-tools'),
  plugins: () => call<{ code: string; on: boolean }[]>('GET', '/plugins'),
  installPlugin: (code: string) => call<{ ok: true }>('PUT', '/plugins', { code }),
  switchPlugin: (id: string, on: boolean) => call<{ ok: true }>('POST', '/plugins/switch', { id, on }),
  removePlugin: (id: string) => call<{ ok: true }>('DELETE', '/plugins?id=' + encodeURIComponent(id)),
  pluginData: (id: string) => call<{ data: string }>('GET', '/plugins/data?id=' + encodeURIComponent(id)),
  setPluginData: (id: string, data: string) => call<{ ok: true }>('PUT', '/plugins/data', { id, data }),
  saveOwnTool: (o: Omit<OwnTool, 'id' | 'secret'> & { id?: number; secret: string }) => call<{ id: number; /** The saved secret could not be kept. */ lost: boolean }>('POST', '/own-tools', o),
  removeOwnTool: (id: number) => call('DELETE', `/own-tools?id=${id}`),
  runOwnTool: (o: { id: number; input: Record<string, string>; selection?: string; note?: { name: string; text: string } }, signal: AbortSignal) => call<ToolAnswer>('POST', '/own-tools/run', o, signal),
  mcpServers: () => call<McpServer[]>('GET', '/mcp-servers'),
  addMcpServer: (s: { name: string; url: string; token: string }) => call<{ count: number; skipped: number }>('POST', '/mcp-servers', s),
  refreshMcpServer: (id: number) => call<{ added: number; changed: number; removed: number; skipped: number }>('POST', '/mcp-servers/refresh', { id }),
  setMcpMode: (id: number, tool: string, mode: Mode) => call('PATCH', '/mcp-servers', { id, tool, mode }),
  removeMcpServer: (id: number) => call('DELETE', `/mcp-servers?id=${id}`),
  callMcpTool: (tool: string, input: Record<string, unknown>, signal: AbortSignal) => call<{ text: string; failed: boolean }>('POST', '/mcp-servers/call', { tool, input }, signal),
  testGrammar: () => call<{ languages: number }>('GET', '/grammar'),
  /** Only if the server still has the version with this ETag. `text` is the number of the text that was read from it. */
  replaceFile: (path: string, etag: string, file: Blob) => call<{ etag: string; size: number; text: { rev: number; at: number } | null }>('PUT', `/attachment?path=${q(path)}&etag=${q(etag)}`, file),
  removeFile: (path: string, etag: string) => call('DELETE', `/attachment?path=${q(path)}&etag=${q(etag)}`),
  importDeck,
  exportDeck: async (deck: AnkiExport) => {
    const res = await request('POST', '/apkg/export', deck)
    if (!res.ok) fail(res, await res.json().catch(() => null))
    return { blob: await res.blob(), name: /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'topaz.apkg' }
  },
  ai: () => call<AiStatus>('GET', '/ai'),
  aiModels: (b: AiForm) => call<{ models: string[] }>('POST', '/ai/models', b),
  saveAi: (b: AiForm) => call<{ id: string }>('PUT', '/ai', b),
  useAi: (id: string) => call('POST', '/ai/use', { id }),
  embed: async (ai: string, model: string, kind: 'note' | 'query', texts: string[], signal: AbortSignal) => {
    const r = await call<{ dims: number; vectors: string }>('POST', '/ai/embed', { ai, model, kind, texts }, signal)
    return { dims: r.dims, rows: Int8Array.from(atob(r.vectors), c => c.charCodeAt(0)) }
  },
  transcribe: (ai: string, model: string, language: string, wav: Blob, signal: AbortSignal) => call<{ text: string }>('POST', `/ai/transcribe?ai=${q(ai)}&model=${q(model)}&language=${q(language)}`, wav, signal),
  readPicture: (ai: string, model: string, jpeg: Blob, signal: AbortSignal) => call<{ text: string }>('POST', `/ai/read-picture?ai=${q(ai)}&model=${q(model)}`, jpeg, signal),
  fileTexts: (since: number) => call<{ texts: FileText[]; revs: number[]; more: boolean }>('GET', `/file-texts?since=${since}`),
  putFileText: (x: Omit<FileText, 'rev' | 'at'>) => call<{ rev: number; at: number }>('PUT', '/file-texts', x),
  forgetFileTexts: (paths?: string[]) => call('POST', '/file-texts/forget', { paths }),
  removeAi: (id: string) => call('DELETE', `/ai?id=${encodeURIComponent(id)}`),
  /** From a note, or from passages of a document. Then `source` says which one, counted from 1. */
  examSummary: (topic: string, passages: string[], style: AiStyle, signal: AbortSignal) => call<{ parts: { heading: string; points: { text: string; sources: number[] }[] }[] }>('POST', '/ai/summary', { topic, passages, style }, signal),
  objectives: (goals: string[], passages: string[], style: AiStyle, signal: AbortSignal) => call<{ goals: (GoalCheck | null)[] }>('POST', '/ai/objectives', { goals, passages, style }, signal),
  paper: (files: { name: string; text: string }[], style: AiStyle, signal: AbortSignal) => call<PaperTasks>('POST', '/ai/paper', { files, style }, signal),
  checkPaper: (tasks: { text: string; points: number; solution: string; answer: string }[], style: AiStyle, signal: AbortSignal) => call<{ checks: (PaperCheck | null)[] }>('POST', '/ai/paper/check', { tasks, style }, signal),
  minutes: (title: string, day: string, note: string, style: AiStyle, signal: AbortSignal) => call<Minutes>('POST', '/ai/minutes', { title, day, note, style }, signal),
  draftCards: (from: { note: string } | { passages: string[] }, existing: string[], style: AiStyle, signal: AbortSignal) => call<{ cards: { front: string; back: string; source?: number | null }[] }>('POST', '/ai/cards', { ...from, existing, style }, signal),
  chat,
  calendar: async (from: Date, to: Date): Promise<CalendarData> => {
    const data = await call<CalendarData>('GET', `/calendar?from=${from.toISOString()}&to=${to.toISOString()}`)
    // The one that needs no account has no name of its own.
    return { ...data, calendars: data.calendars && data.calendars.map(c => (c.id === OWN_CALENDAR ? { ...c, name: t`My calendar` } : c)), failed: data.failed.map(n => (n === 'My calendar' ? t`My calendar` : n)) }
  },
  shares: () => call<Share[]>('GET', '/shares'),
  addShare: (path: string, days: number) => call<{ id: number; secret: string }>('POST', '/shares', { path, days }),
  sharedDecks: () => call<DeckLink[]>('GET', '/shared-decks'),
  /** With an `id`, the cards behind this link are replaced. */
  saveSharedDeck: (d: { id?: number; deck: string; name: string; days?: number } & DeckCopy) => call<{ id: number; secret: string }>('POST', '/shared-decks', d),
  removeSharedDeck: (id: number) => call<object>('DELETE', `/shared-decks?id=${id}`),
  removeShare: (id: number) => call<object>('DELETE', `/shares?id=${id}`),
  calendarAccounts: () => call<CalendarAccount[]>('GET', '/calendar-accounts'),
  addCalendarAccount: (a: Omit<CalendarAccount, 'id'> & { password: string }) => call<{ calendars: string[] }>('POST', '/calendar-accounts', a),
  removeCalendarAccount: (id: number) => call<object>('DELETE', `/calendar-accounts?id=${id}`),
  calendarLinks: () => call<CalendarLink[]>('GET', '/calendar-links'),
  addCalendarLink: (l: { name: string; url: string }) => call<{ name: string }>('POST', '/calendar-links', l),
  removeCalendarLink: (id: number) => call<object>('DELETE', `/calendar-links?id=${id}`),
  /** Null if it is gone. */
  event: (calendar: string, id: string) => call<{ event: { etag: string; ics: string } | null }>('GET', `/calendar/event?${new URLSearchParams({ calendar, id })}`),
  /** Answers with the new version, if the server says it. */
  saveEvent: (e: { calendar: string; id: string; etag: string | null; ics: string }) => call<{ etag?: string | null }>('PUT', '/calendar/event', e),
  /** Ends one series and begins another. Both, or nothing. */
  splitEvent: (e: EventFile, next: { id: string; ics: string }) => call<object>('PUT', '/calendar/event/split', { ...e, next }),
  removeEvent: (e: EventFile) => call<object>('DELETE', `/calendar/event?${new URLSearchParams({ calendar: e.calendar, id: e.id, etag: e.etag })}`),
  assistant,
  improveCard: (card: { front: string; back: string; others: { front: string; back: string }[]; note: string; title: string }, style: AiStyle, signal: AbortSignal) => call<{ reason: string; cards: { front: string; back: string }[] }>('POST', '/ai/improve', { ...card, style }, signal),
  /** For each note the texts from when its cards were written, and which one belongs to which card. */
  firstVersions: (notes: { path: string; cards: string[] }[]) => call<{ path: string; texts: string[]; of: (number | null)[] }[]>('POST', '/versions/first', { notes }),
  versions: (path: string) => call<Version[]>('GET', `/versions?path=${q(path)}`),
  version: (id: number) => call<{ content: string }>('GET', `/version?id=${id}`),
  deletedNotes: () => call<DeletedNote[]>('GET', '/deleted'),
  deletedFiles: () => call<DeletedFile[]>('GET', '/deleted-files'),
  restoreFile: (id: number) => call<{ path: string }>('POST', '/deleted-files/restore', { id }),
  /** For good. */
  clearDeletedFile: (id: number) => call('DELETE', `/deleted-files?id=${id}`),
  reminders: () => call<{ publicKey: string; devices: number; on: boolean }>('GET', '/reminders'),
  setReminders: (group: 'plan' | 'focus' | 'backup' | 'expiry' | 'events', list: Reminder[]) => call('PUT', '/reminders', { group, list }),
  addDevice: (d: { endpoint: string; p256dh: string; auth: string; language: string }) => call('PUT', '/reminders/device', d),
  removeDevice: () => call('DELETE', '/reminders/device'),
  testReminder: (r: Omit<Reminder, 'at'>) => call('POST', '/reminders/test', r),
  reviews: (device: string, days: DayCounts) => call<DayCounts>('POST', '/reviews', { device, days }),
  keepDeleted: (path: string, content: string) => call('POST', '/deleted', { path, content }),
  remove: (path: string, etag: string) => call('DELETE', `/file?path=${q(path)}&etag=${q(etag)}`),
}
