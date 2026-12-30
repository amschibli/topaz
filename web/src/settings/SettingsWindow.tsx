import { ClipButton } from '../clip/ClipButton.tsx'
import { alone, desktop, phoneApp } from '../desktop.ts'
import { TranscribePart } from '../recording/TranscribeDialog.tsx'
import { notesText, t } from '../i18n.ts'
import { Bell, Bot, Calendar, ChevronLeft, ChevronRight, CircleUser, FileText, GalleryVerticalEnd, Keyboard, LayoutGrid, Palette, PenLine, Plug, Puzzle, RefreshCw, X, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { api } from '../api.ts'
import type { OfflineFiles } from '../offlineFiles.ts'
import { fold } from '../fuzzy.ts'
import type { Vault } from '../vault.ts'
import { AiProvider } from './AiProvider.tsx'
import { Holidays } from '../reminders/Holidays.tsx'
import { ReminderDevice } from '../reminders/ReminderDevice.tsx'
import { Shares } from '../share/Shares.tsx'
import { AccessTokens } from './AccessTokens.tsx'
import { Backup } from './Backup.tsx'
import { CalendarAccounts } from './CalendarAccounts.tsx'
import { CalendarLinks } from './CalendarLinks.tsx'
import { CalendarChoices } from './CalendarChoices.tsx'
import { assign, comboOf, comboProblem, keyOf, type Command } from './keys.ts'
import { OfflinePart } from './OfflineFiles.tsx'
import { isLocal } from '../links.ts'
import { placeText } from './Offsite.tsx'
import { Devices } from './Devices.tsx'
import { People } from './People.tsx'
import { Passkeys } from './Passkeys.tsx'
import { GrammarPart } from './GrammarPart.tsx'
import { IssueAccounts } from './IssueAccounts.tsx'
import { MailAccounts } from './MailAccounts.tsx'
import { NextcloudTasks } from './NextcloudTasks.tsx'
import { themesOf, usePlugins } from '../plugins/plugins.ts'
import { PluginsPart } from './PluginsPart.tsx'
import { MeaningPart } from './MeaningPart.tsx'
import { ReadingPart } from './ReadingPart.tsx'
import type { FileTexts } from '../fileTexts.ts'
import type { Meaning } from '../meaning.ts'
import { findSettings } from './find.ts'
import { isOn } from './areas.ts'
import { AreasPart } from './AreasPart.tsx'
import { ACCENTS, DEFAULTS, fewSections, sectionsFor, type Group, type Item, type Settings, type SectionId } from './schema.ts'
import { settings, useSettings } from './store.ts'
import { problemOf } from '../problem.ts'
import { Copies } from '../phone/Copies.tsx'
import { copyPlace } from '../phone/copies.ts'
import { Scale } from './Scale.tsx'

const ICONS: Record<SectionId, LucideIcon> = { areas: LayoutGrid, reminders: Bell, appearance: Palette, editor: PenLine, notes: FileText, calendar: Calendar, cards: GalleryVerticalEnd, ai: Bot, connect: Plug, plugins: Puzzle, sync: RefreshCw, keys: Keyboard, account: CircleUser }
export interface SyncInfo { status: string; failed: boolean; address: string; notes: number; files: number }
interface Props {
  vault: Vault
  offline: OfflineFiles
  meaning: Meaning | null
  texts: FileTexts
  dbName: string
  section: string | null
  onSection: (id: string | null) => void
  commands: Command[]
  username: string
  sync: SyncInfo
  onSyncNow: () => void
  onDownloadAgain: () => void
  onDeleted: () => void
  onExport: () => void
  onRestore: () => void
  onCleanup: () => void
  onChangeVault?: () => void
  onLogout: () => void
  onClose: () => void
}

export function SettingsWindow(p: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const s = useSettings()
  const [query, setQuery] = useState('')
  useEffect(() => { ref.current?.showModal() }, [])
  const q = fold(query.trim())
  // On a wide window there is always a section open. A phone starts with the list.
  const wide = matchMedia('(min-width: 721px)').matches
  const hasPlugins = usePlugins().installed.length > 0
  const [everything, setEverything] = useState(false)
  const all = useMemo(() => sectionsFor(s, hasPlugins), [s, hasPlugins])
  const fewer = useMemo(() => fewSections(all), [all])
  // Something else in Topaz can lead to a section that the simple mode does not show.
  const few = s.simple && !everything && (!p.section || fewer.some(x => x.id === p.section))
  const sections = few ? fewer : all
  const current = sections.find(x => x.id === (p.section ?? (wide ? 'appearance' : '')))
  const found = useMemo(() => (q ? findSettings(q, s, hasPlugins) : []), [q, s, hasPlugins])
  const go = (id: string | null) => { setQuery(''); p.onSection(id) }

  return (
    <dialog ref={ref} className={`settings ${few && !q ? 'few' : ''} ${current || q ? 'in-section' : ''}`} aria-label={t`Settings`} onClose={p.onClose} onCancel={e => { if (document.querySelector('[data-capturing]')) e.preventDefault() }}>
      <div className="settings-list">
        <header><h2>{t`Settings`}</h2><button className="icon phone-only" aria-label={t`Close settings`} onClick={p.onClose}><X /></button></header>
        <input type="search" value={query} aria-label={t`Search settings`} placeholder={t`Search settings`} onChange={e => setQuery(e.target.value)} />
        <ul>
          {sections.map(x => {
            const Icon = ICONS[x.id]
            return <li key={x.id}><button aria-current={!q && current?.id === x.id ? 'true' : undefined} onClick={() => go(x.id)}><Icon /><span>{x.title}</span><ChevronRight className="phone-only" /></button></li>
          })}
        </ul>
        {s.simple && <button className="link more-settings" onClick={() => { if (!few) go(wide ? 'appearance' : null); setEverything(few) }}>{few ? t`Show more settings` : t`Show fewer settings`}</button>}
      </div>
      <div className="settings-body">
        <header>
          <button className="icon phone-only" aria-label={t`Back to all settings`} onClick={() => go(null)}><ChevronLeft /></button>
          <h2>{q ? t`Search results` : current?.title}</h2>
          <button className="icon" aria-label={t`Close settings`} onClick={p.onClose}><X /></button>
        </header>
        <div className="settings-page" key={q ? 'search' : current?.id}>
          {q ? (
            <>
              {found.map(x => (
                <section key={x.id}>
                  <h3><button className="link" onClick={() => go(x.id)}>{x.title}</button></h3>
                  {x.extra && !x.groups.length && <p className="muted">{t`Open this section to change it.`}</p>}
                  {x.groups.flatMap(g => g.items).map(i => <Row key={i.key} item={i} s={s} />)}
                </section>
              ))}
              {!found.length && <p className="muted">{t`No setting matches “${query.trim()}”.`}</p>}
            </>
          ) : current && phoneApp && NOT_YET.has(current.id) ? (
            <p className="muted">{current.id === 'account' ? t`On this device, Topaz needs no login. Whoever can unlock it can also read your notes.` : t`This is a first test version of the app. It works without any connection to the internet, so this part is not there yet.`}</p>
          ) : current && (
            <>
              {current.id === 'appearance' && desktop && <Scale app={desktop} />}
              {current.id === 'ai' && <section><h3>{t`Provider`}</h3><AiProvider /></section>}
              {current.id === 'reminders' && <ReminderDevice dbName={p.dbName} />}
              {current.id === 'sync' && copyPlace() && <Copies vault={p.vault} />}
              {current.id === 'sync' && <SyncPart {...p} />}
              {current.id === 'sync' && !phoneApp && <OfflinePart vault={p.vault} files={p.offline} />}
              {current.groups.map(g => (
                <section key={g.title}>
                  <h3>{g.title}</h3>
                  {g.note && <p className="muted">{g.note}</p>}
                  {g.items.map(i => <Row key={i.key} item={i} s={s} />)}
                </section>
              ))}
              {current.more.length > 0 && <Advanced groups={current.more} s={s} />}
              {current.id === 'areas' && <AreasPart />}
              {current.id === 'ai' && <MeaningPart meaning={p.meaning} />}
              {current.id === 'ai' && <ReadingPart texts={p.texts} />}
              {current.id === 'ai' && <TranscribePart />}
              {current.id === 'connect' && <><GrammarPart s={s} /><NextcloudTasks />{isOn(s, 'issues') && <IssueAccounts />}{isOn(s, 'mail') && <MailAccounts />}</>}
              {current.id === 'plugins' && <PluginsPart />}
              {current.id === 'notes' && !alone && <ClipButton />}
              {current.id === 'calendar' && !phoneApp && <><CalendarChoices /><CalendarAccounts /><CalendarLinks /></>}
              {current.id === 'reminders' && <Holidays />}
              {current.id === 'sync' && s.backup !== 'off' && !phoneApp && <Backup username={p.username} local={isLocal(p.sync.address)} />}
              {current.id === 'keys' && <Shortcuts commands={p.commands} />}
              {current.id === 'account' && (desktop ? <DesktopAccount username={p.username} /> : <Account {...p} />)}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}

/** What few people ever change. It tells if something in it is not as usual. */
function Advanced({ groups, s }: { groups: Group[]; s: Settings }) {
  const changed = groups.flatMap(g => g.items).filter(i => s[i.key] !== DEFAULTS[i.key]).length
  return (
    <details className="advanced">
      <summary>{t`Advanced`}{changed > 0 && <span className="muted">{changed === 1 ? t`1 changed` : t`${changed} changed`}</span>}</summary>
      {groups.map(g => (
        <section key={g.title}>
          <h3>{g.title}</h3>
          {g.note && <p className="muted">{g.note}</p>}
          {g.items.map(i => <Row key={i.key} item={i} s={s} />)}
        </section>
      ))}
    </details>
  )
}

function Row({ item, s }: { item: Item; s: Settings }) {
  const added = themesOf(usePlugins().installed).map(x => [x.value, x.name] as const)
  const id = `setting-${item.key}`
  const value = s[item.key]
  const set = (v: unknown) => { settings.set(item.key, v as never); if (item.key === 'language') void settings.applyLanguage() }
  const hint = [item.hint, item.device && t`Only on this device.`].filter(Boolean).join(' ')
  const about = hint ? { 'aria-describedby': id + '-hint' } : {}
  return (
    <div className={`setting ${item.type}`}>
      <div>
        {item.type === 'accent' ? <span id={id}>{item.label}</span> : <label htmlFor={id}>{item.label}</label>}
        {hint && <small id={id + '-hint'}>{hint}</small>}
      </div>
      {item.type === 'toggle' && <input id={id} type="checkbox" role="switch" checked={value === true} onChange={e => set(e.target.checked)} {...about} />}
      {item.type === 'select' && <select id={id} value={String(value)} onChange={e => set(e.target.value)} {...about}>{[...item.options, ...(item.key === 'theme' ? added : [])].map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select>}
      {item.type === 'range' && <span className="slider"><input id={id} type="range" min={item.min} max={item.max} value={Number(value)} onChange={e => set(Number(e.target.value))} {...about} /><output htmlFor={id}>{String(value)} {item.unit}</output></span>}
      {item.type === 'text' && <Text id={id} value={String(value)} placeholder={item.placeholder} onSet={set} about={about} />}
      {item.type === 'long' && <Text long id={id} value={String(value)} placeholder={item.placeholder} onSet={set} about={about} />}
      {item.type === 'accent' && (
        <span className="accents" role="radiogroup" aria-labelledby={id}>
          {Object.entries(ACCENTS).map(([key, [name, light, dark]]) => (
            <label key={key} title={name} style={{ '--swatch': `light-dark(${light}, ${dark})` } as CSSProperties}><input type="radio" name="accent" checked={value === key} onChange={() => set(key)} aria-label={name} /></label>
          ))}
        </span>
      )}
    </div>
  )
}
/** Saved when leaving the field, so half a folder name is never used. */
function Text({ id, value, placeholder, long, onSet, about }: { id: string; value: string; placeholder?: string; long?: boolean; onSet: (v: string) => void; about: object }) {
  const props = { id, defaultValue: value, placeholder, autoComplete: 'off', ...about }
  const save = (v: string) => { if (v.trim() !== value) onSet(v.trim()) }
  return long ? <textarea key={value} rows={3} maxLength={4000} {...props} onBlur={e => save(e.target.value)} />
    : <input key={value} type="text" autoCapitalize="none" {...props} onBlur={e => save(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}

function SyncPart({ sync, onSyncNow, onDownloadAgain, onDeleted, onExport, onRestore, onCleanup, onChangeVault }: Props) {
  const [folder, setFolder] = useState('')
  useEffect(() => { void desktop?.folder().then(setFolder) }, [])
  return (
    <section>
      <h3>{t`Vault`}</h3>
      <dl className="facts">
        <dt>{t`Status`}</dt><dd className={sync.failed ? 'error' : ''}>{sync.status}</dd>
        {isLocal(sync.address) ? <><dt>{t`Place`}</dt><dd>{desktop ? folder : phoneApp ? t`In this app` : t`On this server`}</dd></> : <><dt>{t`Address`}</dt><dd>{sync.address}</dd></>}
        <dt>{t`On this device`}</dt><dd>{notesText(sync.notes)}. {sync.files === 1 ? t`There is also 1 other file.` : t`There are also ${sync.files} other files.`}</dd>
      </dl>
      <div className="setting-actions">
        <button onClick={onSyncNow}>{t`Sync now`}</button>
        {desktop && isLocal(sync.address) && <button onClick={() => void desktop!.openFolder()}>{t`Open the folder`}</button>}
        <button onClick={onDownloadAgain}>{t`Download everything again`}</button>
        <button onClick={onExport}>{t`Download as ZIP`}</button>
        <button onClick={onRestore}>{t`Bring back from ZIP…`}</button>
        <button onClick={onDeleted}>{t`Deleted notes and files`}</button>
        <button onClick={onCleanup}>{t`Clean up`}</button>
        {onChangeVault && !phoneApp && <button onClick={onChangeVault}>{t`Connect another vault`}</button>}
      </div>
    </section>
  )
}

function Shortcuts({ commands }: { commands: Command[] }) {
  const { keys } = useSettings()
  const [capturing, setCapturing] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!capturing) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') { setProblem(''); return setCapturing(null) }
      const combo = e.key === 'Backspace' || e.key === 'Delete' ? '' : comboOf(e)
      if (combo === null) return
      const wrong = combo && comboProblem(combo)
      if (wrong) return setProblem(wrong)
      settings.set('keys', assign(commands, keys, capturing, combo))
      setProblem('')
      setCapturing(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [capturing, commands, keys])
  return (
    <section>
      <p className="muted">{t`Choose a shortcut to change it. Backspace removes it, Escape cancels. On a Mac, Ctrl stands for the command key.`}</p>
      {problem && <p className="error" role="alert">{problem}</p>}
      <ul className="shortcuts">
        {commands.map(c => (
          <li key={c.id}>
            <span>{c.name}</span>
            <button data-capturing={capturing === c.id ? '' : undefined} aria-label={t`Shortcut for ${c.name}: ${keyOf(c, keys) || t`none`}`} onClick={() => { setProblem(''); setCapturing(c.id) }} onBlur={() => setCapturing(null)}>
              {capturing === c.id ? t`Press keys…` : keyOf(c, keys) || t`None`}
            </button>
          </li>
        ))}
      </ul>
      {Object.keys(keys).length > 0 && <div className="setting-actions"><button onClick={() => settings.set('keys', {})}>{t`Use all default shortcuts`}</button></div>}
      <h3>{t`Fixed shortcuts`}</h3>
      <ul className="shortcuts fixed">
        {[[t`Bold, italic`, 'Ctrl+B, Ctrl+I'], [t`Undo, redo`, 'Ctrl+Z, Ctrl+Y'], [t`Follow a link while writing`, t`Ctrl+click`], [t`Flashcards: show answer`, t`Space`], [t`Flashcards: rate the answer`, t`1 to 4`], [t`Flashcards: ask AI, undo`, 'A, U'], [t`Flashcards: pause the card`, 'P']].map(([a, b]) => <li key={a}><span>{a}</span><kbd>{b}</kbd></li>)}
      </ul>
    </section>
  )
}

/** What needs a network or a login, neither of which the app for Android has yet. */
const NOT_YET = new Set(['reminders', 'ai', 'connect', 'tools', 'plugins', 'account'])

/** The desktop app logs in by itself. */
const DesktopAccount = ({ username }: { username: string }) => (
  <>
    <p className="muted">{t`On this computer, Topaz needs no login. Whoever can use your account on the computer can also read your notes.`}</p>
    <AccessTokens username={username} />
  </>
)

function Account({ username, onLogout }: Props) {
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [changed, setChanged] = useState(0)
  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true)
    setMessage(null)
    try { const other = await fn(); setMessage({ text: typeof other === 'string' ? other : done }) } catch (e) { setMessage({ text: problemOf(e), error: true }) } finally { setBusy(false) }
  }
  return (
    <>
      <section>
        <h3>{t`Logged in as ${username}`}</h3>
        <div className="setting-actions">
          <button onClick={onLogout}>{t`Log out`}</button>
        </div>
      </section>
      <Devices key={`d${changed}`} />
      <Passkeys key={`p${changed}`} username={username} />
      <People username={username} />
      <Shares key={`s${changed}`} />
      <AccessTokens key={`t${changed}`} username={username} />
      <section>
        <h3>{t`Change password`}</h3>
        <form className="password" onSubmit={e => {
          e.preventDefault()
          const form = e.currentTarget
          const f = Object.fromEntries(new FormData(form)) as Record<string, string>
          void run(async () => {
            const { copies } = await api.changePassword(f.current!, f.next!, f.keys === 'on')
            form.reset()
            setChanged(n => n + 1)
            if (copies && f.keys === 'on') return t`Your password is changed. Encrypted copies of the backup still go to ${placeText(copies)}. If you do not know this place, stop them under Sync.`
          }, t`Your password is changed. All other devices are logged out.`)
        }}>
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <label>{t`Current password`}<input type="password" name="current" required autoComplete="current-password" /></label>
          <label>{t`New password`}<input type="password" name="next" required minLength={10} autoComplete="new-password" /><small>{t`At least 10 characters`}</small></label>
          <label className="check"><input type="checkbox" name="keys" />{t`Also remove all passkeys, access tokens, links to shared notes and open invitations`}</label>
          <small className="muted">{t`Do that if someone else may have known the old password.`}</small>
          <button className="primary" disabled={busy}>{t`Change password`}</button>
        </form>
      </section>
      <section>
        <h3>{t`Settings`}</h3>
        <div className="setting-actions"><button className="danger" onClick={() => { if (confirm(t`Set everything in this window back to the way it was at the start? Your notes, pinned notes, exams and areas stay.`)) { settings.reset(); void settings.applyLanguage(); setMessage({ text: t`All settings are back to their defaults.` }) } }}>{t`Reset all settings`}</button></div>
      </section>
      {message && <p role="status" className={message.error ? 'error' : ''}>{message.text}</p>}
    </>
  )
}
