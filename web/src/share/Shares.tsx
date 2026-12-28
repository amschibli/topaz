import { useState } from 'react'
import { api, type DeckLink, type Share } from '../api.ts'
import { toClipboard } from '../clipboard.ts'
import { cardsText, locale, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { useAction, useLoad } from '../settings/useAction.ts'

const DATE = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
export const linkOf = (secret: string) => `${location.origin}/#shared/${secret}`

export const isFolder = (path: string) => !/\.md$/i.test(path)
const titleOf = (path: string) => (isFolder(path) ? t`${nameOf(path)} (folder)` : nameOf(path))

/** A link to notes or to a deck, for the list. */
export interface Link { id: number; title: string; name: string; about?: string; expires: number; opened: number; last: number | null; secret: string; remove: () => Promise<unknown> }
export const noteLink = (s: Share): Link => ({ ...s, title: titleOf(s.path), name: nameOf(s.path), remove: () => api.removeShare(s.id) })
export const deckLink = (d: DeckLink): Link => ({ ...d, title: t`${d.name} (deck)`, about: t`${cardsText(d.cards)} as of ${DATE.format(d.updated)}`, remove: () => api.removeSharedDeck(d.id) })

export const ValidFor = ({ days, onChange }: { days: string; onChange: (days: string) => void }) => (
  <label>{t`Valid for`}<select value={days} onChange={e => onChange(e.target.value)}>{[['1', t`1 day`], ['7', t`7 days`], ['30', t`30 days`], ['90', t`90 days`], ['365', t`1 year`]].map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
)
/** A new link, to copy it or to send it with another app. */
export const MadeLink = ({ url, title, action }: { url: string; title: string; action: ReturnType<typeof useAction> }) => (
  <div className="copy-line"><pre>{url}</pre>{'share' in navigator && <button type="button" onClick={() => void navigator.share({ title, url }).catch(() => {})}>{t`Send…`}</button>}
    <button type="button" onClick={() => void toClipboard(url).then(() => action.setMessage({ text: t`The link is copied.` }), action.fail)}>{t`Copy`}</button></div>
)

/** The links that still work: all, or those of one note, folder or deck. */
export function ShareList({ list, onChange, onUpdate, action }: { list: Link[]; onChange: () => Promise<void>; onUpdate?: (id: number) => void; action: ReturnType<typeof useAction> }) {
  const [copied, setCopied] = useState('')
  return (
    <ul className="key-list">
      {list.map(s => (
        <li key={s.secret}>
          <span><strong>{s.title}</strong><small className="muted">
            {s.about && s.about + ' · '}{t`visible until ${DATE.format(s.expires)}`} · {!s.last ? t`never opened` : s.opened === 1 ? t`opened once, on ${DATE.format(s.last)}` : t`opened ${s.opened} times, last on ${DATE.format(s.last)}`}
          </small></span>
          {onUpdate && <button type="button" disabled={action.busy} onClick={() => onUpdate(s.id)}>{t`Update`}</button>}
          <button type="button" aria-label={t`Copy the link to ${s.name}`} onClick={() => void toClipboard(linkOf(s.secret)).then(() => { setCopied(s.secret); setTimeout(() => setCopied(''), 2000) })}>{copied === s.secret ? t`Copied` : t`Copy`}</button>
          <button type="button" disabled={action.busy} aria-label={t`Stop sharing ${s.name}`} onClick={() => { if (confirm(t`Stop sharing “${s.name}”? The link stops working at once.`)) void action.run(async () => { await s.remove(); await onChange() }) }}>{t`Stop`}</button>
        </li>
      ))}
    </ul>
  )
}

/** All of them, for the settings. */
export function Shares() {
  const [list, setList] = useState<Link[] | null>(null)
  const action = useAction()
  const load = async () => {
    const [notes, decks] = await Promise.all([api.shares(), api.sharedDecks()])
    setList([...notes.map(noteLink), ...decks.map(deckLink)])
  }
  useLoad(load, action)
  return (
    <section>
      <h3>{t`Shared notes and decks`}</h3>
      {list?.length ? <ShareList list={list} onChange={load} action={action} /> : <p className="muted">{t`Nothing is shared. Choose “Share by link” in the menu of a note, or of a folder in the sidebar. Decks have a button for it on the page with the flashcards.`}</p>}
      {action.message && <p className={action.message.error ? 'error' : 'muted'} role="status">{action.message.text}</p>}
    </section>
  )
}
