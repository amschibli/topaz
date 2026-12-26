import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { api } from '../api.ts'
import { settings as preferences, useSettings } from '../settings/store.ts'
import { isWaiting, type Note, type Vault } from '../vault.ts'
import { questionsOf } from './deck.ts'
import { changeFor, compareNote, outdatedKey, stillRight, type Outdated } from './outdated.ts'
import type { Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

/** What the notes said when their cards were written. It is asked for once, and again for notes with other cards. */
let known: { vault: Vault; first: Map<string, { cards: string; of: Map<string, string> }> } | null = null
const compared = new WeakMap<Note, { cards: string; list: Outdated[] }>()
const cardsOf = (qs: Question[]) => qs.map(q => q.key).join('\n\n')

/** Cards that may no longer be right. Empty as long as nothing is known, for example offline. */
export function useOutdated(vault: Vault, s: CardSettings | null): Outdated[] {
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion} ${vault.waiting}`)
  const { cardsStillRight } = useSettings()
  const [loaded, setLoaded] = useState(0)
  const byNote = useMemo(() => {
    const m = new Map<string, Question[]>()
    if (s) for (const q of questionsOf(vault, s)) { const l = m.get(q.path); if (l) l.push(q); else m.set(q.path, [q]) }
    return m
  }, [vault, version, s])
  useEffect(() => {
    if (!byNote.size) return
    // Only what is saved, because that is when the server keeps the version from before.
    const timer = setTimeout(() => {
      if (known?.vault !== vault) known = { vault, first: new Map() }
      const { first } = known
      const ask = [...byNote].filter(([path, qs]) => first.get(path)?.cards !== cardsOf(qs) && !isWaiting(vault.notes.get(path)!))
      if (!ask.length) return
      const now = new Map(ask.map(([path]) => [path, vault.notes.get(path)!.text]))
      api.firstVersions(ask.map(([path, qs]) => ({ path, cards: qs.map(q => q.key) }))).then(found => {
        const texts = new Map(found.map(f => [f.path, f]))
        for (const [path, qs] of ask) {
          const f = texts.get(path)
          // Without an older version, the note says the same as when the cards were written. From now on a change shows.
          first.set(path, { cards: cardsOf(qs), of: new Map(qs.map((q, i) => { const at = f?.of[i]; return [q.key, typeof at === 'number' ? f!.texts[at]! : now.get(path)!] })) })
        }
        setLoaded(n => n + 1)
      }, () => { /* offline: nothing is said about the cards then */ })
    }, 300)
    return () => clearTimeout(timer)
  }, [vault, byNote])
  const all = useMemo(() => {
    if (!s || known?.vault !== vault) return []
    return [...byNote].flatMap(([path, qs]) => {
      const first = known!.first.get(path)
      const note = vault.notes.get(path)
      if (!first?.of.size || !note) return []
      const done = compared.get(note)
      if (done?.cards === first.cards) return done.list
      const results = new Map<string, ReturnType<typeof compareNote>>()
      const list = qs.flatMap((q): Outdated[] => {
        const before = first.of.get(q.key)
        if (before === undefined) return []
        let r = results.get(before)
        if (!r) results.set(before, (r = compareNote(path, before, note.text, s)))
        const c = changeFor(q, r)
        return c ? [{ q, ...c, key: outdatedKey(q, c) }] : []
      })
      compared.set(note, { cards: first.cards, list })
      return list
    })
  }, [vault, byNote, s, loaded])
  return useMemo(() => { const right = new Set(cardsStillRight); return all.filter(o => !right.has(o.key)) }, [all, cardsStillRight])
}
export const keepAsRight = (o: Outdated) => preferences.set('cardsStillRight', stillRight(preferences.get().cardsStillRight, o.key))
