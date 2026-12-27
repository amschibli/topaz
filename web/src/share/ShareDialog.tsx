import { useEffect, useRef, useState } from 'react'
import { api, type Share } from '../api.ts'
import { toClipboard } from '../clipboard.ts'
import { isInside } from '../files.ts'
import { notesText, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { secretsOf } from '../secrets.ts'
import { useAction, useLoad } from '../settings/useAction.ts'
import { isWaiting, type Vault } from '../vault.ts'
import { isFolder, linkOf, ShareList } from './Shares.tsx'

/** Makes a link to one note or folder, and ends those that are there. */
export function ShareDialog({ vault, path, onClose }: { vault: Vault; path: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<Share[]>([])
  const [days, setDays] = useState('7')
  const [made, setMade] = useState('')
  const action = useAction()
  const load = async () => setList((await api.shares()).filter(s => s.path === path))
  useLoad(load, action)
  useEffect(() => { ref.current!.showModal() }, [])
  const folder = isFolder(path)
  const notesHere = () => (folder ? [...vault.notes.values()].filter(n => isInside(n.path, path)) : [vault.notes.get(path)].filter(n => n !== undefined))
  const notes = notesHere()
  const secrets = notes.reduce((sum, n) => sum + secretsOf(n).length, 0)
  const create = () => action.run(async () => {
    // The visitor gets the note from Nextcloud, so it has to be there.
    await vault.sync(false)
    if (notesHere().some(isWaiting)) throw new Error(folder ? t`Some notes in this folder are not on the server yet. Try again when they are synced.` : t`This note is not on the server yet. Try again when it is synced.`)
    const { secret } = await api.addShare(path, Number(days))
    setMade(linkOf(secret))
    await load()
    return await toClipboard(linkOf(secret)).then(() => t`The link is copied.`, () => '')
  })
  return (
    <dialog ref={ref} className="share-dialog" onClose={onClose} aria-labelledby="share-title">
      <h2 id="share-title">{t`Share “${nameOf(path)}” by link`}</h2>
      <p>{folder
        ? <>{t`Whoever has the link can read all notes in this folder and its subfolders without logging in, also those you add later, with their pictures. They cannot change anything and see no other note.`} <strong>{t`At the moment: ${notesText(notes.length)}.`}</strong></>
        : t`Whoever has the link can read this note without logging in, always as it is at that moment, with its pictures. They cannot change anything and see no other note.`}</p>
      <p className="muted">{t`The link works only where Topaz can be reached, for example in your network or over VPN. Properties and comments are left out.`}</p>
      {secrets > 0 && <p className="share-secrets">{secrets === 1 ? t`Something in it looks like a password or key. Visitors do not see it.` : t`${secrets} places in it look like passwords or keys. Visitors do not see them.`}</p>}
      {made ? (
        <div className="copy-line"><pre>{made}</pre>{'share' in navigator && <button type="button" onClick={() => void navigator.share({ title: nameOf(path), url: made }).catch(() => {})}>{t`Send…`}</button>}
          <button type="button" onClick={() => void toClipboard(made).then(() => action.setMessage({ text: t`The link is copied.` }))}>{t`Copy`}</button></div>
      ) : (
        <form onSubmit={e => { e.preventDefault(); void create() }}>
          <label>{t`Valid for`}<select value={days} onChange={e => setDays(e.target.value)}>{[['1', t`1 day`], ['7', t`7 days`], ['30', t`30 days`], ['90', t`90 days`], ['365', t`1 year`]].map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
          <button className="primary" disabled={action.busy}>{t`Create link`}</button>
        </form>
      )}
      <p role="status" className={action.message?.error ? 'error' : 'muted'}>{action.message?.text}</p>
      {list.length > 0 && <><h3>{folder ? t`Links to this folder` : t`Links to this note`}</h3><ShareList list={list} onChange={load} action={action} /></>}
      <div className="actions"><button type="button" onClick={() => ref.current!.close()}>{t`Close`}</button></div>
    </dialog>
  )
}
