import { useState } from 'react'
import { cardsText, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import type { CardSettings } from './settings.ts'
import { untaggedNotes, withCardTag } from './untagged.ts'

const HIDDEN = 'topaz-untagged:'
const readHidden = (dbName: string): string[] => {
  try { const list: unknown = JSON.parse(localStorage.getItem(HIDDEN + dbName) ?? '[]'); return Array.isArray(list) ? list.filter(x => typeof x === 'string') : [] } catch { return [] }
}

/** Offers to add the tag to notes whose flashcards would never be asked. */
export function UntaggedCards({ vault, settings, dbName, onOpen }: { vault: Vault; settings: CardSettings; dbName: string; onOpen: (path: string, at: { from: number; to: number }) => void }) {
  const [hidden, setHidden] = useState(() => readHidden(dbName))
  const [all, setAll] = useState(false)
  const [done, setDone] = useState<{ text: string; undo?: () => void } | null>(null)
  const list = untaggedNotes(vault, settings).filter(u => !hidden.includes(u.path))
  if (!list.length && !done) return null
  const hide = (path: string) => {
    const next = [...hidden, path]
    setHidden(next)
    try { localStorage.setItem(HIDDEN + dbName, JSON.stringify(next)) } catch { /* no space; it is offered again next time */ }
  }
  const add = (path: string, count: number) => {
    const before = vault.notes.get(path)!.text
    const after = withCardTag(before, settings)
    vault.update(path, () => after)
    setDone({
      text: t`“${nameOf(path)}” has the tag now. ${cardsText(count)} added.`,
      undo: () => {
        const same = vault.notes.get(path)?.text === after
        if (same) vault.update(path, () => before)
        setDone(same ? null : { text: t`The note was changed since then, so this cannot be undone here.` })
      },
    })
  }
  return (
    <section className="untagged" aria-label={t`Flashcards without a tag`}>
      <h2>{t`Flashcards without a tag`} <span className="muted">{list.length}</span></h2>
      <p className="muted">{t`These notes hold questions and answers, but without this tag they are never asked:`} <code>{settings.flashcardTags[0]}</code></p>
      {done && <p className="improved" role="status">{done.text} {done.undo && <button onClick={done.undo}>{t`Undo`}</button>}</p>}
      <ul>
        {list.slice(0, all ? undefined : 5).map(u => (
          <li key={u.path}>
            <button className="name" title={u.path} onClick={() => onOpen(u.path, { from: 0, to: 0 })}>{nameOf(u.path)}</button> <small className="muted">{cardsText(u.count)}</small>
            <span className="untagged-actions">
              <button aria-label={t`No flashcards: ${nameOf(u.path)}`} onClick={() => hide(u.path)}>{t`No flashcards`}</button>
              <button aria-label={t`Add the tag to “${nameOf(u.path)}”`} onClick={() => add(u.path, u.count)}>{t`Add the tag`}</button>
            </span>
          </li>
        ))}
      </ul>
      {list.length > 5 && !all && <button onClick={() => setAll(true)}>{t`Show all`}</button>}
    </section>
  )
}
