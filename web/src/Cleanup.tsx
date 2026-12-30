import { t } from './i18n.ts'
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Check } from './checks.ts'
import { expiryName, expiryText, type Expiry } from './expiry.ts'
import { inspect } from './cleanup.ts'
import { folderOf, nameOf } from './links.ts'
import type { Vault } from './vault.ts'
import { dayName } from './when.ts'

interface Props {
  vault: Vault
  /** Everything with an expiry date. */
  expiries: Expiry[]
  today: string
  /** Documentation that nobody has looked at for long. */
  checks: Check[]
  onChecked: (path: string) => void
  templates?: string
  daily?: string
  onOpen: (path: string, at?: { from: number; to: number }) => void
  onCreate: (name: string) => void
  /** The note of the scratchpad. */
  scratch: string
  onDeleteNote: (path: string) => void
  onDeleteFile: (path: string) => void
}

/** Things in the vault that may need a look. Nothing here changes by itself. */
export function Cleanup({ scratch, expiries, today, checks, onChecked, vault, templates, daily, onOpen, onCreate, onDeleteNote, onDeleteFile }: Props) {
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  const f = useMemo(() => inspect(vault, templates, daily, scratch), [vault, version, templates, daily, scratch])
  const note = (path: string, end?: ReactNode) => (
    <li key={path}><button className="source" onClick={() => onOpen(path)}>{nameOf(path)} <small>{folderOf(path)}</small></button>{end}</li>
  )
  const clean = !expiries.length && !checks.length && !f.broken.length && !f.secrets.length && !f.alone.length && !f.empty.length && !f.conflicts.length && !f.unused.length
  return (
    <div className="cards">
      <div className="decks cleanup">
        {clean && <p>{t`Everything is tidy: no broken links, lonely notes or unused files.`}</p>}
        <Part title={t`Expiry dates`} about={t`What runs out next, from the property “expires” of your notes.`} list={expiries} row={e => (
          <li key={`${e.path} ${e.day} ${e.label}`} className={e.day < today ? 'over' : e.warn <= today ? 'soon' : ''}>
            <button className="source" onClick={() => onOpen(e.path)}>{expiryName(e)} <small>{folderOf(e.path)}</small></button>
            <span className="when">{dayName(e.day)} <small>{expiryText(e.day, today)}</small></span>
          </li>
        )} />
        <Part title={t`Not checked for long`} about={t`Is this still right? Which notes appear here, and after what time, is in the settings under Notes.`} list={checks} row={c => (
          <li key={c.path}>
            <button className="source" onClick={() => onOpen(c.path)}>{nameOf(c.path)} <small>{c.checked ? t`checked on ${dayName(c.checked)}` : c.changed ? t`changed on ${dayName(c.changed)}` : folderOf(c.path)}</small></button>
            <button aria-label={t`${nameOf(c.path)} is checked`} onClick={() => onChecked(c.path)}>{t`Checked today`}</button>
          </li>
        )} />
        <Part title={t`Copies from conflicts`} about={t`Take over what you need into the original note, then delete the copy.`} list={f.conflicts}
          row={p => note(p, <button className="danger" aria-label={t`Delete ${nameOf(p)}`} onClick={() => onDeleteNote(p)}>{t`Delete`}</button>)} />
        <Part title={t`Passwords and keys`} about={t`These notes seem to contain a password, key or token. A password manager is a better place for them.`} list={f.secrets} row={s => (
          <li key={s.path}><button className="source" onClick={() => onOpen(s.path, s)}>{nameOf(s.path)} <small>{folderOf(s.path)}</small></button>{s.count > 1 && <small>{t`${s.count} places`}</small>}</li>
        )} />
        <Part title={t`Links that lead nowhere`} list={f.broken} row={b => (
          <li key={b.target} className="broken">
            <span><strong>{b.target}</strong>{b.file && <small> {t`file`}</small>}</span>
            {!b.file && <button onClick={() => onCreate(b.target)}>{t`Create note`}</button>}
            <div>{b.places.slice(0, 5).map(p => <button key={`${p.path} ${p.from}`} onClick={() => onOpen(p.path, p)}>{nameOf(p.path)}</button>)}{b.places.length > 5 && <small>{t`and ${b.places.length - 5} more`}</small>}</div>
          </li>
        )} />
        <Part title={t`Empty notes`} list={f.empty} row={p => note(p, <button className="danger" aria-label={t`Delete ${nameOf(p)}`} onClick={() => onDeleteNote(p)}>{t`Delete`}</button>)} />
        <Part title={t`Unused files`} about={[t`Pictures, recordings, videos and documents whose name is in no note.`, f.canvas && t`You also have canvas files. Topaz does not look for names in them, so check those first.`].filter(Boolean).join(' ')} list={f.unused} row={p => {
          const url = vault.fileUrl(p)
          const download = url.startsWith('blob:') && /\.svg$/i.test(p) ? p.split('/').at(-1) : undefined
          return (
            <li key={p}>
              <a href={url} download={download} target={download ? undefined : '_blank'} rel={download ? undefined : 'noopener noreferrer'}>{p.split('/').at(-1)} <small>{folderOf(p)}</small></a>
              <button className="danger" aria-label={t`Delete ${p.split('/').at(-1)}`} onClick={() => onDeleteFile(p)}>{t`Delete`}</button>
            </li>
          )
        }} />
        <Part title={t`Notes without links`} about={t`No other note links to them, and they link to none. Daily notes and templates are left out.`} list={f.alone} row={p => note(p)} />
      </div>
    </div>
  )
}

function Part<T>({ title, about, list, row }: { title: string; about?: string; list: T[]; row: (x: T) => ReactNode }) {
  const [limit, setLimit] = useState(50)
  if (!list.length) return null
  return (
    <section aria-label={title}>
      <h2 className="task-head">{title} <span className="muted">{list.length}</span></h2>
      {about && <p className="muted">{about}</p>}
      <ul className="findings">{list.slice(0, limit).map(row)}</ul>
      {list.length > limit && <button onClick={() => setLimit(limit + 200)}>{t`Show more`}</button>}
    </section>
  )
}
