import { useState } from 'react'
import { api, type Share } from '../api.ts'
import { toClipboard } from '../clipboard.ts'
import { locale, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { useAction, useLoad } from '../settings/useAction.ts'

const DATE = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
export const linkOf = (secret: string) => `${location.origin}/#shared/${secret}`

export const isFolder = (path: string) => !/\.md$/i.test(path)
const titleOf = (path: string) => (isFolder(path) ? t`${nameOf(path)} (folder)` : nameOf(path))

/** The links that still work: all, or those of one note or folder. */
export function ShareList({ list, onChange, action }: { list: Share[]; onChange: () => Promise<void>; action: ReturnType<typeof useAction> }) {
  const [copied, setCopied] = useState(0)
  return (
    <ul className="key-list">
      {list.map(s => (
        <li key={s.id}>
          <span><strong>{titleOf(s.path)}</strong><small className="muted">
            {t`visible until ${DATE.format(s.expires)}`} · {!s.last ? t`never opened` : s.opened === 1 ? t`opened once, on ${DATE.format(s.last)}` : t`opened ${s.opened} times, last on ${DATE.format(s.last)}`}
          </small></span>
          <button type="button" aria-label={t`Copy the link to ${nameOf(s.path)}`} onClick={() => void toClipboard(linkOf(s.secret)).then(() => { setCopied(s.id); setTimeout(() => setCopied(0), 2000) })}>{copied === s.id ? t`Copied` : t`Copy`}</button>
          <button type="button" disabled={action.busy} aria-label={t`Stop sharing ${nameOf(s.path)}`} onClick={() => { if (confirm(t`Stop sharing “${nameOf(s.path)}”? The link stops working at once.`)) void action.run(async () => { await api.removeShare(s.id); await onChange() }) }}>{t`End`}</button>
        </li>
      ))}
    </ul>
  )
}

/** All of them, for the settings. */
export function Shares() {
  const [list, setList] = useState<Share[] | null>(null)
  const action = useAction()
  const load = async () => setList(await api.shares())
  useLoad(load, action)
  return (
    <section>
      <h3>{t`Shared notes`}</h3>
      {list?.length ? <ShareList list={list} onChange={load} action={action} /> : <p className="muted">{t`Nothing is shared. Choose “Share by link” in the menu of a note, or of a folder in the sidebar.`}</p>}
      {action.message && <p className={action.message.error ? 'error' : 'muted'} role="status">{action.message.text}</p>}
    </section>
  )
}
