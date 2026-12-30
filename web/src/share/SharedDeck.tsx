import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { render } from '../cards/markdown.ts'
import { Html } from '../Html.tsx'
import { cardsText, t } from '../i18n.ts'
import type { SharedCard } from './deck.ts'
import { problemOf } from '../problem.ts'

const shuffled = (n: number) => {
  const list = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j]!, list[i]!] }
  return list
}

/** A round through the cards of someone else. Nothing of it is stored: for that there is the file for Anki and Topaz. */
export function SharedDeck({ cards, get }: { cards: SharedCard[]; get: (url: string) => Promise<Response> }) {
  /** Cards to come. Those that were not known come again at the end. Null before the start. */
  const [queue, setQueue] = useState<number[] | null>(null)
  const [missed, setMissed] = useState<Set<number>>(new Set())
  const [shown, setShown] = useState(false)
  const [files, setFiles] = useState<Record<string, string>>({})
  const urls = useRef<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const at = queue?.[0]
  const card = at === undefined ? null : cards[at]!
  useEffect(() => () => { for (const u of urls.current) URL.revokeObjectURL(u); urls.current = [] }, [])
  useEffect(() => {
    for (const name of card ? new Set(Object.values(card.files)) : []) {
      if (files[name] !== undefined) continue
      // One that is missing leaves its name in the text.
      get('/api/shared/file?target=' + encodeURIComponent(name)).then(r => r.blob()).then(b => {
        const u = URL.createObjectURL(b)
        urls.current.push(u)
        setFiles(f => ({ ...f, [name]: u }))
      }, () => setFiles(f => ({ ...f, [name]: '' })))
    }
  }, [card])
  const start = () => { setQueue(shuffled(cards.length)); setMissed(new Set()); setShown(false) }
  const rate = (known: boolean) => {
    const [now, ...rest] = queue!
    if (!known) setMissed(m => new Set(m).add(now!))
    setQueue(known ? rest : [...rest, now!])
    setShown(false)
  }
  useEffect(() => {
    if (!card) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as Element).closest('button, a, input')) return
      if (!shown && (e.key === ' ' || e.key === 'Enter')) setShown(true)
      else if (shown && e.key === '1') rate(false)
      else if (shown && (e.key === '2' || e.key === ' ')) rate(true)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const download = async () => {
    setBusy(true)
    setProblem('')
    try {
      const res = await get('/api/shared/deck')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await res.blob())
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'topaz.apkg'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    } catch (e) { setProblem(problemOf(e)) } finally { setBusy(false) }
  }
  if (card) {
    const links = { file: (target: string) => files[card.files[target] ?? ''] || null }
    return (
      <section className="shared-study">
        <p className="muted" role="status">{t`${queue!.length} left`}</p>
        <div className="flashcard" key={at}>
          {!(card.cloze && shown) && <Html className="md question" html={render(card.front, links)} />}
          {shown && <Html className="md answer" html={render(card.back, links)} />}
        </div>
        {shown
          ? <div className="ratings two"><button className="again" title="1" onClick={() => rate(false)}>{t`Not known`}</button><button className="good" title="2" onClick={() => rate(true)}>{t`Known`}</button></div>
          : <button className="primary" title={t`Space`} onClick={() => setShown(true)}>{t`Show answer`}</button>}
      </section>
    )
  }
  return (
    <section className="shared-deck">
      {queue && <p role="status">{missed.size ? t`Done. You knew ${cards.length - missed.size} of ${cards.length} at the first try.` : t`Done. You knew all of them at the first try.`}</p>}
      <p><strong>{cardsText(cards.length)}</strong></p>
      <div className="deck-actions">
        <button className="primary" onClick={start}>{queue ? t`Study again` : t`Study`}</button>
        <button className="with-icon" disabled={busy} onClick={() => void download()}><Download />{busy ? t`One moment…` : t`Download the deck`}</button>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      <p className="muted">{t`Here nothing is stored: the next time you start from the beginning. If you want the cards to come back when you are about to forget them, download the deck. In Topaz, choose “Import Anki deck” on the page with the flashcards. In Anki, open the file.`}</p>
    </section>
  )
}
