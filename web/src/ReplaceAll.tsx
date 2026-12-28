import { X } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { allFolders } from './files.ts'
import { notesText, t } from './i18n.ts'
import { folderOf, nameOf } from './links.ts'
import { around, findAll, insteadOf, MOST, replaced, type Found, type Look, type Place } from './replaceAll.ts'
import type { Vault } from './vault.ts'

export interface Change { path: string; old: string; now: string }

/** Finds a text in all notes, shows each place, and replaces those that are ticked. */
export function ReplaceAll({ vault, start, onReplace, onOpen, onClose }: { vault: Vault; start: string; onReplace: (changes: Change[], places: number) => void; onOpen: (path: string, at: { from: number; to: number }) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  const [look, setLook] = useState<Look>({ find: start, replace: '', matchCase: false, words: false, keepCase: false, folder: '' })
  /** Those that are not as at the start, for the text they were seen in. */
  const [turned, setTurned] = useState<ReadonlyMap<string, { text: string; at: ReadonlySet<number> }>>(new Map())
  const [limit, setLimit] = useState(200)
  useEffect(() => { ref.current!.showModal() }, [])
  const set = (change: Partial<Look>) => {
    setLook(l => ({ ...l, ...change }))
    if (!('replace' in change || 'keepCase' in change)) { setTurned(new Map()); setLimit(200) }
  }
  const { find, matchCase, words, folder } = look
  const what = useDeferredValue(useMemo(() => ({ find, matchCase, words, folder }), [find, matchCase, words, folder]))
  const { found, count, tooMany } = useMemo(() => findAll(vault.notes.values(), { ...what, replace: '', keepCase: false }), [vault, version, what])
  const folders = useMemo(() => [...allFolders(vault)].sort((a, b) => a.localeCompare(b)), [vault, version])

  const turnedIn = (f: Found) => { const x = turned.get(f.path); return x?.text === f.text ? x.at : null }
  const isOn = (f: Found, p: Place) => p.link === (turnedIn(f)?.has(p.from) ?? false)
  const chosen = useMemo(() => found.map(f => ({ ...f, places: f.places.filter(p => isOn(f, p)) })).filter(f => f.places.length), [found, turned])
  const places = chosen.reduce((n, f) => n + f.places.length, 0)
  const links = found.reduce((n, f) => n + f.places.filter(p => p.link).length, 0)
  const turn = (f: Found, list: Place[], on: boolean) => setTurned(old => {
    const at = new Set(turnedIn(f))
    for (const p of list) if (p.link === on) at.add(p.from); else at.delete(p.from)
    return new Map(old).set(f.path, { text: f.text, at })
  })
  // What is on the screen must be what is replaced.
  const ready = places > 0 && !tooMany && what.find === find && what.matchCase === matchCase && what.words === words && what.folder === folder
  const replace = () => {
    if (!ready) return
    onReplace(chosen.map(f => ({ path: f.path, old: f.text, now: replaced(f.text, f.places, look) })).filter(c => c.now !== c.old), places)
    ref.current!.close()
  }
  let left = limit
  const shown = found.flatMap(f => { const part = f.places.slice(0, Math.max(0, left)); left -= part.length; return part.length ? [{ f, part }] : [] })
  return (
    <dialog ref={ref} className="history replace-all" aria-label={t`Find and replace in all notes`} onClose={onClose}>
      <header><h2>{t`Find and replace in all notes`}</h2><button className="icon" aria-label={t`Close`} onClick={() => ref.current!.close()}><X /></button></header>
      <form onSubmit={e => { e.preventDefault(); replace() }}>
        <div className="replace-fields">
          <label>{t`Find`}<input autoFocus value={find} onChange={e => set({ find: e.target.value })} spellCheck={false} autoCapitalize="off" /></label>
          <label>{t`Replace with`}<input value={look.replace} onChange={e => set({ replace: e.target.value })} spellCheck={false} autoCapitalize="off" /></label>
          <label>{t`Folder`}<select value={folder} onChange={e => set({ folder: e.target.value })}><option value="">{t`All notes`}</option>{folders.map(f => <option key={f} value={f}>{f}</option>)}</select></label>
        </div>
        <div className="replace-options">
          <label className="check"><input type="checkbox" checked={words} onChange={e => set({ words: e.target.checked })} />{t`Whole words only`}</label>
          <label className="check"><input type="checkbox" checked={matchCase} onChange={e => set({ matchCase: e.target.checked })} />{t`Match upper and lower case`}</label>
          {!matchCase && <label className="check"><input type="checkbox" checked={look.keepCase} onChange={e => set({ keepCase: e.target.checked })} />{t`Keep capital letters`}</label>}
        </div>
        <p role="status">{!find ? t`The names of the notes stay as they are.` : tooMany ? t`More than ${MOST} places. Type a longer text, or choose a folder.` : !count ? t`No note contains that.` : count === 1 ? t`1 place in ${notesText(1)}` : t`${count} places in ${notesText(found.length)}`}</p>
        {links > 0 && !tooMany && <p className="muted">{links === 1 ? t`1 place is in a link. It is not ticked, because the link would then lead somewhere else. If you rename the note instead, its links follow.` : t`${links} places are in links. They are not ticked, because the links would then lead somewhere else. If you rename the note instead, its links follow.`}</p>}
        {!tooMany && count > 0 && (
          <ul className="replace-list" tabIndex={0} aria-label={t`What is replaced`}>
            {shown.map(({ f, part }) => {
              const on = f.places.filter(p => isOn(f, p)).length
              return (
                <li key={f.path}>
                  <div className="replace-note">
                    <label className="check"><input type="checkbox" checked={on === f.places.length} ref={el => { if (el) el.indeterminate = on > 0 && on < f.places.length }} onChange={e => turn(f, f.places, e.target.checked)} />
                      <strong>{nameOf(f.path)}</strong> <small>{folderOf(f.path)}</small></label>
                    <span className="muted">{on}/{f.places.length}</span>
                  </div>
                  <ul>
                    {part.map(p => {
                      const { before, after } = around(f.text, p)
                      const old = f.text.slice(p.from, p.to)
                      return (
                        <li key={p.from}>
                          <label className="check"><input type="checkbox" checked={isOn(f, p)} onChange={e => turn(f, [p], e.target.checked)} />
                            <span>{before}<del>{old}</del>{isOn(f, p) && look.replace && <ins>{insteadOf(old, look)}</ins>}{after}{p.link && <small className="muted"> ({t`link`})</small>}</span></label>
                          <button type="button" className="link" aria-label={t`Open ${nameOf(f.path)} at this place`} onClick={() => { ref.current!.close(); onOpen(f.path, p) }}>{t`Open`}</button>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              )
            })}
            {count > limit && <li><button type="button" onClick={() => setLimit(limit + 500)}>{t`Show more`}</button> <span className="muted">{t`${count - limit} more places are not shown. Those that are ticked are replaced as well.`}</span></li>}
          </ul>
        )}
        <div className="actions">
          <button type="button" onClick={() => ref.current!.close()}>{t`Cancel`}</button>
          <button className="primary" disabled={!ready}>{!places || tooMany ? t`Replace` : look.replace ? (places === 1 ? t`Replace 1 place` : t`Replace ${places} places`) : (places === 1 ? t`Remove 1 place` : t`Remove ${places} places`)}</button>
        </div>
      </form>
    </dialog>
  )
}
