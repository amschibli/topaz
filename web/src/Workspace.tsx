import { t } from './i18n.ts'
import { alone, beforeClosing, desktop, phoneApp } from './desktop.ts'
import { useCopies } from './phone/useCopies.ts'
import type { EditorView } from '@codemirror/view'
import { ArrowLeft, BookOpen, CloudOff, Columns2, Combine, Copy, Download, Ellipsis, EyeOff, FileDiff, FoldHorizontal, FolderInput, GalleryVerticalEnd, History as HistoryIcon, ImagePlus, LayoutTemplate, ListCollapse, Maximize2, Mic, Minimize2, NotebookPen, PanelLeft, PanelRight, PenLine, Pin, PinOff, Play, Printer, Scissors, Search, Share2, Signature, Sparkles, SquarePen, StickyNote, Trash2, UnfoldHorizontal, Waypoints, Wrench, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { forgetChats } from './ai/chats.ts'
import { isPicture } from './fileTexts.ts'
import { useFileTexts } from './useFileTexts.ts'
import { useMails } from './mail/useMails.ts'
import { pending, usePendingMarks } from './pdf/pending.ts'
import { forgetIssues, taskOf, type Issue } from './tasks/issues.ts'
import { useTodos } from './tasks/useTodos.ts'
import { setDrawingOpener, setPictureText } from './viewer.ts'
import { lastPaper } from './drawing/paper.ts'
import { InkBar } from './ink/InkBar.tsx'
import { InkStore } from './ink/store.ts'
import { inkTools } from './ink/tools.ts'
import { appendText } from './capture.ts'
import { attachmentFolder } from './vaultSettings.ts'
import { readDrawing, svgOf, withoutPicture, withPicture } from './drawing/drawing.ts'
import { besideName, keepDraft, keptDraft, replaced, type Draft } from './drawing/save.ts'
import { useMeaning } from './useMeaning.ts'
import { api, remoteOf, showVault } from './api.ts'
import { DraftStore } from './QuickNote.tsx'
import { BESIDE, closeCardChat } from './cards/beside.ts'
import { forgetReviews, syncReviews } from './cards/log.ts'
import { deckTree, questionsOf } from './cards/deck.ts'
import { parseNote } from './cards/parse.ts'
import { canSpeak } from './voice.ts'
import { LoginNotice } from './LoginNotice.tsx'
import { checkOf, dueChecks, markChecked } from './checks.ts'
import type { Start as SummaryStart } from './learn/NotesFrom.tsx'
import { hasSnippets } from './snippets.ts'
import { allExpiries, renew } from './expiry.ts'
import { ExpiryNotice } from './ExpiryNotice.tsx'
import { codeBlocks, startWith, type Part } from './compare.ts'
import type { Passage } from './cards/DraftCards.tsx'
import { today } from './cards/schedule.ts'
import { useCardSettings } from './cards/useCardSettings.ts'
import { allTags, aliasesOf } from './meta.ts'
import { formatDate } from '../../shared/dates.ts'
import { Home } from './Home.tsx'
import { editing, loadEditor } from './editing.ts'
import { later, loadRest, PageLoads } from './later.tsx'
import { folderOf, hashOf as hashFor, isAttachment, isBase, isCanvas, isDocument, isEditable, isPage, isPdf, nameOf, nextcloudLink } from './links.ts'
import { countWords, outlineOf } from './outline.ts'
import { Palette } from './Palette.tsx'
import { Pick, PickFolder } from './Pick.tsx'
import { into } from './files.ts'
import { useOfflineFiles } from './offlineFiles.ts'
import { onUpdateReady } from './pwa.ts'
import { Rail, type View } from './Rail.tsx'
import type { Reader } from './Reading.tsx'
import { addRecent, recentNotes } from './recent.ts'
import { lastDays } from './learn/journal.ts'
import { placeText, readPlace, type Mark } from './pdf/place.ts'
import { onQueries } from './queries.ts'
import type { BaseFile } from './bases/base.ts'
import { inbox } from './clip/inbox.ts'
import { Recorder, recorder } from './recording/recorder.ts'
import { RecordingBar } from './recording/RecordingBar.tsx'
import { RunBar } from './runs/RunBar.tsx'
import { finishRun, isRunbook, runOf, stepsOf, type Step } from './runs/runs.ts'
import { isPhone, onPhone, type How } from './screen.ts'
import { Welcome } from './Welcome.tsx'
import { SimpleBar } from './simple/SimpleBar.tsx'
import { find as search } from './search.ts'
import { comboOf, keyOf, type Command } from './settings/keys.ts'
import { hasOwnColors } from './settings/schema.ts'
import { commandOn, isOn, isShown, type Area, type Part as Shown } from './settings/areas.ts'
import { isDark, settings, useActive } from './settings/store.ts'
import { toggleWidth, useWide } from './width.ts'
import { PluginPanel } from './plugins/PluginPanel.tsx'
import { plugins, usePlugins } from './plugins/plugins.ts'
import type { Desk as PluginDesk } from './plugins/host.ts'
import { LOGGED_IN } from './settings/useAction.ts'
import { forgetOwnTools, forText, OWN_START, placed, spotAt, useOwnTools, type OwnTool } from './own/ownTools.ts'
import type { Source } from './own/RunTool.tsx'
import { scratchPath } from './scratch.ts'
import { Scratchpad } from './Scratchpad.tsx'
import { Sidebar } from './Sidebar.tsx'
import { TabBar } from './TabBar.tsx'
import { beside, close, existing, keepTabs, moved, readTabs, unsplit, visit, type Tabs } from './tabs.ts'
import { isBoard } from './tasks/board.ts'
import { openTasks, withPriority } from './tasks/tasks.ts'
import type { Planning } from './calendar/CalendarDialogs.tsx'
import { eventNotes, findLesson, isMeeting } from './calendar/lessons.ts'
import { toRepeat } from './learn/LessonsToday.tsx'
import { useCopyAhead } from './calendar/kept.ts'
import { isStuck, outbox, useOutbox } from './calendar/outbox.ts'
import { OutboxNotice } from './calendar/OutboxNotice.tsx'
import { withMinutes } from './recording/minutes.ts'
import { onFill } from './clipboard.ts'
import { forAi } from './ai/hide.ts'
import { NameNotice } from './workspace/NameNotice.tsx'
import { SecretNotice } from './SecretNotice.tsx'
import { StorageNotice } from './StorageNotice.tsx'
import { Crash } from './Crash.tsx'
import { backupWarning } from './settings/backupWarning.ts'
import { ExamDay } from './learn/ExamDay.tsx'
import { FocusBar } from './learn/FocusBar.tsx'
import { isReviewed, reviewOf } from './learn/notes.ts'
import { explainMyself, lookBack, repeatLessons, testMe, type Ask as AiAsk } from './learn/prompts.ts'
import { ReminderSync } from './reminders/ReminderSync.tsx'
import { effectiveSettings, useStoredSettings, type VaultSettings } from './vaultSettings.ts'
import { isWaiting, Vault, type VaultNotice } from './vault.ts'
import { dayName } from './when.ts'
import type { LinkHost } from './wikilinks.ts'
import { adding } from './workspace/adding.ts'
import { canPickFolders } from './upload.ts'
import { cardsFromHash, eventFromHash, goToStart, graphFromHash, pageFromHash, pathFromHash, placeFromHash } from './workspace/address.ts'
import { AskDialog } from './workspace/AskDialog.tsx'
import { NewNote } from './workspace/NewNote.tsx'
import { errorText, type Ask, type Desk, type Notice, type Picking, type Target } from './workspace/desk.ts'
import { Divider } from './workspace/Divider.tsx'
import { SPLIT_START } from './reshape.ts'
import { notesIn } from './book/order.ts'
import { filing } from './workspace/filing.ts'
import { reshaping, type Splitting } from './workspace/reshaping.ts'
import { quoting } from './workspace/quoting.ts'
import { ticking } from './workspace/ticking.ts'

const PaneLoads = <section className="pane"><PageLoads /></section>
// What the home page does not need. The order is that in which it is loaded when nothing else is going on.
const Pane = later(async () => (await loadEditor()).Pane, PaneLoads)
const Details = later(async () => (await import('./Details.tsx')).Details)
const Tasks = later(async () => (await import('./tasks/Tasks.tsx')).Tasks, <PageLoads />)
const Decks = later(async () => (await import('./cards/Decks.tsx')).Decks, <PageLoads />)
const Review = later(async () => (await import('./cards/Review.tsx')).Review, <PageLoads />)
const Exam = later(async () => (await import('./cards/Exam.tsx')).Exam, <PageLoads />)
const Listen = later(async () => (await import('./cards/Listen.tsx')).Listen, <PageLoads />)
const Learn = later(async () => (await import('./learn/Learn.tsx')).Learn, <PageLoads />)
const Calendar = later(async () => (await import('./calendar/Calendar.tsx')).Calendar, <PageLoads />)
const Chats = later(async () => (await import('./ai/Chats.tsx')).Chats)
const SettingsWindow = later(async () => (await import('./settings/SettingsWindow.tsx')).SettingsWindow)
const LinkPreview = later(async () => (await import('./LinkPreview.tsx')).LinkPreview)
const OcclusionDialog = later(async () => (await import('./cards/OcclusionDialog.tsx')).OcclusionDialog)
const DraftCards = later(async () => (await import('./cards/DraftCards.tsx')).DraftCards)
const Graph = later(async () => (await import('./Graph.tsx')).Graph, <PageLoads />)
const Cleanup = later(async () => (await import('./Cleanup.tsx')).Cleanup, <PageLoads />)
const History = later(async () => (await import('./History.tsx')).History)
const Deleted = later(async () => (await import('./History.tsx')).Deleted)
const RunTool = later(async () => (await import('./own/RunTool.tsx')).RunTool)
const Fill = later(async () => (await import('./Fill.tsx')).Fill)
const PictureText = later(async () => (await import('./PictureText.tsx')).PictureText)
const Summary = later(async () => (await import('./learn/Summary.tsx')).Summary)
const Snippets = later(async () => (await import('./Snippets.tsx')).Snippets)
const SplitDialog = later(async () => (await import('./Reshape.tsx')).SplitDialog)
const BookDialog = later(async () => (await import('./book/BookDialog.tsx')).BookDialog)
const MergeDialog = later(async () => (await import('./Reshape.tsx')).MergeDialog)
const Compare = later(async () => (await import('./Compare.tsx')).Compare)
const ReplaceAll = later(async () => (await import('./ReplaceAll.tsx')).ReplaceAll)
const NewCardDialog = later(async () => (await import('./simple/NewCardDialog.tsx')).NewCardDialog)
const DrawingDialog = later(async () => (await import('./drawing/DrawingDialog.tsx')).DrawingDialog)
const TableDialog = later(async () => (await import('./bases/TableDialog.tsx')).TableDialog)
const ShareDialog = later(async () => (await import('./share/ShareDialog.tsx')).ShareDialog)
const ClipDialog = later(async () => (await import('./clip/ClipDialog.tsx')).ClipDialog)
const CalendarDialogs = later(async () => (await import('./calendar/CalendarDialogs.tsx')).CalendarDialogs)
const WeekReview = later(async () => (await import('./learn/WeekReview.tsx')).WeekReview)
const Objectives = later(async () => (await import('./learn/Objectives.tsx')).Objectives)
const OldExam = later(async () => (await import('./learn/OldExam.tsx')).OldExam, <PageLoads />)
const OutboxDialog = later(async () => (await import('./calendar/OutboxDialog.tsx')).OutboxDialog)
const MinutesDialog = later(async () => (await import('./recording/MinutesDialog.tsx')).MinutesDialog)
const TranscribeDialog = later(async () => (await import('./recording/TranscribeDialog.tsx')).TranscribeDialog)
const PdfPane = later(async () => (await import('./pdf/PdfPane.tsx')).PdfPane, PaneLoads)
const OfficePane = later(async () => (await import('./office/OfficePane.tsx')).OfficePane, PaneLoads)
const FilePane = later(async () => (await import('./FilePane.tsx')).FilePane, PaneLoads)
/** Long enough for the home page to be there and the first sync to have begun. */
const CALM = 2500
const NARROW = matchMedia('(min-width: 721px) and (max-width: 1100px)')
const onNarrow = (fn: () => void) => { NARROW.addEventListener('change', fn); return () => NARROW.removeEventListener('change', fn) }
const readVaultSettings = (raw: unknown) => raw as VaultSettings

interface Props { username: string; address: string; dbName: string; /** `close` ends everything that uses the storage of this device. */ onLogout: (close: () => Promise<void>) => Promise<void>; onChangeVault?: () => void }

export function Workspace(p: Props) {
  const [vault, setVault] = useState<Vault | null>(null)
  const [error, setError] = useState('')
  useState(() => goToStart(p.dbName))
  useEffect(() => {
    let v: Vault | null = null
    let gone = false
    void navigator.storage?.persist?.()
    showVault(p.dbName)
    Vault.open(p.dbName, remoteOf(p.dbName)).then(
      opened => { if (gone) void opened.close(); else { v = opened; setVault(opened) } },
      () => setError(t`This browser does not allow Topaz to store notes. Private windows often block this.`),
    )
    return () => { gone = true; showVault(null); void v?.close() }
  }, [p.dbName])
  if (!vault) return <main className="gate">{error && <p role="alert">{error}</p>}</main>
  return <Notes {...p} vault={vault} />
}

function Notes({ vault, username, address, dbName, onLogout, onChangeVault }: Props & { vault: Vault }) {
  useSyncExternalStore(vault.subscribe, () => `${vault.listVersion} ${JSON.stringify(vault.state)} ${vault.waiting} ${vault.missing.length}`)
  const [hashPath, setHashPath] = useState(pathFromHash)
  const [pdfPlace, setPdfPlace] = useState(placeFromHash)
  const [cards, setCards] = useState(cardsFromHash)
  const [graph, setGraph] = useState(graphFromHash)
  const [page, setPage] = useState(pageFromHash)
  /** The boards that are shown as text. */
  const [boardText, setBoardText] = useState<ReadonlySet<string>>(new Set())
  const cardSettings = useCardSettings(dbName)
  const { settings: obsidianSettings, error: settingsError } = useStoredSettings('topaz-vault:', dbName, api.vaultSettings, readVaultSettings)
  const prefs = useActive()
  const on = (area: Area) => isOn(prefs, area)
  const has = (part: Shown) => isShown(prefs, part)
  const { simple } = prefs
  /** The question of a flashcard that is being written, or null. */
  const [newCard, setNewCard] = useState<{ path: string; front: string } | null>(null)
  const vaultSettings = useMemo(() => effectiveSettings(obsidianSettings, prefs), [obsidianSettings, prefs])
  /** The notes whose view was switched by hand, and to what. */
  const [viewModes, setViewModes] = useState<ReadonlyMap<string, boolean>>(new Map())
  const setViewMode = useCallback(({ path, reading }: { path: string; reading: boolean }) => setViewModes(m => new Map(m).set(path, reading)), [])
  /** A new folder, to show it in the sidebar. */
  const [reveal, setReveal] = useState<string | null>(null)
  /** Where something is to go. */
  const [choosing, setChoosing] = useState<{ title: string; folders: string[]; run: (folder: string) => void } | null>(null)
  const offlineFiles = useOfflineFiles(vault, dbName)
  useSyncExternalStore(offlineFiles.subscribe, () => offlineFiles.folders)
  /** A question for the AI that was chosen outside of the chat. */
  const [asked, setAsked] = useState<AiAsk | null>(null)
  const [focusMode, setFocusMode] = useState(false)
  const wide = useWide()
  useEffect(() => { if (!prefs.aiKeepChats) forgetChats(dbName).catch(() => { /* storage is blocked, so there are none */ }) }, [dbName, prefs.aiKeepChats])
  const meaning = useMeaning(vault, dbName, prefs)
  const texts = useFileTexts(vault, dbName, prefs)
  const unsentMarks = usePendingMarks(vault, dbName, texts)
  /** The picture or page whose text is shown. */
  const [showText, setShowText] = useState<{ path: string; page?: number } | null>(null)
  useEffect(() => {
    setPictureText(address => { const path = [...vault.files.keys()].find(p => isPicture(p) && vault.fileUrl(p) === address); if (path) setShowText({ path }) })
    return () => setPictureText(null)
  }, [vault])
  /** A command with placeholders that is about to be copied. */
  const [filling, setFilling] = useState<{ code: string; done: (copied: boolean) => void } | null>(null)
  useEffect(() => onFill(code => new Promise(done => setFilling({ code, done }))), [])
  /** The list of commands and notes, and where a note chosen from it goes. */
  const [palette, setPalette] = useState<How | null>(null)
  const [versionsOf, setVersionsOf] = useState<string | null>(null)
  const [sharing, setSharing] = useState<string | null>(null)
  const [hiding, setHiding] = useState<{ path: string; target?: string } | null>(null)
  const [deletedOpen, setDeletedOpen] = useState(false)
  const [summary, setSummary] = useState<SummaryStart | null>(null)
  const [objectives, setObjectives] = useState<SummaryStart | null>(null)
  const [snippets, setSnippets] = useState(false)
  const [scratch, setScratch] = useState(false)
  const ownTools = useOwnTools()
  const { running } = usePlugins()
  const [tooling, setTooling] = useState<{ tool: OwnTool | null; source: Source } | null>(null)
  /** A new event, time for a task or the question when there is time. */
  const [planning, setPlanning] = useState<Planning | null>(null)
  const [reviewing, setReviewing] = useState(false)
  /** The dialog about changes to the calendar that met others. */
  const [deciding, setDeciding] = useState(false)
  outbox.open(dbName)
  useEffect(() => outbox.start(), [dbName])
  useCopyAhead(dbName)
  /** The note of a meeting that gets its minutes. */
  const [minutes, setMinutes] = useState<string | null>(null)
  const [comparing, setComparing] = useState<[Part, Part] | null>(null)
  /** What to look for at the start. */
  const [replacing, setReplacing] = useState<string | null>(null)
  const [splitting, setSplitting] = useState<Splitting | null>(null)
  const [merging, setMerging] = useState<string[] | null>(null)
  const [binding, setBinding] = useState<{ title: string; paths: string[] } | null>(null)
  /** The open section of the settings. "" is the list of sections, null means closed. */
  const [settingsAt, setSettingsAt] = useState<string | null>(null)
  const [draft] = useState(() => new DraftStore())
  const clip = useSyncExternalStore(inbox.subscribe, inbox.get)
  const [query, setQuery] = useState('')
  const [picking, setPicking] = useState<Picking | null>(null)
  const [details, setDetails] = useState(() => localStorage.getItem('topaz-details') === 'shown' && !isPhone())
  const filePicker = useRef<HTMLInputElement>(null)
  // On a phone it covers everything, so there it always starts closed.
  const [assistant, setAssistant] = useState(() => localStorage.getItem('topaz-assistant') === 'shown' && !isPhone())
  useEffect(() => { if (!isPhone()) localStorage.setItem('topaz-assistant', assistant ? 'shown' : 'hidden') }, [assistant])
  // The chat about a card takes the same place, so each closes the other.
  const [cardChat, setCardChat] = useState(false)
  const askingCard = useCallback((on: boolean) => { setCardChat(on); if (on) setAssistant(false) }, [])
  useEffect(() => { if (assistant) closeCardChat() }, [assistant])
  /** Closing the chat does not stop the AI. It goes on unseen until its answer was looked at. */
  const [chatGoesOn, setChatGoesOn] = useState(false)
  const chatNotice = useRef<Notice | null>(null)
  const tellOfChat = (text: string, brief: boolean) => setNotice(chatNotice.current = { text, brief, action: { label: t`Open chat`, run: () => setAssistant(true) } })
  useEffect(() => { if (assistant) setNotice(n => (n === chatNotice.current ? null : n)) }, [assistant])
  const [drafting, setDrafting] = useState<{ path: string; passages?: Passage[] } | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  useEffect(() => {
    if (!notice?.brief) return
    const timer = setTimeout(() => setNotice(n => (n === notice ? null : n)), 10_000)
    return () => clearTimeout(timer)
  }, [notice])
  const [updateReady, setUpdateReady] = useState<(() => void) | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('topaz-sidebar') !== 'hidden')
  const searchBox = useRef<HTMLInputElement>(null)
  const target = useRef<Target | null>(null)
  const note = hashPath ? vault.notes.get(hashPath) : undefined
  const openPath = note ? note.path : null

  // ---- Tabs and the two halves of the window ----
  const phone = useSyncExternalStore(onPhone, isPhone)
  const exists = useCallback((path: string) => vault.notes.has(path) || (isPage(path) && vault.files.has(path)), [vault])
  /** What the window is about: a note or a PDF file. Null on other pages. */
  const shown = hashPath && exists(hashPath) ? hashPath : null
  const tabs = useRef<Tabs>(null!)
  if (tabs.current === null) { const old = existing(readTabs(dbName), exists); tabs.current = shown ? visit(old, shown) : old }
  const [, drawTabs] = useState(tabs.current)
  const setTabs = useCallback((change: (o: Tabs) => Tabs) => {
    const next = change(tabs.current)
    if (next === tabs.current) return
    tabs.current = next
    keepTabs(dbName, next)
    drawTabs(next)
  }, [dbName])
  useEffect(() => setTabs(o => existing(o, exists)), [vault.listVersion, exists, setTabs])
  const { other: second, side, active: front } = tabs.current
  const halves = !shown ? [] : phone || !second || second === shown || front !== shown || !exists(second) ? [shown] : side === 'left' ? [second, shown] : [shown, second]

  /** The editors on the screen. `view` is the one of the open note. */
  const views = useRef(new Map<string, EditorView>())
  const readers = useRef(new Map<string, Reader>())
  const activeNote = useRef(openPath)
  activeNote.current = openPath
  const [view] = useState(() => ({ get current() { return (activeNote.current && views.current.get(activeNote.current)) || null } }))
  const [reader] = useState(() => ({ get current() { return (activeNote.current && readers.current.get(activeNote.current)) || null } }))

  const readingOf = (path: string) => viewModes.get(path) ?? prefs.openReading
  const reading = !!openPath && readingOf(openPath)
  const readingNow = useRef(reading)
  readingNow.current = reading
  const toHeading = (index: number) => reader.current?.toHeading(index)

  const applyTarget = useCallback(() => {
    const v = view.current
    const t = target.current
    // Right after the start, the editor may not be there yet. It asks again.
    if (!v || !t) return
    target.current = null
    const { EditorView, findHeading, frontmatterEnd, getText, toEditorPos } = editing()!
    const pos = t.heading ? findHeading(v.state, t.heading) : null
    const text = getText(v.state)
    const at = t.at && t.at.to <= text.length ? { from: toEditorPos(v.state, text, t.at.from), to: toEditorPos(v.state, text, t.at.to) } : null
    // Otherwise the properties would open up as soon as the note does.
    if (!at && pos === null && !v.state.selection.main.head) {
      const fm = frontmatterEnd(v.state)
      if (fm) v.dispatch({ selection: { anchor: Math.min(fm + 1, v.state.doc.length) } })
    }
    const range = at ?? (pos !== null ? { from: pos, to: pos } : null)
    if (range) {
      v.dispatch({ selection: { anchor: range.from, head: range.to }, effects: EditorView.scrollIntoView(range.from, { y: 'start', yMargin: 80 }) })
    }
    if (readingNow.current) {
      if (!t.at && pos === null) return
      const line = range ? v.state.doc.lineAt(range.from).number : 0
      const index = outlineOf(v.state.doc.toString()).filter(h => v.state.doc.lineAt(h.at).number <= line).length - 1
      requestAnimationFrame(() => toHeading(index))
      return
    }
    // On a phone, focusing would throw up the keyboard over a note you only want to read.
    if (t.focus || !isPhone()) v.focus()
  }, [])
  const onView = useCallback((path: string, v: EditorView | null) => {
    if (v) views.current.set(path, v); else views.current.delete(path)
    if (v && path === activeNote.current && target.current) requestAnimationFrame(applyTarget)
  }, [applyTarget])

  const open = useCallback((path: string, t: Target = {}, how: How = 'here') => {
    target.current = t
    setTabs(o => (isPhone() || how === 'here' ? visit(o, path) : how === 'tab' ? visit(o, path, true) : beside(o, path)))
    const hash = hashFor(path) + (t.place ? '?' + placeText(t.place) : '')
    if (location.hash !== hash) location.hash = hash
    else if (t.place) setPdfPlace({ path, place: t.place })
    else applyTarget()
  }, [applyTarget, setTabs])
  /** Makes the other half the one that everything is about. It is no step for the Back button. */
  const activate = (path: string) => {
    if (path === shown) return
    setTabs(o => visit(o, path))
    history.replaceState(null, '', hashFor(path))
    setHashPath(path)
  }
  const closeNote = useCallback((replace = false) => {
    if (replace) { history.replaceState(null, '', location.pathname); setHashPath(null); setCards(null); setGraph(null); setPage(null) }
    else location.hash = ''
  }, [])
  const closeTab = (path: string) => {
    setTabs(o => close(o, path))
    if (path !== shown) return
    const next = tabs.current.active
    if (next) open(next)
    else closeNote(true)
  }
  const closeHalf = (path: string) => {
    setTabs(o => unsplit(o, path))
    if (path === shown && tabs.current.active) open(tabs.current.active)
  }
  const nextTab = (by: 1 | -1) => {
    const { tabs: list, active } = tabs.current
    const i = active === null ? -1 : list.indexOf(active)
    // From a page like the calendar it goes back to the note that was open.
    const next = shown ? list[(i + by + list.length) % list.length] : active ?? list[0]
    if (next) open(next)
  }

  const create = useCallback((name: string) => {
    const path = name.replace(/\.md$/i, '') + '.md'
    vault.create(path)
    setViewMode({ path, reading: false })
    open(path, { focus: true })
  }, [vault, open, setViewMode])
  /** The path that is suggested for a new note, while its window is open. */
  const [newAt, askNew] = useState<string | null>(null)
  const newNote = useCallback(() => {
    const { newNotePlace, newNoteFolder } = settings.get()
    const folder = newNotePlace === 'top' ? '' : newNotePlace === 'folder' ? newNoteFolder.trim().replace(/^\/+|\/+$/g, '') : folderOf(pathFromHash() ?? '')
    askNew(folder && folder + '/')
  }, [])

  // With the sidebar and the chat, a narrow window would have no room left for the note.
  const narrow = useSyncExternalStore(onNarrow, () => NARROW.matches)
  const sidebarShown = sidebar && !((assistant || cardChat) && narrow)
  const showSidebar = useCallback((on: boolean) => {
    setSidebar(on)
    if (on && NARROW.matches) { setAssistant(false); closeCardChat() }
    localStorage.setItem('topaz-sidebar', on ? 'shown' : 'hidden')
  }, [])
  const searchTag = useCallback((tag: string) => {
    setQuery('tag:' + tag)
    if (isPhone()) closeNote()
    else showSidebar(true)
  }, [closeNote, showSidebar])
  useEffect(() => {
    api.backup().then(b => { const text = backupWarning(b); if (text) setNotice({ text, action: { label: t`Settings`, run: () => setSettingsAt('sync') } }) }, () => { /* offline */ })
  }, [])
  useCopies(vault, !prefs.welcome, text => setNotice({ text, action: { label: t`Set up`, run: () => setSettingsAt('sync') } }))
  const settingsMissing = () => setNotice({ text: settingsError ? t`The settings of your vault could not be loaded: ${settingsError}` : t`The settings of your vault are still loading. Try again in a moment.` })

  /** The buttons of the simple mode. */
  const simpleRun = (what: 'bold' | 'heading' | 'list' | 'picture' | 'card' | 'undo') => {
    const v = view.current
    if (!v || !openPath) return
    if (what === 'picture') return filePicker.current!.click()
    if (what === 'card') { const { from, to } = v.state.selection.main; return setNewCard({ path: openPath, front: v.state.sliceDoc(from, to).trim() }) }
    editing()!.simple[what](v)
    v.focus()
  }

  // ---- Writing on the page ----
  const [ink] = useState(() => new InkStore(vault, dbName))
  const inkOn = useSyncExternalStore(inkTools.subscribe, () => inkTools.get().on)
  ink.host = {
    folder: note => (vaultSettings ? attachmentFolder(vaultSettings.attachmentFolder, folderOf(note)) : null),
    stamp: () => formatDate(new Date(), 'YYYY-MM-DD HH.mm.ss'),
    moved: (note, from, to) => {
      if (!vault.notes.has(note)) return
      const [old, short] = [nameOf(from), nameOf(to)]
      const link = vault.findFile(short, note) === to ? short : to
      changeNote(note, x => withPicture(x, target => target === from || nameOf(target) === old, link) ?? x)
    },
    emptied: (note, path) => { if (vault.notes.has(note)) changeNote(note, x => withoutPicture(x, target => target === path || nameOf(target) === nameOf(path)) ?? x) },
  }
  const stopInk = useCallback(() => inkTools.set({ on: false }), [])
  const toggleInk = () => {
    if (inkOn) return stopInk()
    if (!vaultSettings) return settingsMissing()
    if (settings.get().markup !== 'live') return setNotice({ text: t`Writing on the page only works while the note is shown with its formatting. You choose that in the settings under “Editor”.` })
    if (reading) toggleReading()
    // On a touch screen the keyboard would be in the way.
    if (matchMedia('(pointer: coarse)').matches) view.current?.contentDOM.blur()
    inkTools.set({ on: true })
  }
  useEffect(() => { void ink.recover(); const again = () => void ink.save(); addEventListener('online', again); return () => { removeEventListener('online', again); ink.close(); stopInk() } }, [ink, stopInk])
  useEffect(() => { if (inkOn) return () => void ink.finish() }, [ink, inkOn, openPath])

  // ---- Drawings ----
  const [drawing, setDrawing] = useState<Draft & { unsaved?: boolean } | null>(null)
  /** A new sheet of paper, for a note or for where quick notes go. */
  const draw = (note = openPath) => {
    if (!vaultSettings) return settingsMissing()
    // As wide as the screen, so that the writing has its real size.
    setDrawing({ id: 'open', note, path: null, etag: null, drawing: { width: Math.round(Math.max(340, Math.min(1000, innerWidth - 24))), paper: lastPaper(), strokes: [] } })
  }
  const openDrawing = async (address: string, editor: HTMLElement): Promise<boolean> => {
    const path = [...vault.files.keys()].find(p => vault.fileUrl(p) === address)
    const note = [...views.current].find(([, v]) => v.dom === editor)?.[0]
    if (!path || !note || !vaultSettings) return false
    try {
      const res = await fetch(address)
      const found = res.ok ? readDrawing(await res.text()) : null
      if (found) setDrawing({ id: 'open', note, path, etag: vault.files.get(path) ?? null, drawing: found })
      return !!found
    } catch { return false }
  }
  const openDrawingNow = useRef(openDrawing)
  openDrawingNow.current = openDrawing
  useEffect(() => {
    setDrawingOpener((address, editor) => openDrawingNow.current(address, editor))
    void keptDraft(dbName).then(d => { if (d) setNotice({ text: t`A drawing was not saved when Topaz was closed.`, action: { label: t`Go on drawing`, run: () => { if (d.note !== null && vault.notes.has(d.note)) open(d.note); setDrawing({ ...d, unsaved: true }) } } }) })
    return () => setDrawingOpener(null)
  }, [dbName])
  const removeDrawing = ({ note, path }: Draft) => {
    if (note === null) return
    const before = vault.notes.get(note)?.text
    const after = before === undefined ? null : withoutPicture(before, x => vault.findFile(x, note) === path)
    if (before === undefined || after === null) return setNotice({ text: t`This drawing is not in the note anymore.` })
    changeNote(note, now => (now === before ? after : withoutPicture(now, x => vault.findFile(x, note) === path) ?? now))
    setNotice({ text: t`The drawing is deleted from the note. Its file is still there, and “Clean up” finds it.`, action: { label: t`Undo`, run: () => {
      const now = vault.notes.get(note)?.text
      if (now === after) changeNote(note, () => before)
      // Something was written in the meantime. That stays.
      else if (now !== undefined) changeNote(note, x => appendText(x, `![[${path}]]`))
    } } })
  }
  const saveDrawing = async (of: Draft, next: Draft['drawing']) => {
    const file = new File([svgOf(next)], 'drawing.svg', { type: 'image/svg+xml' })
    if (await replaced(vault, of, file)) return
    if (!vaultSettings) throw new Error(t`The settings of your vault are not loaded yet. Try again in a moment.`)
    const stamp = formatDate(new Date(), 'YYYY-MM-DD HH.mm.ss')
    const target = of.note
    if (target === null) return keepDrawing(new File([file], `${t`Drawing`} ${stamp}.svg`, { type: file.type }))
    const old = of.path
    const at = await vault.addFile([old ? folderOf(old) : attachmentFolder(vaultSettings.attachmentFolder, folderOf(target)), old ? besideName(old, stamp) : `${t`Drawing`} ${stamp}.svg`].filter(Boolean).join('/'), file)
    const short = at.split('/').at(-1)!
    const link = vault.findFile(short, target) === at ? short : at
    if (old) setNotice({ text: t`The drawing is now in a new file, “${short}”, because the old one could not be changed: there was no connection, or it was changed elsewhere. The old file is still there.` })
    const text = vault.notes.get(target)?.text
    if (text === undefined) return setNotice({ text: t`The note of this drawing is not there anymore. The drawing is in “${at}”.` })
    if (old && withPicture(text, x => vault.findFile(x, target) === old, link) !== null) return changeNote(target, now => withPicture(now, x => vault.findFile(x, target) === old, link) ?? now)
    const v = views.current.get(target)
    if (!v || readingOf(target)) {
      changeNote(target, now => appendText(now, `![[${link}]]`))
      const name = nameOf(target)
      return setNotice({ text: t`The drawing is at the end of “${name}”.`, ...(!v && { action: { label: t`Open`, run: () => open(target) } }) })
    }
    // On a touch screen the keyboard would come up.
    const focus = () => { if (matchMedia('(pointer: coarse)').matches) v.contentDOM.blur(); else v.focus() }
    // A note that was only opened has its cursor at the top, where the properties are.
    const { head } = v.state.selection.main
    const top = /^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(v.state.sliceDoc())?.[0].replace(/\r\n/g, '\n').length ?? 0
    // The cursor goes below it, because the line with the cursor shows its text.
    if (head > 0 && head >= top) editing()!.insertBlock(v, [`![[${link}]]`, '', '|'])
    else editNote(now => { const next = appendText(now, `![[${link}]]`).trimEnd() + (now.includes('\r\n') ? '\r\n\r\n' : '\n\n'); return { text: next, pos: next.length } }, v)
    focus()
  }

  const insert = (what: 'template' | 'file' | 'table' | 'record' | 'drawing') => {
    if (what === 'drawing') return draw()
    if (what === 'template') chooseTemplate(); else if (what === 'table') setTableAt({ note: openPath!, code: null }); else if (what === 'record') record(openPath); else filePicker.current!.click()
  }
  /** Changes the open note as if typed, so it can be undone. Returns the position to put the cursor at. */
  const editNote = (change: (text: string, pos: number) => { text: string; pos?: number }, v = view.current) => {
    if (!v) return
    const { getText, replaceText, toEditorPos, toTextPos } = editing()!
    const next = change(getText(v.state), toTextPos(v.state, v.state.selection.main.head))
    replaceText(v, next.text, true)
    if (next.pos !== undefined) {
      v.dispatch({ selection: { anchor: Math.min(toEditorPos(v.state, next.text, next.pos), v.state.doc.length) }, scrollIntoView: true })
      v.focus()
    }
  }
  /** Changes any note. If it is on the screen, that goes through its editor. */
  const changeNote = (path: string, change: (text: string) => string) => {
    const v = views.current.get(path)
    if (v) editNote(text => ({ text: change(text) }), v)
    else vault.update(path, change)
  }
  // ---- The actions, by subject ----
  const [writeOut, setWriteOut] = useState<{ note: string; files: string[] } | null>(null)
  const record = (to: string | null) => void recorder.start(to, dbName)
  const askAi = (ask: AiAsk) => { setAsked(ask); setAssistant(true) }
  const day = today(cardSettings.settings?.startOfDay)
  const localDay = formatDate(new Date(), 'YYYY-MM-DD')
  const togglePin = (path: string) => settings.set('pins', prefs.pins.includes(path) ? prefs.pins.filter(p => p !== path) : [...prefs.pins, path])
  const inNextcloud = address.includes('/remote.php/')
  const desk: Desk = {
    vault, dbName, prefs, vaultSettings, settingsMissing, cardSettings, localDay, day, openPath, halves, phone, tabs, setTabs, setHashPath, setViewMode, view, views,
    setNotice, setAsk, setPicking, open, closeNote, askNew, editNote, changeNote,
  }
  const { addTasks, addFiles, scratched, openToday, openLesson, capturePath, capture, recordingsIn, silentRecordings, keepRecording, keepDrawing, insertTranscript, insertPictureText, addStarters, chooseTemplate, attach, saveAnswer, noteDown, endFocus } = adding(desk, setWriteOut, setMinutes)
  const { rate, readAgain, swapLine, tick, openTask, beginRun, chooseRunbook, mark, newBoard, tickStep } = ticking(desk, addStarters)
  const { askAboutText, noteFor, quotePdf, copyPdfLink, cardsFromPdf, askAboutPdf } = quoting(desk, setDrafting, askAi)
  const { duplicate, askSplit, split, askMerge, merge } = reshaping(desk, { setSplitting, setMerging })
  const { restoreZip, follow, newFolder, askRename, rename, removeAll, otherFolders, fileActions, askRenameTag, replaceAll, makeLink } = filing(desk, { duplicate: path => void duplicate(path), askMerge, askBook: folder => setBinding({ title: nameOf(folder), paths: notesIn(vault.notes.keys(), folder) }), offlineFiles, setReveal, setChoosing, setQuery, exists, togglePin, inNextcloud, shareFolder: setSharing, showDeleted: () => setDeletedOpen(true), ink })
  const followNow = useRef(follow)
  followNow.current = follow
  const cardsIn = (path: string, text: string) => (cardSettings.settings && !cardSettings.problem ? parseNote(path, text, cardSettings.settings) : [])
  const actions = useRef({ attach, insert, tickStep, cardsIn })
  actions.current = { attach, insert, tickStep, cardsIn }

  /** What links in a note lead to. */
  const linksOf = useCallback((source: string): LinkHost => ({
    resolve: t => vault.links.resolve(t, source),
    file: t => { const path = vault.findFile(t, source); return path && vault.fileUrl(path) },
    suggestions: files => files
      ? [...vault.files.keys()].map(path => {
        const name = path.split('/').at(-1)!
        return { path, link: vault.findFile(name, source) === path ? name : path }
      })
      : [...vault.notes.values()].flatMap(n => {
        const link = vault.links.linkText(n.path, source)
        return [{ path: n.path, link }, ...aliasesOf(n).map(alias => ({ path: n.path, link: `${link}|${alias}`, alias }))]
      }),
    html: text => { const e = editing()!; return e.render(text, e.linksFor(vault, source)) },
    embed: (t, heading) => editing()!.linksFor(vault, source).embedNote!(t, heading),
    searchTag,
    attach: files => void actions.current.attach(files),
    insert: what => actions.current.insert(what),
    tick: (raw, line) => actions.current.tickStep(source, raw, line),
    cards: text => actions.current.cardsIn(source, text),
    boxes: target => setHiding({ path: source, target }),
    ink: { store: ink, note: source },
    follow: (target, heading, how) => {
      const path = vault.links.resolve(target, source)
      if (path) open(path, { heading }, how)
      else if (isAttachment(target)) {
        const file = vault.findFile(target, source)
        if (file && isPage(file)) open(file, { place: readPlace(heading) ?? undefined }, how)
        else if (file) {
          const url = inNextcloud && isEditable(file) ? nextcloudLink(file) : vault.fileUrl(file)
          // Never navigate a top-level same-origin tab to an unsandboxed blob: SVG.
          if (url.startsWith('blob:') && /\.svg$/i.test(file)) {
            const a = document.createElement('a')
            a.href = url
            a.download = file.split('/').at(-1)!
            a.click()
          } else window.open(url, '_blank', 'noopener')
        }
        else setNotice({ text: t`There is no file “${target}” in this vault.` })
      }
      else askNew(target)
    },
  }), [vault, ink, open, askNew, searchTag, inNextcloud])
  useEffect(() => {
    if (!shown) return
    document.title = nameOf(shown) + ' – Topaz'
    addRecent(dbName, shown)
    localStorage.setItem('topaz-last:' + dbName, shown)
    applyTarget()
    return () => { document.title = 'Topaz' }
  }, [dbName, shown, applyTarget])
  useEffect(() => { const timer = setTimeout(() => void loadRest(), CALM); return () => clearTimeout(timer) }, [])
  const [, drawToolbar] = useState(false)
  useEffect(() => { if (openPath && !editing()) void loadEditor().then(() => drawToolbar(true), () => { /* the note itself says so */ }) }, [openPath])
  // On a phone the details cover the text, so another note starts with its text.
  useEffect(() => { if (isPhone()) setDetails(false) }, [openPath])

  // Lists of notes that are written into notes as a search.
  const [tableAt, setTableAt] = useState<{ note: string; code: string | null } | null>(null)
  const baseFiles = useCallback((): BaseFile[] => [
    ...[...vault.notes.values()].map(note => ({ path: note.path, note, modified: vault.times.get(note.path) ?? null, size: note.text.length })),
    ...[...vault.files.keys()].map(path => ({ path, note: null, modified: null, size: vault.sizes.get(path) ?? 0 })),
  ], [vault])
  useEffect(() => onQueries({
    base: {
      files: baseFiles, edit: (note, code) => setTableAt({ note, code }),
      href: (target, source) => { const path = vault.links.resolve(target, source) ?? vault.findFile(target, source); return path && hashFor(path) },
    },
    find: (query, limit) => search(vault.notes.values(), query, { limit, times: vault.times, version: `${vault.listVersion} ${vault.textVersion}` }),
    watch: vault.subscribe,
    show: query => { setQuery(query); if (isPhone()) closeNote(); else { setFocusMode(false); showSidebar(true) } },
  }), [vault, closeNote, showSidebar, baseFiles])
  const saveTable = (next: string) => {
    const { note, code } = tableAt!
    if (code === null) { const v = views.current.get(note); if (v) { editing()!.insertBlock(v, ['```base', ...next.split('\n'), '```']); v.focus() } return }
    // Of two tables with the same text, it does not matter which one is changed.
    const old = vault.notes.get(note)?.text.replaceAll('\r\n', '\n') ?? ''
    if (!old.includes('\n' + code.trimEnd() + '\n')) return setNotice({ text: t`This table was changed in the meantime.` })
    changeNote(note, text => { const eol = text.includes('\r\n') ? '\r\n' : '\n'; const nl = (s: string) => s.replaceAll('\n', eol); return text.replace(nl('\n' + code.trimEnd() + '\n'), () => nl('\n' + next + '\n')) })
  }

  // ---- The scratchpad ----
  const findScratch = () => { const path = scratchPath(prefs.scratchNote); return vault.notes.has(path) ? path : [...vault.notes.keys()].find(p => p.toLowerCase() === path.toLowerCase()) ?? path }
  const scratchNote = findScratch()
  // Two editors of the same note would get in each other's way.
  const scratchOpen = scratch && !halves.includes(scratchNote) && vault.notes.has(scratchNote)
  useEffect(() => { if (scratch && !scratchOpen) setScratch(false) }, [scratch, scratchOpen])
  const toggleScratch = async () => {
    if (scratchOpen) return setScratch(false)
    if (halves.includes(scratchNote)) { activate(scratchNote); requestAnimationFrame(() => view.current?.focus()); return }
    // Another device may have made it already.
    if (!vault.notes.has(scratchNote)) await Promise.race([vault.sync(), new Promise(r => setTimeout(r, 1500))])
    try { const path = findScratch(); if (!vault.notes.has(path)) vault.create(path) } catch (e) { return setNotice({ text: errorText(e) }) }
    setScratch(true)
  }
  /** Highlighted words of a note with flashcards become gaps to fill in, which is a surprise the first time. */
  useEffect(() => {
    const tell = (e: Event) => setNotice({ text: t`The grammar check does not work: ${(e as CustomEvent<string>).detail}` })
    window.addEventListener('topaz-grammar-problem', tell)
    return () => window.removeEventListener('topaz-grammar-problem', tell)
  }, [])
  const addIssue = (i: Issue) => { void addTasks([taskOf(i)]).then(path => setNotice({ text: t`The task is in “${nameOf(path)}”.`, action: { label: t`Open`, run: () => open(path) } }), e => setNotice({ text: errorText(e) })) }
  const nextMistake = () => {
    const v = view.current
    if (!v) return
    if (!prefs.grammar || !prefs.grammarUrl.trim()) setNotice({ text: t`The grammar check is off. You can set it up in the settings under Connections.` })
    else if (!editing()!.nextProblem(v)) setNotice({ text: t`No mistakes were found.`, brief: true })
  }
  const highlight = () => {
    const v = view.current
    if (!v || !openPath) return
    const { getText, highlight } = editing()!
    const gaps = () => (cardSettings.settings && !cardSettings.problem ? parseNote(openPath, getText(v.state), cardSettings.settings).filter(q => q.type === 'cloze').length : 0)
    const before = gaps()
    highlight(v)
    v.focus()
    if (gaps() > before && !localStorage.getItem('topaz-gap-hint')) {
      localStorage.setItem('topaz-gap-hint', '1')
      setNotice({ text: t`This note has the tag for flashcards, so what you highlight also becomes a flashcard with a gap.` })
    }
  }

  // ---- Sync and window events ----
  useEffect(() => {
    vault.onNotice = (n: VaultNotice) => {
      const here = n.path === pathFromHash()
      if (n.kind === 'conflict') {
        setNotice({
          text: t`“${nameOf(n.path)}” was also changed elsewhere. Your version was saved as a separate copy.`,
          action: { label: t`Open copy`, run: () => { void vault.sync().then(() => open(n.conflictPath)) } },
        })
      } else if (n.kind === 'renamed') {
        followNow.current(new Map([[n.path, n.to]]))
        setNotice({ text: t`“${nameOf(n.path)}” exists on another device already, so yours is called “${nameOf(n.to)}”.` })
      } else if (n.kind === 'kept') setNotice({ text: t`“${nameOf(n.path)}” was just changed on another device, so it was not deleted.` })
      else if (n.kind === 'refused') setNotice({ text: t`The server does not allow you to change “${nameOf(n.path)}”.` })
      else if (n.kind === 'unreadable') setNotice({ text: n.count === 1 ? t`1 note is not valid text and cannot be shown.` : t`${n.count} notes are not valid text and cannot be shown.` })
      else if (n.kind === 'locked') setNotice({ text: n.count === 1 ? t`The server does not hand out “${nameOf(n.path)}” at the moment. All other notes are up to date.` : t`The server does not hand out ${n.count} notes at the moment. All others are up to date.` })
      else if (n.kind === 'skipped') setNotice({ text: n.count === 1 ? t`Topaz cannot use the name “${n.path}”, so this is missing here. Rename it where your notes are stored.` : t`Topaz cannot use ${n.count} names, for example “${n.path}”, so these are missing here. Rename them where your notes are stored.` })
      else if (!here) return
      else if (n.kind === 'merged') setNotice({ text: t`Merged with changes from another device.`, brief: true })
      else if (n.kind === 'restored') setNotice({ text: t`This note had been deleted elsewhere. Your changes brought it back.` })
      else if (n.kind === 'deleted') setNotice({ text: t`“${nameOf(n.path)}” was deleted on another device.` })
      else setNotice({ text: t`Updated with changes from another device.`, brief: true })
    }
    void vault.sync()
    const poll = () => { if (document.visibilityState === 'visible') void vault.sync() }
    const visibility = () => { if (document.visibilityState === 'hidden') { void vault.persist(); void vault.sync(false) } else { poll(); void settings.sync(); void syncReviews(dbName) } }
    const unload = (e: BeforeUnloadEvent) => { if (vault.atRisk || ink.waiting) { void vault.persist(); void ink.save(); e.preventDefault() } }
    const onHash = () => { const path = pathFromHash(); if (path && exists(path)) setTabs(o => visit(o, path)); setHashPath(path); setPdfPlace(placeFromHash()); setCards(cardsFromHash()); setGraph(graphFromHash()); setPage(pageFromHash()) }
    void settings.sync()
    void syncReviews(dbName)
    window.addEventListener('online', poll)
    window.addEventListener('hashchange', onHash)
    window.addEventListener('beforeunload', unload)
    // The last time is for what the sync has changed. Otherwise the program would say that something is not saved.
    if (desktop) beforeClosing(async () => { await ink.save(); await vault.persist(); await vault.sync(false); await syncReviews(dbName); await vault.persist() })
    document.addEventListener('visibilitychange', visibility)
    onUpdateReady(apply => setUpdateReady(() => apply))
    return () => {
      window.removeEventListener('online', poll)
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('beforeunload', unload)
      if (desktop) beforeClosing(undefined)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [vault, open, exists, setTabs])
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void vault.sync() }, Number(prefs.pollSeconds) * 1000)
    return () => clearInterval(timer)
  }, [vault, prefs.pollSeconds])

  const showDetails = useCallback((on: boolean) => {
    setDetails(on)
    localStorage.setItem('topaz-details', on ? 'shown' : 'hidden')
  }, [])
  const logout = async () => {
    await ink.save()
    await vault.sync(false)
    await syncReviews(dbName)
    await outbox.flush()
    const n = vault.waiting + outbox.waiting + pending.count + (ink.waiting ? 1 : 0)
    if (n && !confirm(n === 1 ? t`1 change is only on this device. Logging out deletes it. Log out anyway?` : t`${n} changes are only on this device. Logging out deletes them. Log out anyway?`)) return
    if (await recorder.unsaved(dbName) && !confirm(t`A recording is not saved yet and only on this device. Logging out deletes it. Log out anyway?`)) return
    try {
      await onLogout(async () => {
        history.replaceState(null, '', location.pathname)
        const ends = [() => ink.close(), () => vault.close(), () => offlineFiles.erase(), () => meaning?.close(), () => texts.close(), () => pending.erase(), () => outbox.close(), forgetIssues, forgetOwnTools, () => forgetReviews(dbName)]
        // One that fails, for example because the storage is full, must not keep the others from ending. None may take forever.
        await Promise.race([Promise.allSettled(ends.map(async end => { await end() })), new Promise(r => setTimeout(r, 5000))])
      })
    } catch (e) { setNotice({ text: errorText(e) }) }
  }

  // These go through all notes, which is too much to do again with every key that is pressed.
  const allCards = useMemo(() => (cardSettings.settings && !cardSettings.problem ? deckTree(questionsOf(vault, cardSettings.settings), day) : null),
    [vault, vault.textVersion, vault.listVersion, cardSettings.settings, cardSettings.problem, day])
  const due = allCards?.due ?? 0

  const tasks = useMemo(() => openTasks(vault.notes.values(), localDay, vaultSettings?.templates.folder, { ignore: prefs.ignoreTaskFolders, boards: prefs.boardTasks, undated: prefs.undatedTasks, me: prefs.myNames }),
    [vault, vault.textVersion, vault.listVersion, localDay, vaultSettings, prefs.ignoreTaskFolders, prefs.boardTasks, prefs.undatedTasks, prefs.myNames])
  useMails(vault, on('mail'), { folder: prefs.mailFolder, addTasks, addFiles, setNotice, open })
  useTodos({ vault, tasks, day: localDay, doneDate: prefs.doneDate, changeNote, addTasks, setNotice })
  const checks = useMemo(() => dueChecks(vault.notes.values(), prefs, vault.times, localDay, vaultSettings?.templates.folder), [vault, vault.textVersion, vault.listVersion, prefs.checkTags, prefs.checkMonths, localDay, vaultSettings])
  const upkeep = on('upkeep')
  const expiries = useMemo(() => (upkeep ? allExpiries(vault.notes.values(), Number(prefs.expiryDays), vaultSettings?.templates.folder) : []), [upkeep, vault, vault.textVersion, vault.listVersion, prefs.expiryDays, vaultSettings])
  const expiring = useMemo(() => expiries.filter(e => e.warn <= localDay), [expiries, localDay])
  const expiringHere = expiring.filter(e => e.path === openPath)
  const checkHere = checks.find(c => c.path === openPath)
  const checked = (path: string) => {
    if (markChecked(vault.notes.get(path)!.text, localDay) === null) return setNotice({ text: t`The properties of this note cannot be changed safely. Look at its first lines.` })
    changeNote(path, text => markChecked(text, localDay) ?? text)
  }
  const pickNote = (title: string, run: (path: string) => void) => setPicking({ title, paths: [...vault.notes.keys()], run })
  /** The open note with the one beside it, or with any other. */
  const compare = () => {
    const a = openPath!
    const other = halves.find(h => h !== a && vault.notes.has(h))
    if (other) setComparing(startWith(a, other))
    else pickNote(t`Compare with`, b => setComparing(startWith(a, b)))
  }
  const canBoard = !!note && isBoard(note.text)
  const boardOf = (path: string) => { const n = vault.notes.get(path); return !!n && isBoard(n.text) && !boardText.has(path) }
  const board = !!openPath && boardOf(openPath)
  const showBoard = (path: string, on: boolean) => setBoardText(b => { const next = new Set(b); if (on) next.delete(path); else next.add(path); return next })

  const s = vault.state
  /** Changes to the calendar go their own way. */
  const unsent = useOutbox().filter(c => !c.sent && !isStuck(c)).length
  const waiting = vault.waiting + unsent + unsentMarks
  // The notes have reached the server, so the events will as well. The browser often does not know, for example when only the VPN was off.
  useEffect(() => { if (s.kind === 'synced') void outbox.flush() }, [s.kind])
  const status = s.kind === 'offline' ? (waiting ? t`Offline, ${waiting} to sync` : t`Offline`)
    : s.kind === 'error' ? t`Not synced: ${s.message}`
    : s.kind === 'syncing' && s.total ? t`Loading ${s.done} of ${s.total}`
    : vault.waiting ? t`Syncing…` : s.kind === 'syncing' && !vault.notes.size ? t`Loading notes…` : unsent ? t`Calendar: ${unsent} to sync` : t`Synced`

  const word = openPath && prefs.wordCount && note ? countWords(note.text) : 0
  const pins = prefs.pins.filter(p => vault.notes.has(p))
  const recent = recentNotes(dbName).filter(p => exists(p) && p !== shown)
  const openStep = (s: Step) => { const at = note!.text.indexOf(s.raw); open(note!.path, { at: { from: at, to: at + s.raw.length } }) }
  const saveSearch = (query: string) => setAsk({
    title: t`Save this search`, label: t`Name in the sidebar`, value: query, submit: t`Save`,
    run: name => settings.set('searches', [...prefs.searches.filter(s => s.name !== name && s.query !== query), { name, query }]),
  })
  const run = note && runOf(note)
  const steps = run?.running ? stepsOf(note!.text) : []
  const toggleReading = () => {
    if (!openPath) return
    setViewMode({ path: openPath, reading: !reading })
    if (reading && !isPhone()) requestAnimationFrame(() => view.current?.focus())
  }
  const print = () => {
    if (!openPath) return
    if (!reading) setViewMode({ path: openPath, reading: true })
    // Formulas and images need a moment.
    setTimeout(() => window.print(), reading ? 0 : 400)
  }
  const downloadAgain = async () => {
    await vault.sync(true, true)
    if (vault.waiting) return setNotice({ text: t`Some changes are only on this device. Sync them first.` })
    await vault.erase()
    location.reload()
  }
  const exportZip = async () => {
    await vault.sync()
    if (vault.waiting + pending.count) setNotice({ text: t`Some changes are only on this device, so they are missing in the ZIP file.` })
    const a = document.createElement('a')
    a.href = '/api/export'
    a.download = ''
    a.click()
  }
  const restoreVersion = (path: string, text: string) => {
    const before = vault.notes.get(path)?.text
    if (before === undefined) return
    changeNote(path, () => text)
    setNotice({ text: t`Restored an earlier version of “${nameOf(path)}”.`, action: { label: t`Undo`, run: () => changeNote(path, t => (t === text ? before : t)) } })
  }
  const restoreDeleted = (path: string, text: string) => {
    vault.create(path, text)
    open(path)
  }
  const inEditor = (name: 'toggleFold' | 'toggleAllFolds' | 'insertTable' | 'insertFootnote') => () => { const v = view.current; if (v) { editing()![name](v); v.focus() } }
  const writing = !!openPath && !board && !reading
  const find = () => { if (view.current) editing()!.openSearchPanel(view.current) }
  const go = (hash: string) => () => { location.hash = hash }
  const showGraph = () => { location.hash = '#graph/' + encodeURIComponent(openPath!) }
  const onNote = !!openPath
  const lessonsToday = useMemo(() => eventNotes(vault.notes.values(), localDay).filter(n => n.kind === 'lesson' && n.written), [vault, vault.textVersion, vault.listVersion, localDay])
  // ---- Own tools ----
  /** What was selected on the page before the list of commands took the focus. An editor remembers that itself. */
  const selected = useRef('')
  /** Starts one, or lets the user choose. What is selected now is what it works with. */
  const startTool = (tool: OwnTool | null) => {
    const v = view.current
    const e = editing()
    const text = (openPath && vault.notes.get(openPath)?.text) ?? ''
    if (!writing || !v || !e) return setTooling({ tool, source: { path: openPath, text, selection: palette ? selected.current : getSelection()?.toString() ?? '', spot: null } })
    const [now, { from, to }] = [e.getText(v.state), v.state.selection.main]
    const spot = spotAt(now, e.toTextPos(v.state, from), e.toTextPos(v.state, to))
    setTooling({ tool, source: { path: openPath, text: now, selection: spot.text, spot } })
  }
  const startToolNow = useRef(startTool)
  startToolNow.current = startTool
  useEffect(() => {
    const start = () => { const some = forText(); startToolNow.current(some.length === 1 && ownTools.length === 1 ? some[0]! : null) }
    window.addEventListener(OWN_START, start)
    return () => window.removeEventListener(OWN_START, start)
  }, [ownTools])
  const splitNow = useRef(() => {})
  splitNow.current = () => { if (openPath && !canBoard) askSplit(openPath) }
  useEffect(() => {
    const start = () => splitNow.current()
    window.addEventListener(SPLIT_START, start)
    return () => window.removeEventListener(SPLIT_START, start)
  }, [])
  // ---- Plugins ----
  const pluginDesk: PluginDesk = {
    current: () => {
      const text = openPath && vault.notes.get(openPath)?.text
      if (typeof text !== 'string') return null
      const [v, e] = [view.current, editing()]
      if (!writing || !v || !e) return { path: openPath!, text, selection: '' }
      const { from, to } = v.state.selection.main
      const now = e.getText(v.state)
      return { path: openPath!, text: now, selection: now.slice(e.toTextPos(v.state, from), e.toTextPos(v.state, to)) }
    },
    insert: text => {
      const [v, e] = [view.current, editing()]
      if (!writing || !v || !e) return false
      const { from, to } = v.state.selection.main
      const [a, b] = [e.toTextPos(v.state, from), e.toTextPos(v.state, to)]
      editNote(old => { const put = old.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text; return { text: old.slice(0, a) + put + old.slice(b), pos: a + put.length } }, v)
      return true
    },
    paths: () => [...vault.notes.keys()],
    read: path => vault.notes.get(path)?.text ?? null,
    change: (path, before, after) => {
      if (!vault.notes.has(path)) throw new Error('There is no such note')
      let done = false
      changeNote(path, old => { done = old === before; return done ? after : old })
      return done || vault.notes.get(path)?.text === after
    },
    create: (path, text) => { if (!/\.md$/i.test(path)) throw new Error('The name of a note ends with .md'); vault.create(path, text) },
    open: path => { if (!vault.notes.has(path)) throw new Error('There is no such note'); open(path) },
    notice: text => setNotice({ text }),
  }
  const pluginDeskNow = useRef(pluginDesk)
  pluginDeskNow.current = pluginDesk
  useEffect(() => {
    // Always the newest one, because plugins stay while notes come and go.
    plugins.setDesk(Object.fromEntries(Object.keys(pluginDeskNow.current).map(k => [k, (...a: never[]) => (pluginDeskNow.current[k as keyof PluginDesk] as (...a: never[]) => unknown)(...a)])) as unknown as PluginDesk)
    const load = () => { plugins.load().catch(() => {}) }
    load()
    window.addEventListener(LOGGED_IN, load)
    return () => { window.removeEventListener(LOGGED_IN, load); plugins.stop() }
  }, [])
  const openText = openPath ? vault.notes.get(openPath)?.text : undefined
  useEffect(() => {
    if (!running.length) return
    const timer = setTimeout(() => { for (const h of running) h.noteChanged(openPath) }, 400)
    return () => clearTimeout(timer)
  }, [running, running.length, openPath, openText])
  const allTasks = [...tasks.overdue, ...tasks.today, ...tasks.later, ...tasks.none]
  const allCommands: Command[] = [
    { id: 'palette', name: t`Find a command or note`, key: 'Ctrl+P', run: () => { selected.current = getSelection()?.toString() ?? ''; setPalette('here') } },
    { id: 'search', name: t`Search in notes`, key: 'Ctrl+K', run: () => {
      // At once, or the first letters typed would still go into the note.
      flushSync(() => { setFocusMode(false); showSidebar(true); if (isPhone()) closeNote() })
      searchBox.current?.focus()
      searchBox.current?.select()
    } },
    { id: 'snippets', name: t`Commands and code`, key: 'Alt+S', run: () => setSnippets(true) },
    { id: 'new-note', name: t`New note`, key: 'Alt+N', run: newNote },
    { id: 'scratchpad', name: t`Scratchpad`, key: 'Alt+Q', run: () => void toggleScratch() },
    { id: 'today', name: t`Open today’s note`, key: 'Alt+D', run: () => void openToday() },
    { id: 'home', name: t`Home`, key: 'Alt+H', run: go('#home') },
    { id: 'calendar', name: t`Calendar`, key: 'Alt+C', run: go('#calendar') },
    { id: 'tasks', name: t`Tasks`, key: 'Alt+T', run: go('#tasks') },
    { id: 'cards', name: t`Flashcards`, key: 'Alt+F', run: go('#cards') },
    { id: 'review', name: t`Review all due flashcards`, key: 'Alt+R', run: go('#review/') },
    { id: 'exam', name: t`Flashcard exam`, run: go('#exam') },
    { id: 'listen', name: t`Listen to flashcards`, run: go('#listen'), when: canSpeak() },
    { id: 'new-event', name: t`New event`, key: 'Alt+E', run: () => setPlanning({ kind: 'event' }) },
    { id: 'free-times', name: t`When am I free?`, run: () => setPlanning({ kind: 'free' }) },
    { id: 'plan-task', name: t`Find time for a task`, run: () => setPlanning({ kind: 'task', task: null }) },
    { id: 'weekly-review', name: t`Weekly review`, run: () => setReviewing(true), when: !!vaultSettings },
    { id: 'repeat-today', name: t`Repeat today’s lessons`, run: () => askAi(repeatLessons(lessonsToday.map(n => n.path))), when: lessonsToday.length > 0 },
    { id: 'minutes', name: t`Minutes of this meeting with the AI`, run: () => setMinutes(openPath!), when: onNote },
    { id: 'learn', name: t`Learn`, key: 'Alt+L', run: go('#learn') },
    { id: 'summary', name: t`Write an exam summary`, run: () => setSummary({ topic: '', ...(openPath && vault.notes.has(openPath) && { paths: [openPath] }) }) },
    { id: 'objectives', name: t`Compare notes with learning goals`, run: () => setObjectives({ topic: '' }) },
    { id: 'old-exam', name: t`Practise an old exam`, run: go('#old-exam') },
    { id: 'graph', name: t`Graph`, key: 'Alt+G', run: go('#graph') },
    { id: 'own-tools', name: t`Own tools`, key: 'Alt+X', run: () => startTool(ownTools.length === 1 ? ownTools[0]! : null) },
    ...ownTools.map(x => ({ id: `own-tool-${x.id}`, name: t`Tool: ${x.name}`, run: () => startTool(x) })),
    ...running.flatMap(h => h.commands.map(c => ({ id: `plugin-${h.info.id}-${c.id}`, name: `${h.info.name}: ${c.name}`, run: () => h.runCommand(c.id) }))),
    { id: 'assistant', name: t`Ask AI`, key: 'Alt+A', when: !phoneApp, run: () => setAssistant(a => !a) },
    { id: 'reading', name: reading ? t`Edit this note` : t`Reading view`, key: 'Ctrl+E', run: toggleReading, when: onNote && !board },
    { id: 'beside', name: t`Open another note beside this one`, key: 'Alt+B', run: () => setPalette('beside'), when: !!shown && !phone },
    { id: 'other-half', name: t`Go to the other half of the window`, key: 'Alt+O', run: () => { activate(halves.find(h => h !== shown)!); requestAnimationFrame(() => view.current?.focus()) }, when: halves.length > 1 },
    { id: 'new-tab', name: t`Open a note in a new tab`, key: 'Alt+Shift+N', run: () => setPalette('tab'), when: !phone },
    { id: 'close-tab', name: t`Close this tab`, key: 'Alt+W', run: () => closeTab(shown!), when: !!shown && !phone },
    { id: 'next-tab', name: t`Next tab`, key: 'Alt+PageDown', run: () => nextTab(1), when: tabs.current.tabs.length > 0 && !phone },
    { id: 'previous-tab', name: t`Previous tab`, key: 'Alt+PageUp', run: () => nextTab(-1), when: tabs.current.tabs.length > 0 && !phone },
    { id: 'fold', name: t`Collapse or open the part with the cursor`, key: 'Ctrl+.', run: inEditor('toggleFold'), when: writing },
    { id: 'fold-all', name: t`Collapse or open all parts`, key: 'Alt+Z', run: inEditor('toggleAllFolds'), when: writing },
    { id: 'details', name: t`Show or hide the details`, key: 'Alt+I', run: () => showDetails(!details), when: onNote },
    { id: 'sidebar', name: t`Show or hide the sidebar`, key: 'Ctrl+\\', run: () => showSidebar(!sidebarShown) },
    { id: 'width', name: wide ? t`Width of a page` : t`Full width`, key: 'Alt+Shift+W', run: toggleWidth, when: onNote && !board && !isPhone() },
    { id: 'focus', name: t`Focus mode`, key: 'Alt+Shift+F', run: () => setFocusMode(f => !f), when: !isPhone() },
    { id: 'pin', name: openPath && prefs.pins.includes(openPath) ? t`Unpin this note` : t`Pin this note`, run: () => togglePin(openPath!), when: onNote },
    { id: 'rename', name: t`Rename or move this note`, key: 'F2', run: () => askRename(shown!), when: !!shown },
    { id: 'duplicate', name: t`Duplicate this note`, run: () => void duplicate(openPath!), when: onNote },
    { id: 'split', name: t`Make a part of this note a note of its own`, run: () => askSplit(openPath!), when: onNote && !canBoard },
    { id: 'merge', name: t`Merge this note with others`, run: () => askMerge([openPath!]), when: onNote && !canBoard },
    { id: 'find', name: t`Find and replace in this note`, key: 'Ctrl+F', run: find, when: writing },
    { id: 'replace-all', name: t`Find and replace in all notes`, key: 'Ctrl+Shift+F', run: () => { const text = (palette ? selected.current : getSelection()?.toString() ?? '').trim(); setReplacing(text.length > 100 || text.includes('\n') ? '' : text) } },
    { id: 'highlight', name: t`Highlight`, key: 'Ctrl+Shift+H', run: highlight, when: writing },
    { id: 'problem', name: t`Next mistake in the text`, key: 'Alt+K', run: nextMistake, when: writing },
    { id: 'table', name: t`Insert table`, run: inEditor('insertTable'), when: writing },
    { id: 'footnote', name: t`Insert footnote`, run: inEditor('insertFootnote'), when: writing },
    { id: 'template', name: t`Insert template`, run: chooseTemplate, when: onNote },
    { id: 'notetable', name: t`Table from notes…`, run: () => insert('table'), when: writing },
    { id: 'clip', name: t`Save a web page`, run: () => inbox.set({ url: '', title: '', html: '', selection: '', state: 'address' }) },
    { id: 'drawing', name: t`Insert a drawing`, key: 'Alt+Shift+D', run: () => draw(), when: onNote && !board },
    { id: 'ink', name: inkOn ? t`Stop writing on the page` : t`Write by hand on the page`, run: toggleInk, when: onNote && !board },
    { id: 'record', name: note ? t`Record a voice note into this note` : t`Record a voice note`, run: () => record(openPath), when: Recorder.possible() },
    { id: 'writeout', name: t`Write out a recording`, run: () => setWriteOut({ note: openPath!, files: recordingsIn(openPath!) }), when: !!note && recordingsIn(note.path).length > 0 },
    { id: 'runbook', name: t`Start a runbook`, run: chooseRunbook },
    { id: 'run', name: t`Start a run of this note`, run: () => beginRun(openPath!), when: !!note && !run },
    { id: 'starters', name: t`Add templates for servers, runbooks, incidents, changes and decisions`, run: addStarters },
    { id: 'upload-files', name: t`Upload files…`, run: () => fileActions.upload('files', '') },
    { id: 'upload-folder', name: t`Upload a folder…`, run: () => fileActions.upload('folder', ''), when: canPickFolders() },
    { id: 'attach', name: t`Insert image or file`, run: () => filePicker.current!.click(), when: onNote },
    { id: 'picture-cards', name: t`Hide parts of a picture as flashcards`, run: () => setHiding({ path: openPath! }), when: onNote },
    { id: 'draft-cards', name: t`Create flashcards with AI`, run: () => setDrafting({ path: openPath! }), when: onNote },
    { id: 'test-me', name: t`Test me on this note`, run: () => askAi(testMe(openPath!)), when: onNote },
    { id: 'explain', name: t`I explain this note, the AI checks`, run: () => askAi(explainMyself(openPath!)), when: onNote },
    { id: 'read-again', name: t`Read this note again after growing breaks`, run: () => readAgain(openPath!), when: onNote && !!cardSettings.settings && !cardSettings.problem && !!vault.notes.get(openPath!) && !isReviewed(vault.notes.get(openPath!)!, cardSettings.settings) },
    { id: 'note-graph', name: t`Show this note in the graph`, run: showGraph, when: onNote },
    { id: 'versions', name: t`Version history of this note`, run: () => setVersionsOf(openPath), when: onNote },
    { id: 'compare', name: t`Compare this note with another`, run: compare, when: onNote },
    { id: 'compare-code', name: t`Compare two code blocks of this note`, run: () => setComparing(startWith(openPath!, openPath!)), when: !!note && codeBlocks(note.text).length > 1 },
    { id: 'expiries', name: t`Show expiry dates`, run: () => { location.hash = '#cleanup' }, when: expiries.length > 0 },
    { id: 'checked', name: t`Mark this note as checked today`, run: () => checked(openPath!), when: !!note && !!checkOf(note, prefs, null) },
    { id: 'share', name: t`Share this note by link`, run: () => setSharing(openPath), when: onNote && !alone },
    { id: 'print', name: t`Print or save as PDF`, run: print, when: onNote && !board && !phoneApp },
    { id: 'word', name: t`Save this note as a Word file or PDF`, run: () => setBinding({ title: nameOf(openPath!), paths: [openPath!] }), when: onNote },
    { id: 'delete', name: t`Delete this note`, run: () => removeAll([shown!]), when: !!shown },
    { id: 'deleted', name: t`Deleted notes and files`, run: () => setDeletedOpen(true) },
    { id: 'cleanup', name: t`Clean up: broken links, unused files and more`, run: go('#cleanup') },
    { id: 'export', name: t`Download all notes as ZIP`, run: () => void exportZip() },
    { id: 'restore-zip', name: t`Bring back notes from a ZIP file…`, run: restoreZip },
    { id: 'random', name: t`Open a random note`, run: () => { const all = [...vault.notes.keys()]; if (all.length) open(all[Math.floor(Math.random() * all.length)]!) } },
    { id: 'new-folder', name: t`New folder`, run: () => newFolder() },
    { id: 'new-board', name: t`New Kanban board`, run: newBoard },
    { id: 'theme', name: t`Switch between light and dark`, run: () => settings.set('theme', isDark() ? 'light' : 'dark'), when: !hasOwnColors(prefs) },
    { id: 'sync', name: t`Sync now`, key: 'Ctrl+S', run: () => void vault.sync() },
    { id: 'settings', name: t`Settings`, key: 'Ctrl+,', run: () => setSettingsAt('') },
  ]
  const commands = allCommands.filter(c => commandOn(prefs, c.id))
  const commandsNow = useRef(commands)
  commandsNow.current = commands
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const combo = comboOf(e)
      if (!combo) return
      const { keys } = settings.get()
      const list = commandsNow.current
      const command = list.find(c => keyOf(c, keys) === combo) ?? (combo === 'Ctrl+O' || combo === 'Ctrl+Shift+F' ? list.find(c => c.id === 'search') : undefined)
      if (!command || command.when === false) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) command.run()
    }
    // Capture, so the shortcuts win over the editor's own.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const { hash } = location
  // Where reminders lead to.
  useEffect(() => {
    const event = eventFromHash()
    // Right after the start, the notes may not be there yet.
    if (event && vault.notes.size) {
      const path = findLesson(vault, { title: event.title, firstDay: event.day })
      location.replace(path ? hashFor(path) : '#calendar/' + event.day)
    }
    if (hash === '#weekly') { location.replace('#learn'); setReviewing(true) }
  }, [hash, vault, vault.listVersion])
  const openNote = openPath ? vault.notes.get(openPath) : undefined
  const canRate = !!openNote && !!cardSettings.settings && !cardSettings.problem
  const review = canRate ? reviewOf(openNote, cardSettings.settings!) : null
  const hint = (id: string, text: string) => { const c = commands.find(x => x.id === id)!; const k = keyOf(c, prefs.keys); return k ? `${text} (${k})` : text }
  const current: View | null = cards ? 'cards' : graph ? 'graph' : page === 'cleanup' ? null : page === 'old-exam' ? 'learn' : page ?? (shown ? (isPhone() ? 'notes' : null) : isPhone() ? 'notes' : 'home')
  const inNote = !!shown || (!!cards && cards.deck !== null)
  const home = page === 'home' || (!hashPath && !cards && !graph && !page)
  const runs = useMemo(() => (home ? [...vault.notes.values()].filter(n => runOf(n)?.running) : []), [home, vault, vault.textVersion, vault.listVersion])
  const focusToday = useMemo(() => (home && vaultSettings ? lastDays(vault.notes, vaultSettings.daily, 1)[0]!.minutes : 0), [home, vaultSettings, localDay, vault, vault.textVersion, vault.listVersion])
  const runbooks = on('runbooks')
  const anySnippets = useMemo(() => home && runbooks && hasSnippets(vault.notes.values()), [home, runbooks, vault, vault.textVersion, vault.listVersion])

  return (
    <div className={`workspace ${simple ? 'simple' : ''} ${shown || cards || graph || page ? 'has-note' : ''} ${inNote ? 'in-note' : ''} ${graph ? 'graph-page' : ''} ${details && openPath ? 'has-details' : ''} ${sidebarShown ? '' : 'no-sidebar'} ${assistant ? 'has-assistant' : ''} ${focusMode ? 'focus-mode' : ''}`}>
      <Rail off={[...prefs.areasOff, ...(['calendar', 'tasks', 'ai', 'scratch'] as const).filter(x => !has(x))]} view={current} assistant={assistant} tasks={tasks.overdue.length + tasks.today.length} cards={due}
        onView={v => { location.hash = v === 'notes' ? '' : '#' + v }} onAssistant={() => setAssistant(a => !a)} scratch={scratchOpen} onScratch={() => void toggleScratch()} onSettings={() => setSettingsAt('')} />
      <Sidebar vault={vault} meaning={meaning} texts={texts} onPicture={path => setShowText({ path })} openPath={shown} reveal={reveal} searchBox={searchBox} status={status} failed={s.kind === 'error'}
        onOpen={open} onCreate={askNew} onNewNote={newNote} onNewFolder={() => newFolder()} onReplace={setReplacing} files={fileActions} pins={pins} searches={prefs.searches}
        onSaveSearch={saveSearch} onForgetSearch={query => settings.set('searches', prefs.searches.filter(x => x.query !== query))}
        query={query} onQuery={setQuery} onRenameTag={askRenameTag} onToday={() => void openToday()}
        onGraph={on('graph') ? go('#graph') : null} onScratch={() => void toggleScratch()} onSync={() => void vault.sync()} onDeleted={() => setDeletedOpen(true)} />
      <main>
        {(tabs.current.tabs.length > 1 || halves.length > 1) && !phone && <TabBar open={tabs.current} shown={shown} onOpen={open} onClose={closeTab} onMove={(path, to) => setTabs(o => moved(o, path, to))} onNew={() => setPalette('tab')} />}
        <header className="note-bar">
          <button className="phone-only icon back" aria-label={cards && cards.deck !== null ? t`Back to all decks` : t`Back to all notes`}
            onClick={() => { if (cards && cards.deck !== null) location.hash = '#cards'; else closeNote() }}><ArrowLeft /></button>
          <button className="desktop-only icon" aria-label={t`Show or hide the sidebar`} title={hint('sidebar', t`Sidebar`)} aria-expanded={sidebarShown} onClick={() => showSidebar(!sidebarShown)}><PanelLeft /></button>
          {cards && <div className="note-title">{cards.deck === null ? t`Flashcards` : cards.exam ? t`Exam` : cards.listen ? t`Listen` : cards.deck.replaceAll('/', ' / ') || t`All flashcards`}</div>}
          {graph && <div className="note-title">{graph.around ? t`Around “${nameOf(graph.around)}”` : t`Graph`}</div>}
          {page && <div className="note-title">{{ calendar: t`Calendar`, tasks: t`Tasks`, home: t`Home`, learn: t`Learn`, 'old-exam': t`Practise an old exam`, cleanup: t`Clean up` }[page]}</div>}
          {!shown && has('scratch') && <button className="phone-only icon" aria-label={t`Scratchpad`} onClick={() => void toggleScratch()}><StickyNote /></button>}
          {openPath && note && (
            <>
              <div className="note-title">
                {folderOf(openPath) && <span className="muted">{folderOf(openPath).replaceAll('/', ' / ')}<span className="desktop-only"> / </span></span>}<span>{nameOf(openPath)}</span>
              </div>
              <span className={`save ${s.kind === 'error' ? 'error' : ''}`} role="status" data-synced={!isWaiting(note)} data-twice={!isWaiting(note) && sidebarShown && !focusMode && status === t`Synced`}>
                {/* A phone shows a dot or a cloud, so that the name has room. The words stay for screen readers. */}
                {isWaiting(note) && (s.kind === 'offline' || s.kind === 'error') && <CloudOff className="phone-only" />}
                <span>{isWaiting(note) ? (s.kind === 'offline' || s.kind === 'error' ? t`On this device` : t`Syncing…`) : t`Synced`}</span>
              </span>
              {word > 0 && !simple && <span className="desktop-only muted words">{word === 1 ? t`1 word` : t`${word} words`}</span>}
              {canBoard && <button className="details-toggle board-toggle" onClick={() => showBoard(openPath, !board)}>{board ? t`Text` : t`Board`}</button>}
              {!board && (reading || has('read')) && <button className="icon" aria-label={reading ? t`Edit` : t`Reading view`} title={hint('reading', reading ? t`Edit` : t`Reading view`)} onClick={toggleReading}>{reading ? <PenLine /> : <BookOpen />}</button>}
              {!board && has('draw') && <button className="icon draw-toggle" aria-label={t`Write by hand`} title={hint('drawing', t`Write by hand`)} onPointerDown={e => e.preventDefault()} onClick={() => draw()}><Signature /></button>}
              {!board && has('draw') && <button className="icon" aria-label={t`Write on the page`} title={t`Write on the page, over and between the text`} aria-pressed={inkOn} onPointerDown={e => e.preventDefault()} onClick={toggleInk}><NotebookPen /></button>}
              {!board && has('width') && <button className="icon desktop-only wide-toggle" aria-label={wide ? t`Width of a page` : t`Full width`} title={hint('width', wide ? t`Width of a page` : t`Full width`)} onClick={toggleWidth}>{wide ? <FoldHorizontal /> : <UnfoldHorizontal />}</button>}
              {has('beside') && <button className="icon desktop-only beside-toggle" aria-label={t`Open another note beside this one`} title={hint('beside', t`Open another note beside this one`)} onClick={() => setPalette('beside')}><Columns2 /></button>}
              {!phoneApp && has('ai') && <button className="phone-only icon" aria-label={t`Ask AI`} onClick={() => setAssistant(true)}><Sparkles /></button>}
              {(details || has('details')) && <button className="icon details-toggle" aria-label={t`Details`} title={hint('details', t`Outline, properties and links`)} aria-expanded={details} onClick={() => showDetails(!details)}>{phone ? <X /> : <PanelRight />}</button>}
              <details className="menu" onClick={e => { if ((e.target as HTMLElement).closest('.menu-items')) e.currentTarget.open = false }}
                onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
                <summary aria-label={t`Note menu`}><Ellipsis /></summary>
                {simple ? <div className="menu-items">
                  {has('details') && <button className="phone-only" onClick={() => showDetails(!details)}><PanelRight />{t`Details`}</button>}
                  {!board && has('draw') && <button className="phone-only" onClick={() => draw()}><Signature />{t`Write by hand`}</button>}
                  <button onClick={() => askRename(openPath)}><FolderInput />{t`Rename or move`}</button>
                  {!alone && <button onClick={() => setSharing(openPath)}><Share2 />{t`Share`}</button>}
                  {!board && !phoneApp && <button onClick={print}><Printer />{t`Print or save as PDF`}</button>}
                  <hr />
                  <button className="danger" onClick={() => removeAll([openPath])}><Trash2 />{t`Delete`}</button>
                </div> : <div className="menu-items">
                  <button className="phone-only" onClick={() => showDetails(!details)}><PanelRight />{t`Details`}</button>
                  {!board && <button className="phone-only" onClick={() => draw()}><Signature />{t`Write by hand`}</button>}
                  <button onClick={() => togglePin(openPath)}>{prefs.pins.includes(openPath) ? <><PinOff />{t`Unpin`}</> : <><Pin />{t`Pin`}</>}</button>
                  <button onClick={() => askRename(openPath)}><FolderInput />{t`Rename or move`}</button>
                  <button onClick={() => void duplicate(openPath)}><Copy />{t`Duplicate`}</button>
                  {!canBoard && <button onClick={() => askSplit(openPath)}><Scissors />{t`Split…`}</button>}
                  {!canBoard && <button onClick={() => askMerge([openPath])}><Combine />{t`Merge with…`}</button>}
                  {writing && <button onClick={find}><Search />{t`Find and replace`}</button>}
                  {writing && <button onClick={inEditor('toggleAllFolds')}><ListCollapse />{t`Collapse or open all parts`}</button>}
                  {on('graph') && <button onClick={showGraph}><Waypoints />{t`Show in graph`}</button>}
                  <hr />
                  <button onClick={() => filePicker.current!.click()}><ImagePlus />{t`Insert image or file`}</button>
                  <button onClick={chooseTemplate}><LayoutTemplate />{t`Insert template`}</button>
                  <button className="phone-only" onClick={() => void toggleScratch()}><StickyNote />{t`Scratchpad`}</button>
                  {ownTools.length > 0 && on('tools') && <button onClick={() => startTool(null)}><Wrench />{t`Own tools`}</button>}
                  {isRunbook(note) && on('runbooks') && <button onClick={() => beginRun(openPath)}><Play />{t`Start a run of this note`}</button>}
                  <hr />
                  {on('cards') && <button onClick={() => setDrafting({ path: openPath })}><GalleryVerticalEnd />{t`Create flashcards with AI`}</button>}
                  {on('cards') && <button onClick={() => setHiding({ path: openPath })}><EyeOff />{t`Hide parts of a picture as flashcards`}</button>}
                  {(isMeeting(note.text) || recordingsIn(openPath).length > 0) && <button onClick={() => setMinutes(openPath)}><Mic />{t`Minutes with the AI`}</button>}
                  <hr />
                  <button onClick={() => setVersionsOf(openPath)}><HistoryIcon />{t`Version history`}</button>
                  <button onClick={compare}><FileDiff />{t`Compare with…`}</button>
                  {!alone && <button onClick={() => setSharing(openPath)}><Share2 />{t`Share by link`}</button>}
                  {!board && !phoneApp && <button onClick={print}><Printer />{t`Print or save as PDF`}</button>}
                  <button className="desktop-only" onClick={() => setFocusMode(true)}><Maximize2 />{t`Focus mode`}</button>
                  <hr />
                  <button className="danger" onClick={() => removeAll([openPath])}><Trash2 />{t`Delete`}</button>
                </div>}
              </details>
            </>
          )}
          {shown && !openPath && (
            <>
              <div className="note-title">{folderOf(shown) && <span className="muted">{folderOf(shown).replaceAll('/', ' / ')}<span className="desktop-only"> / </span></span>}<span>{nameOf(shown)}</span></div>
              {inNextcloud && isEditable(shown) && <a className="icon button" href={nextcloudLink(shown)} target="_blank" rel="noopener" aria-label={t`Edit in Nextcloud`} title={t`Edit in Nextcloud`}><SquarePen /></a>}
              <a className="icon button" href={vault.fileUrl(shown)} download={nameOf(shown)} aria-label={t`Save this file on the device`} title={t`Save this file on the device`}><Download /></a>
              <button className="icon desktop-only" aria-label={t`Open another note beside this one`} title={hint('beside', t`Open another note beside this one`)} onClick={() => setPalette('beside')}><Columns2 /></button>
            </>
          )}
          {focusMode && <button className="icon desktop-only" aria-label={t`Leave focus mode`} title={hint('focus', t`Leave focus mode`)} onClick={() => setFocusMode(false)}><Minimize2 /></button>}
        </header>
        {inkOn && writing && <InkBar store={ink} onDone={stopInk} />}
        {simple && writing && !inkOn && !phone && <SimpleBar run={simpleRun} cards={!!cardSettings.settings} />}
        {updateReady && (
          <div className="notice" role="status"><span>{t`A new version of Topaz is ready.`}</span><button onClick={updateReady}>{t`Reload`}</button></div>
        )}
        <StorageNotice vault={vault} />
        <OutboxNotice onShow={() => setDeciding(true)} />
        {vault.missing.length > 0 && (
          <div className="notice" role="alert">
            <span>{t`The server no longer has ${vault.missing.length} of your notes. They are still on this device. If you did not delete them, look at the server first.`}</span>
            <button onClick={() => void vault.sendMissing()}>{t`Send them again`}</button>
            <button onClick={() => { if (confirm(t`Delete ${vault.missing.length} notes on this device, too?`)) void vault.dropMissing() }}>{t`Delete here, too`}</button>
          </div>
        )}
        <LoginNotice onSettings={() => setSettingsAt('account')} />
        {Recorder.possible() && <RecordingBar vault={dbName} isMeeting={path => isMeeting(vault.notes.get(path)?.text ?? '')} onSave={keepRecording} onDiscard={run => { if (confirm(t`Discard the recording?` + ' ' + t`It cannot be brought back.`)) run() }} />}
        {notice && (
          <div className="notice" role="status">
            <span>{notice.text}</span>
            {notice.action && <button onClick={() => { setNotice(null); notice.action!.run() }}>{notice.action.label}</button>}
            <button onClick={() => setNotice(null)}>{t`Dismiss`}</button>
          </div>
        )}
        {on('learn') && <ExamDay vault={vault} config={cardSettings} day={day} />}
        <ReminderSync vault={vault} dbName={dbName} config={cardSettings} templates={vaultSettings?.templates.folder} />
        {vaultSettings && <FocusBar dbName={dbName} onEnd={endFocus} />}
        {review && (!review.due || review.due <= day) && (
          <div className="notice" role="group" aria-label={t`Read again`}>
            <span>{t`When you have read it: how well did you still know this note?`}</span>
            {([['hard', t`Hard`], ['good', t`Good`], ['easy', t`Easy`]] as const).map(([r, name]) => <button key={r} onClick={() => rate(openPath!, r)}>{name}</button>)}
          </div>
        )}
        {openPath && expiringHere.length > 0 && <ExpiryNotice key={'expiry ' + openPath} list={expiringHere} today={localDay} onRenew={day => { try { changeNote(openPath, text => { const next = renew(text, day); if (next === null) throw new Error(t`The properties of this note cannot be changed here.`); return next }) } catch (e) { setNotice({ text: errorText(e) }) } }} />}
        {openPath && checkHere && (
          <div className="notice" role="group" aria-label={t`Check this note`}>
            <span>{checkHere.checked ? t`Last checked on ${dayName(checkHere.checked)}. Is everything still right?` : checkHere.changed ? t`Nobody has checked this since ${dayName(checkHere.changed)}. Is everything still right?` : t`Is everything in this note still right?`}</span>
            <button onClick={() => checked(openPath)}>{t`Checked today`}</button>
          </div>
        )}
        {openPath && note && !run && isRunbook(note) && on('runbooks') && <div className="notice"><span>{t`This is a runbook.`}</span><button onClick={() => beginRun(openPath)}>{t`Start`}</button></div>}
        {openPath && run?.running && <RunBar key={'run ' + openPath} run={run} steps={steps} onMark={(step, state) => mark(openPath, step, state)} onShow={openStep} onFinish={() => {
          // The text itself, because the bar follows it with a short delay.
          const left = stepsOf(vault.notes.get(openPath)?.text ?? '').filter(s => s.state === 'open').length
          if (left && !confirm(t`${left} steps are not done yet. Finish anyway?`)) return
          let done = ''
          changeNote(openPath, text => (done = finishRun(text)))
          const at = done.lastIndexOf('\n**') + 1
          open(openPath, { at: { from: at, to: done.indexOf('**', at + 2) + 2 } })
        }} />}
        {openPath && !board && <NameNotice key={'name ' + openPath} vault={vault} path={openPath} onRename={name => {
          // Whoever is writing goes on at the same place.
          const at = view.current?.state.selection.main.head
          // The editor of the new name takes it as soon as it is there.
          if (rename(openPath, name) && !reading && at !== undefined) target.current = { at: { from: at, to: at }, focus: true }
        }} />}
        {openPath && <SecretNotice key={openPath} vault={vault} dbName={dbName} path={openPath} onShow={at => { setViewMode({ path: openPath, reading: false }); if (board) showBoard(openPath, false); open(openPath, { at }) }} />}
        <input ref={filePicker} type="file" multiple hidden aria-label={t`Files to insert`}
          onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) void attach(files) }} />
        <div className={`note-body ${board ? 'as-board' : ''}`} hidden={!shown}>
          <div className="halves-box">
            <div className={`halves ${halves.length > 1 ? 'two' : ''}`} style={{ '--share': `${tabs.current.share}%` } as React.CSSProperties}>
              {halves.flatMap((path, i) => [
                i > 0 && <Divider key="divider" share={tabs.current.share} onShare={share => setTabs(o => ({ ...o, share }))} />,
                isPdf(path) ? (
                  <Crash key={path} on={path}>
                    <PdfPane vault={vault} texts={texts} onText={page => setShowText({ path, page })} dbName={dbName} path={path} active={path === shown} half={halves.length > 1} target={pdfPlace?.path === path ? pdfPlace : null} quoteInto={nameOf(noteFor(path))}
                      onActivate={() => activate(path)} onClose={() => closeHalf(path)} onQuote={(text, place) => quotePdf(path, text, place)} onCopy={place => void copyPdfLink(path, place)}
                      onAsk={(text, page) => askAboutPdf(path, text, page)} onCards={list => cardsFromPdf(path, list)} onMark={(m: Mark) => open(m.note, { at: { from: m.from, to: m.to } }, 'beside')} />
                  </Crash>
                ) : isBase(path) || isCanvas(path) ? (
                  <Crash key={path} on={path}>
                    <FilePane vault={vault} path={path} active={path === shown} half={halves.length > 1} onActivate={() => activate(path)} onClose={() => closeHalf(path)} />
                  </Crash>
                ) : isDocument(path) ? (
                  <Crash key={path} on={path}>
                    <OfficePane vault={vault} dbName={dbName} path={path} active={path === shown} half={halves.length > 1} target={pdfPlace?.path === path ? pdfPlace : null} quoteInto={nameOf(noteFor(path))}
                      onActivate={() => activate(path)} onClose={() => closeHalf(path)} onQuote={(text, place, title) => quotePdf(path, text, place, title)} onCopy={(place, title) => void copyPdfLink(path, place, title)}
                      onAsk={(text, page) => askAboutPdf(path, text, page)} onCards={list => cardsFromPdf(path, list)} />
                  </Crash>
                ) : <Pane key={path} vault={vault} dbName={dbName} path={path} reading={readingOf(path)} board={boardOf(path)} active={path === shown} half={halves.length > 1}
                  linksOf={linksOf} cards={cardSettings.settings} onView={onView} reader={r => { if (r) readers.current.set(path, r); else readers.current.delete(path) }}
                  onActivate={() => activate(path)} onClose={() => closeHalf(path)} onEdit={change => changeNote(path, change)} />,
              ])}
            </div>
          </div>
          <Crash on={openPath}>
          {details && openPath && <Details meaning={meaning} templates={vaultSettings?.templates.folder || 'Templates'} vault={vault} path={openPath} onEdit={change => editNote(text => ({ text: change(text) }))}
            onOpen={(path, at) => { if (isPhone()) setDetails(false); open(path, { at }) }} onGraph={showGraph} onLink={makeLink}
            onHeading={(index, at) => {
              if (isPhone()) setDetails(false)
              if (reading) requestAnimationFrame(() => toHeading(index))
              else open(openPath, { at: { from: at, to: at } })
            }} onSplit={canBoard ? null : () => askSplit(openPath)} />}
          </Crash>
        </div>
        {simple && writing && phone && <SimpleBar phone run={simpleRun} cards={!!cardSettings.settings} />}
        {openPath && !board && !reading && !simple && (
          <div className="toolbar" role="toolbar" aria-label={t`Formatting`} onPointerDown={e => e.preventDefault()}>
            {editing()?.toolbar.map(t => (
              <button key={t.title} aria-label={t.title} onClick={() => { const v = view.current; if (!v) return; if (t.look) return highlight(); t.run(v); v.focus() }}>{t.look ? <span className={t.look}>{t.label}</span> : t.label}</button>
            ))}
          </div>
        )}
        <Crash on={hash}>
        {cards && (cards.deck === null
          ? <Decks vault={vault} dbName={dbName} config={cardSettings} day={day} onOpen={(path, at) => open(path, { at })} onAiSettings={() => setSettingsAt('ai')} />
          : cards.listen ? <Listen vault={vault} dbName={dbName} config={cardSettings} day={day} onOpen={(path, at) => open(path, { at })} />
          : cards.exam ? <Exam vault={vault} dbName={dbName} config={cardSettings} day={day} onOpen={(path, at) => open(path, { at })} onAiSettings={() => setSettingsAt('ai')} onAsking={askingCard} />
          : <Review key={cards.deck} vault={vault} dbName={dbName} config={cardSettings} deck={cards.deck} day={day} onOpen={(path, at) => open(path, { at })} onAiSettings={() => setSettingsAt('ai')} onAsking={askingCard} />
        )}
        {graph && <Graph vault={vault} around={graph.around} onOpen={path => open(path)} />}
        {page === 'cleanup' && <Cleanup scratch={scratchNote} expiries={expiries} today={localDay} checks={checks} onChecked={checked} vault={vault} templates={vaultSettings?.templates.folder} daily={vaultSettings?.daily.folder} onOpen={(path, at) => open(path, { at })}
          onCreate={askNew} onDeleteNote={path => removeAll([path])} onDeleteFile={path => removeAll([path])} />}
        {page === 'learn' && <Learn vault={vault} dbName={dbName} config={cardSettings} settings={vaultSettings} day={day} onOpen={path => open(path)} onNote={line => noteDown(line)} onLookBack={paths => askAi(lookBack(paths))} onSummary={(topic, deck) => setSummary({ topic, ...(deck !== null && { choice: { kind: 'deck', name: deck } }) })} onGoal={() => setSettingsAt('cards')}
          lessons={{ notes: lessonsToday, onAsk: paths => askAi(repeatLessons(paths)), onCards: path => setDrafting({ path }), onOpen: path => open(path) }} onReview={() => setReviewing(true)} onLesson={o => void openLesson(o)} onNotice={setNotice}
          onObjectives={(topic, deck) => setObjectives({ topic, ...(deck !== null && { choice: { kind: 'deck', name: deck } }) })} />}
        {page === 'old-exam' && <OldExam key={dbName} vault={vault} texts={texts} dbName={dbName} cards={cardSettings.problem ? null : cardSettings.settings} attachments={vaultSettings?.attachmentFolder ?? null}
          onPick={(title, paths, run) => setPicking({ title, paths, run })} onOpen={path => open(path)} onAiSettings={() => setSettingsAt('ai')} />}
        {page === 'tasks' && <Tasks groups={tasks} day={localDay} onTick={tick} onOpen={openTask} onPriority={(task, p) => swapLine(task.path, task.line, task.raw, withPriority(task.raw, p))} onNewBoard={newBoard} onNames={() => setSettingsAt('calendar')} onAddIssue={addIssue} onOpenNote={path => open(path)} onPlan={task => setPlanning({ kind: 'task', task })} />}
        {page === 'calendar' && (
            <Calendar expiries={expiries} vault={vault} dbName={dbName} settings={vaultSettings} tasks={tasks} onDaily={d => void openToday(d)} onTick={tick} onOpenTask={openTask} onLesson={o => void openLesson(o)} onPlan={setPlanning} onNotice={setNotice} />
        )}
        {hashPath && !shown && <p className="empty muted">{vault.notes.size ? t`There is no note “${nameOf(hashPath)}” here.` : t`Loading notes…`}</p>}
        {home && <Home onGoal={() => setSettingsAt('cards')} onSettings={() => setSettingsAt('')} onSnippets={anySnippets ? () => setSnippets(true) : null} checks={checks.length} expiring={expiring} dbName={dbName} vault={vault} onLesson={o => void openLesson(o)} day={day} tasks={tasks} due={due} left={allCards && allCards.due + allCards.fresh} hasCards={!!allCards?.total} focus={focusToday} pins={pins} recent={recent} runs={runs} capture={{ draft, onRecord: Recorder.possible() ? record : undefined, onDraw: has('draw') ? draw : undefined, into: capturePath ? t`“${nameOf(capturePath + '.md')}”` : t`today’s note`, onSave: capture, onPickNote: run => setPicking({ title: t`Save to a note`, paths: [...vault.notes.keys()], run }) }}
          lessons={{ notes: toRepeat(lessonsToday, formatDate(new Date(), 'HH:mm')), onAsk: paths => askAi(repeatLessons(paths)), onCards: path => setDrafting({ path }), onOpen: path => open(path) }} onPlan={setPlanning} onReview={() => setReviewing(true)}
          onOpen={path => open(path)} onTick={tick} onOpenTask={openTask} onToday={() => void openToday()} />}
        </Crash>
      </main>
      {scratchOpen && <Crash><Scratchpad vault={vault} dbName={dbName} path={scratchNote} linksOf={linksOf} onTask={scratched.task} onNote={scratched.note} onMove={scratched.move(scratchNote)} onLarge={() => { setScratch(false); setViewMode({ path: scratchNote, reading: false }); open(scratchNote, { focus: true }) }} onClose={() => setScratch(false)} /></Crash>}
      {running.filter(h => h.panel).sort((a, b) => a.used - b.used).map(h => <Crash key={h.info.id}><PluginPanel host={h} onOpen={path => { if (vault.notes.has(path)) open(path) }} /></Crash>)}
      <div id={BESIDE} />
      <Crash>{(assistant || chatGoesOn) && <Chats key={dbName} hidden={!assistant} onGoesOn={setChatGoesOn} onNews={tellOfChat} vault={vault} meaning={meaning} texts={texts} cards={cardSettings} dbName={dbName} onSave={saveAnswer} openName={openPath && nameOf(openPath)} openPath={openPath} start={asked} onStarted={() => setAsked(null)} onClose={() => setAssistant(false)} onAiSettings={() => setSettingsAt('ai')}
        context={() => {
          const v = view.current
          if (!openPath || !v || !prefs.aiContext) return {}
          const { from, to } = v.state.selection.main
          return { open: openPath, ...(from < to && { selection: forAi(v.state.doc.toString(), from, to).slice(0, 20_000) }) }
        }}
        onChange={changeNote}
        onOpen={path => { if (isPicture(path)) return setShowText({ path }); if (isPhone()) setAssistant(false); open(path) }} />}</Crash>
      {settingsAt !== null && <SettingsWindow vault={vault} meaning={meaning} texts={texts} offline={offlineFiles} dbName={dbName} section={settingsAt || null} onSection={id => setSettingsAt(id ?? '')} commands={commands} username={username}
        sync={{ status, failed: s.kind === 'error', address, notes: vault.notes.size, files: vault.files.size }}
        onSyncNow={() => void vault.sync(true, true)} onDownloadAgain={() => { setSettingsAt(null); void downloadAgain() }} onDeleted={() => { setSettingsAt(null); setDeletedOpen(true) }} onExport={() => { setSettingsAt(null); void exportZip() }} onRestore={() => { setSettingsAt(null); restoreZip() }} onCleanup={() => { setSettingsAt(null); location.hash = '#cleanup' }} onChangeVault={onChangeVault}
        onLogout={() => { setSettingsAt(null); void logout() }} onClose={() => setSettingsAt(null)} />}
      {sharing && <ShareDialog vault={vault} path={sharing} onClose={() => setSharing(null)} />}
      {versionsOf && <History vault={vault} path={versionsOf} onRestore={text => restoreVersion(versionsOf, text)} onClose={() => setVersionsOf(null)} />}
      {summary && <Summary vault={vault} texts={texts} cards={cardSettings.problem ? null : cardSettings.settings} day={day} templates={vaultSettings?.templates.folder || 'Templates'} start={summary}
        onPick={(title, paths, run) => setPicking({ title, paths, run })} onOpen={path => open(path)} onAiSettings={() => { setSummary(null); setSettingsAt('ai') }} onClose={() => setSummary(null)} />}
      {objectives && <Objectives vault={vault} texts={texts} cards={cardSettings.problem ? null : cardSettings.settings} day={day} templates={vaultSettings?.templates.folder || 'Templates'} start={objectives}
        onPick={(title, paths, run) => setPicking({ title, paths, run })} onOpen={path => open(path)} onAiSettings={() => { setObjectives(null); setSettingsAt('ai') }} onClose={() => setObjectives(null)} />}
      {planning && <CalendarDialogs key={planning.kind} what={planning} dbName={dbName} tasks={allTasks} onChange={setPlanning} onNotice={setNotice} onClose={() => setPlanning(p => (p === planning ? null : p))} />}
      {newCard && cardSettings.settings && <NewCardDialog path={newCard.path} front={newCard.front} settings={cardSettings.settings} onClose={() => setNewCard(null)} text={() => vault.notes.get(newCard.path)?.text ?? ''} onChange={text => changeNote(newCard.path, () => text)} />}
      {prefs.welcome && !clip && <Welcome onRestore={restoreZip} empty={vault.state.kind === 'synced' && !vault.notes.size}
        onExample={on('cards') && vaultSettings && cardSettings.settings && !cardSettings.problem ? () => { void import('./example.ts').then(m => m.addExample(vault, vaultSettings.attachmentFolder, cardSettings.settings!)).then(path => open(path), e => setNotice({ text: errorText(e) })) } : null} onClose={() => settings.set('welcome', false)} />}
      {deciding && <OutboxDialog onClose={() => setDeciding(false)} />}
      {reviewing && vaultSettings && <WeekReview vault={vault} dbName={dbName} settings={vaultSettings} tasks={tasks} expiries={expiries} today={localDay} onOpen={path => open(path)} onClose={() => setReviewing(false)} />}
      {minutes && <MinutesDialog vault={vault} path={minutes} today={localDay} silent={prefs.transcribeAi ? silentRecordings(minutes) : []} onWriteOut={files => { setMinutes(null); setWriteOut({ note: minutes, files }) }}
        onInsert={m => { changeNote(minutes, text => withMinutes(text, m, prefs.myNames)); if (openPath !== minutes) open(minutes) }} onAiSettings={() => { setMinutes(null); setSettingsAt('ai') }} onClose={() => setMinutes(null)} />}
      {tooling && <RunTool tools={ownTools} start={tooling.tool} source={tooling.source} onSettings={() => { setTooling(null); setSettingsAt('plugins') }} onClose={() => setTooling(null)}
        onPlace={(how, text) => {
          const { path, spot } = tooling.source
          const v = path && views.current.get(path)
          if (!path || !spot) return
          if (v) editNote(old => placed(old, spot, how, text), v)
          else vault.update(path, old => placed(old, spot, how, text).text)
        }} onTask={scratched.task} onNote={scratched.note} />}
      {snippets && <Snippets vault={vault} onOpen={(path, at) => open(path, { at })} onClose={() => setSnippets(false)} />}
      {replacing !== null && <ReplaceAll vault={vault} start={replacing} onReplace={replaceAll} onOpen={(path, at) => open(path, { at })} onClose={() => setReplacing(null)} />}
      {splitting && <SplitDialog vault={vault} path={splitting.path} selected={splitting.part} settings={cardSettings.settings ?? null} onSplit={(text, part, to) => split(splitting.path, text, part, to)} onClose={() => setSplitting(null)} />}
      {binding && <BookDialog vault={vault} start={binding} tags={cardSettings.settings?.flashcardTags ?? []} onDone={text => setNotice({ text })} onClose={() => setBinding(null)} />}
      {merging && <MergeDialog vault={vault} start={merging} settings={cardSettings.settings ?? null} onMerge={merge} onClose={() => setMerging(null)} />}
      {comparing && <Compare vault={vault} start={comparing} onPick={pickNote} onClose={() => setComparing(null)} />}
      {deletedOpen && <Deleted vault={vault} onRestore={restoreDeleted} onRestored={path => { if (isPage(path)) open(path); setNotice({ text: t`“${nameOf(path)}” is back.` }) }} onClose={() => setDeletedOpen(false)} />}
      {palette && <Palette how={palette} commands={commands} paths={[...vault.notes.keys(), ...[...vault.files.keys()].filter(isPage)]} aliases={[...vault.notes.values()].flatMap(n => aliasesOf(n).map((a): [string, string] => [a, n.path]))} recent={recent} onOpen={(path, how) => open(path, {}, how)} onClose={() => setPalette(null)} />}
      {hiding && <OcclusionDialog vault={vault} path={hiding.path} first={hiding.target} config={cardSettings} onClose={() => setHiding(null)} onSaved={n => setNotice({ text: n === 1 ? t`The picture has 1 flashcard now.` : t`The picture has ${n} flashcards now.`, brief: true })} />}
      {drafting && <DraftCards vault={vault} {...drafting} config={cardSettings} onClose={() => setDrafting(null)}
        onAiSettings={() => { setDrafting(null); setSettingsAt('ai') }}
        onAdded={n => setNotice({ text: n === 1 ? t`Added 1 flashcard at the end of “${nameOf(drafting.path)}”.` : t`Added ${n} flashcards at the end of “${nameOf(drafting.path)}”.`, ...(!halves.includes(drafting.path) && { action: { label: t`Open`, run: () => open(drafting.path, {}, phone ? 'here' : 'beside') } }) })} />}
      {picking && <Pick title={picking.title} paths={picking.paths} onPick={picking.run} onCreate={picking.create} onClose={() => setPicking(null)} />}
      {clip && <ClipDialog clip={clip} vault={vault} folder={prefs.clipFolder.trim().replace(/^\/+|\/+$/g, '')} folders={otherFolders()} onOpen={open} />}
      {writeOut && <TranscribeDialog vault={vault} files={writeOut.files} onInsert={(file, text) => insertTranscript(writeOut.note, file, text)} onAiSettings={() => { setWriteOut(null); setSettingsAt('ai') }} onClose={() => setWriteOut(null)} />}
      {showText && <PictureText key={`${showText.path} ${showText.page}`} vault={vault} texts={texts} {...showText} openPath={openPath} onOpen={(path, at) => open(path, { at })} onInsert={insertPictureText}
        onQuote={(text, page) => quotePdf(showText.path, text, { page, selection: null })} onAsk={(text, page) => askAboutText(showText.path, text, page)} onAiSettings={() => setSettingsAt('ai')} onClose={() => setShowText(null)} />}
      {drawing && <DrawingDialog start={drawing.drawing} existing={!!drawing.path} unsaved={!!drawing.unsaved} onDraft={d => { const { unsaved: _, ...draft } = drawing; void keepDraft(dbName, { ...draft, drawing: d }) }} onSave={d => saveDrawing(drawing, d)} onText={() => { if (drawing.path) setShowText({ path: drawing.path }) }} onRemove={() => removeDrawing(drawing)} onClose={() => { setDrawing(null); void keepDraft(dbName, null) }} />}
      {tableAt && <TableDialog code={tableAt.code} files={baseFiles} folders={otherFolders()} tags={allTags(vault.notes.values())} onSave={saveTable} onClose={() => setTableAt(null)} />}
      {choosing && <PickFolder title={choosing.title} folders={choosing.folders} onPick={choosing.run} onClose={() => setChoosing(null)} />}
      {filling && <Fill code={filling.code} path={openPath ?? ''} text={(openPath && vault.notes.get(openPath)?.text) || ''} onDone={copied => { setFilling(null); filling.done(copied) }} />}
      {prefs.linkPreviews && <LinkPreview vault={vault} />}
      {newAt !== null && <NewNote vault={vault} value={newAt} onCreate={create} onOpen={open} onClose={() => askNew(null)} />}
      {ask && <AskDialog ask={ask} onClose={() => setAsk(null)} />}
    </div>
  )
}
