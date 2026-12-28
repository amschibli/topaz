import type { EditorView } from '@codemirror/view'
import type { RefObject } from 'react'
import type { useCardSettings } from '../cards/useCardSettings.ts'
import { t } from '../i18n.ts'
import type { Place } from '../pdf/place.ts'
import type { How } from '../screen.ts'
import type { Settings } from '../settings/schema.ts'
import type { Tabs } from '../tabs.ts'
import type { VaultSettings } from '../vaultSettings.ts'
import type { Vault } from '../vault.ts'

/** The server takes no larger ones. */
export const MAX_FILE = 200 * 1024 * 1024
export const errorText = (e: unknown) => (e instanceof Error ? e.message : t`Something went wrong`)

export type Ask = { title: string; label: string; value: string; submit: string; /** Any text is fine, also none. */ free?: boolean; run: (value: string) => Promise<void> | void }
export type Notice = { text: string; /** Only good to know, so it goes away by itself. */ brief?: boolean; action?: { label: string; run: () => void } }
/** One of several notes. With `create`, a new name is fine as well. */
export type Picking = { title: string; paths: string[]; run: (path: string) => void; create?: (name: string) => void }
/** Where to put the cursor after a note opens. */
export type Target = { heading?: string; /** In a PDF. */ place?: Place; at?: { from: number; to: number }; focus?: boolean }

/**
 * What the parts of the workspace share. Workspace.tsx makes it anew each time it draws, and hands it to the functions next to this file,
 * which answer with the actions they offer. So all of them always work with the current notes and settings.
 */
export interface Desk {
  vault: Vault
  dbName: string
  prefs: Settings
  vaultSettings: VaultSettings | null
  /** Says why there are no settings of the vault. */
  settingsMissing: () => void
  cardSettings: ReturnType<typeof useCardSettings>
  /** Today for tasks, and for flashcards, where a day may start later. */
  localDay: string
  day: string
  openPath: string | null
  /** The notes and PDFs on the screen, from left to right. */
  halves: string[]
  phone: boolean
  tabs: RefObject<Tabs>
  setTabs: (change: (o: Tabs) => Tabs) => void
  setHashPath: (path: string) => void
  setViewMode: (mode: { path: string; reading: boolean }) => void
  /** The editor of the open note, and those of all notes on the screen. */
  view: { readonly current: EditorView | null }
  views: RefObject<Map<string, EditorView>>
  setNotice: (notice: Notice | null) => void
  setAsk: (ask: Ask) => void
  setPicking: (picking: Picking) => void
  open: (path: string, target?: Target, how?: How) => void
  closeNote: (replace?: boolean) => void
  /** Asks for the name of a new note. */
  askNew: (value: string) => void
  /** Changes a note as if typed, so it can be undone. The position is where the cursor goes. */
  editNote: (change: (text: string, pos: number) => { text: string; pos?: number }, v?: EditorView | null) => void
  /** Changes any note. If it is on the screen, that goes through its editor. */
  changeNote: (path: string, change: (text: string) => string) => void
}
