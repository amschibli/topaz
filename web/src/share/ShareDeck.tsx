import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type DeckLink } from '../api.ts'
import type { Question } from '../cards/parse.ts'
import type { CardSettings } from '../cards/settings.ts'
import { toClipboard } from '../clipboard.ts'
import { cardsText, t } from '../i18n.ts'
import { useAction, useLoad } from '../settings/useAction.ts'
import type { Vault } from '../vault.ts'
import { copyDeck } from './deck.ts'
import { deckLink, linkOf, MadeLink, ShareList, ValidFor } from './Shares.tsx'

/** Makes a link to the cards of a deck, brings those that are there up to date, or ends them. */
export function ShareDeck({ vault, questions, settings, deck, name, onClose }: { vault: Vault; questions: Question[]; settings: CardSettings; deck: string; name: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<DeckLink[]>([])
  const [days, setDays] = useState('30')
  const [made, setMade] = useState('')
  const action = useAction()
  const load = async () => setList((await api.sharedDecks()).filter(s => s.deck === deck))
  useLoad(load, action)
  useEffect(() => { ref.current!.showModal() }, [])
  const copy = useMemo(() => copyDeck(questions, deck, settings, (target, source) => vault.findFile(target, source)), [questions, deck, settings, vault])
  const create = () => action.run(async () => {
    const { secret } = await api.saveSharedDeck({ deck, name, days: Number(days), ...copy })
    setMade(linkOf(secret))
    await load()
    return await toClipboard(linkOf(secret)).then(() => t`The link is copied.`, () => '')
  })
  const update = (id: number) => action.run(async () => {
    await api.saveSharedDeck({ id, deck, name, ...copy })
    await load()
    return t`The link now shows the cards as they are at the moment.`
  })
  return (
    <dialog ref={ref} className="share-dialog" onClose={onClose} aria-labelledby="share-title">
      <h2 id="share-title">{t`Share the deck “${name}”`}</h2>
      <p>{t`Whoever has the link can study these cards in the browser without logging in, or take them along for Anki and for their own Topaz. They do not see your notes or when you study.`} <strong>{cardsText(copy.cards.length)}</strong></p>
      <p className="muted">{t`The link shows the cards as they are now. After changes, choose “Update” here. It works only where Topaz can be reached, for example in your network or over VPN.`}</p>
      {made ? <MadeLink url={made} title={name} action={action} /> : (
        <form onSubmit={e => { e.preventDefault(); void create() }}>
          <ValidFor days={days} onChange={setDays} />
          <button className="primary" disabled={action.busy || !copy.cards.length}>{t`Create link`}</button>
        </form>
      )}
      <p role="status" className={action.message?.error ? 'error' : 'muted'}>{action.message?.text}</p>
      {list.length > 0 && <><h3>{t`Links to this deck`}</h3><ShareList list={list.map(d => deckLink(d))} onChange={load} action={action} onUpdate={update} /></>}
      <div className="actions"><button type="button" onClick={() => ref.current!.close()}>{t`Close`}</button></div>
    </dialog>
  )
}
