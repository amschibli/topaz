import { Plus, X } from 'lucide-react'
import { useEffect, useState, type ComponentProps } from 'react'
import { t } from '../i18n.ts'
import { Assistant, type ChatState } from './Assistant.tsx'
import { drafts, newId, openTabs, setOpenTabs, withoutTab } from './chats.ts'

type Rest = Omit<ComponentProps<typeof Assistant>, 'tab' | 'chat' | 'taken' | 'tabs' | 'onChat' | 'onState'>
const MOST = 6

/** Several chats at once. Each goes on by itself, also while another one is on the screen. */
export function Chats({ hidden, onGoesOn, onNews, start, dbName, ...rest }: Rest) {
  const [{ tabs, at }, change] = useState(() => openTabs(dbName))
  /** Those that still work, or have something that nobody has seen yet. */
  const [live, setLive] = useState<ReadonlySet<string>>(new Set())
  const [states, setStates] = useState<Record<string, { state: ChatState; title: string }>>({})
  useEffect(() => setOpenTabs(dbName, { tabs, at }), [dbName, tabs, at])
  const goesOn = tabs.some(x => live.has(x.key))
  useEffect(() => onGoesOn(goesOn), [goesOn])

  const full = tabs.length >= MOST
  const add = () => { const key = newId(); change(o => ({ tabs: [...o.tabs, { key, chat: null }], at: key })) }
  // A question from elsewhere does not interrupt an answer that is still coming.
  const elsewhere = !!start && !full && (states[at]?.state ?? 'done') !== 'done'
  useEffect(() => { if (elsewhere) add() }, [elsewhere])

  const bar = (
    <div className="chat-tabs" role="group" aria-label={t`Open chats`}>
      {tabs.map((x, i) => {
        const { state = 'done', title = '' } = states[x.key] ?? {}
        const current = x.key === at
        const news = current ? '' : state === 'asks' ? t`waits for you` : state === 'works' ? t`works` : live.has(x.key) ? t`has answered` : ''
        const name = t`Chat ${i + 1}` + (title && ': ' + title) + (news && ` (${news})`)
        return (
          <span key={x.key} className={current ? 'current' : ''}>
            <button type="button" aria-label={name} title={name} aria-current={current || undefined} onClick={() => change(o => ({ ...o, at: x.key }))}>
              {i + 1}{news && <i className={state === 'works' ? 'works' : 'news'} />}
            </button>
            {current && tabs.length > 1 && <button type="button" className="icon" aria-label={t`Close tab ${i + 1}`} title={t`Close tab ${i + 1}`} onClick={() => { drafts.delete(x.key); change(o => withoutTab(o, x.key)) }}><X /></button>}
          </span>
        )
      })}
      {!full && <button type="button" className="icon" aria-label={t`Another chat`} title={t`Another chat`} onClick={add}><Plus /></button>}
    </div>
  )
  return tabs.map(x => (
    <Assistant key={x.key} {...rest} dbName={dbName} tab={x.key} chat={x.chat} taken={tabs.flatMap(o => (o.key !== x.key && o.chat ? [o.chat] : []))} tabs={bar}
      hidden={hidden || x.key !== at} start={x.key === at && !elsewhere ? start : null}
      onChat={chat => change(o => (o.tabs.some(y => y.key === x.key && y.chat !== chat) ? { ...o, tabs: o.tabs.map(y => (y.key === x.key ? { ...y, chat } : y)) } : o))}
      onState={(state, title) => setStates(o => ({ ...o, [x.key]: { state, title } }))}
      onGoesOn={on => setLive(o => { if (o.has(x.key) === on) return o; const next = new Set(o); if (on) next.add(x.key); else next.delete(x.key); return next })}
      // With the chat open, the number of the tab shows it.
      onNews={(text, brief) => { if (hidden) { change(o => ({ ...o, at: x.key })); onNews(text, brief) } }} />
  ))
}
