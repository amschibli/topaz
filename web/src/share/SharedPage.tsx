import { ArrowLeft, Clock, Download } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Html } from '../Html.tsx'
import { locale, t } from '../i18n.ts'
import { folderOf, LinkIndex, mediaKind, nameOf } from '../links.ts'
import { readingHtml } from '../Reading.tsx'
import type { SharedCard } from './deck.ts'
import { SharedDeck } from './SharedDeck.tsx'
import { fileSize } from '../settings/OfflineFiles.tsx'
import { problemOf } from '../problem.ts'

/** `notes` are those of a folder, by their path in it. */
interface Shared { notes?: string[]; title: string; text: string; expires: number; files: { target: string; size: number }[]; /** Instead of notes. */ cards?: SharedCard[] }
/** Larger files are only loaded when somebody wants them. */
const AT_ONCE = 25 * 1024 * 1024
const DATE = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' })
class Gone extends Error {}

type Get = (url: string) => Promise<Response>
const inOrder = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
/** Which note of a folder the address names. */
const noteAt = () => { try { return decodeURIComponent(/^#shared\/[\w-]{43}\/(.+)$/.exec(location.hash)?.[1] ?? '') } catch { return '' } }

/** One note, or the notes of a folder, for someone with the link. It knows nothing of the app: no login, no copy on the device. */
export function SharedPage({ secret }: { secret: string }) {
  const [first, setFirst] = useState<Shared | null>(null)
  const [problem, setProblem] = useState('')
  const [at, setAt] = useState(noteAt)
  const get = useCallback<Get>(async url => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${secret}` } }).catch(() => { throw new Error(t`Topaz cannot be reached. It may only be available in its own network.`) })
    if (res.status === 404) throw new Gone(t`This link is no longer valid.`)
    if (!res.ok) throw new Error(res.status === 429 ? t`Too many requests. Try again in a few minutes.` : t`The note cannot be loaded at the moment. Try again later.`)
    return res
  }, [secret])
  useEffect(() => {
    get('/api/shared').then(r => r.json() as Promise<Shared>).then(setFirst).catch((e: Error) => setProblem(problemOf(e)))
    const moved = () => { setAt(noteAt()); document.querySelector('.shared-page')?.scrollTo(0, 0) }
    window.addEventListener('hashchange', moved)
    return () => window.removeEventListener('hashchange', moved)
  }, [get])
  const { notes } = first ?? {}
  const index = useMemo(() => new LinkIndex(notes ?? []), [notes])
  const href = useCallback((path: string) => `#shared/${secret}/${path.split('/').map(encodeURIComponent).join('/')}`, [secret])
  useEffect(() => { if (first) document.title = notes && at ? nameOf(at) : first.title }, [first, notes, at])

  if (!first) return <main className="shared-page">{problem ? <p role="alert">{problem}</p> : <p className="muted">{t`Loading…`}</p>}</main>
  const until = <span className="muted"><Clock />{t`Visible until ${DATE.format(first.expires)}`}</span>
  if (first.cards) return <main className="shared-page"><header><strong>{first.title}</strong>{until}</header><SharedDeck cards={first.cards} get={get} /></main>
  if (!notes) return <main className="shared-page"><header><strong>{first.title}</strong>{until}</header><SharedNote note={first} get={get} at="" /></main>
  if (at) {
    return (
      <main className="shared-page">
        <header><strong>{nameOf(at)}</strong>{until}<a className="shared-back" href={`#shared/${secret}`} aria-label={t`All notes`}><ArrowLeft />{first.title}</a></header>
        <OneOf key={at} at={at} get={get} link={target => { const p = index.resolve(target, at); return p && href(p) }} />
      </main>
    )
  }
  const folders = new Map<string, string[]>()
  for (const p of [...notes].sort(inOrder.compare)) folders.set(folderOf(p), [...folders.get(folderOf(p)) ?? [], p])
  return (
    <main className="shared-page">
      <header><strong>{first.title}</strong>{until}</header>
      <nav className="shared-list" aria-label={t`All notes`}>
        {!notes.length && <p className="muted">{t`There are no notes in this folder at the moment.`}</p>}
        {[...folders].sort(([a], [b]) => inOrder.compare(a, b)).map(([folder, list]) => (
          <section key={folder}>{folder && <h2>{folder.replaceAll('/', ' / ')}</h2>}<ul>{list.map(p => <li key={p}><a href={href(p)}>{nameOf(p)}</a></li>)}</ul></section>
        ))}
      </nav>
    </main>
  )
}

/** A note of a folder, which is only loaded now. */
function OneOf({ at, get, link }: { at: string; get: Get; link: (target: string) => string | null }) {
  const [note, setNote] = useState<Shared | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let here = true
    get('/api/shared?note=' + encodeURIComponent(at)).then(r => r.json() as Promise<Shared>).then(n => { if (here) setNote(n) }, (e: Error) => { if (here) setProblem(e instanceof Gone ? t`This note is no longer part of the link.` : e.message) })
    return () => { here = false }
  }, [at, get])
  if (!note) return <p className="muted" role={problem ? 'alert' : 'status'}>{problem || t`Loading…`}</p>
  return <SharedNote note={note} get={get} at={at} link={link} />
}

/** `link` says where links to other notes lead. */
function SharedNote({ note, get, at, link }: { note: Shared; get: Get; at: string; link?: (target: string) => string | null }) {
  const [problem, setProblem] = useState('')
  const [loaded, setLoaded] = useState<Record<string, string>>({})
  const load = async (target: string) => URL.createObjectURL(await (await get('/api/shared/file?target=' + encodeURIComponent(target) + (at && '&note=' + encodeURIComponent(at)))).blob())
  useEffect(() => {
    let here = true
    const made: string[] = []
    void (async () => {
      for (const { target, size } of note.files) {
        if (!here) return
        if (!mediaKind(target) || size > AT_ONCE) continue
        // One that is missing leaves its name in the text.
        try { const url = await load(target); made.push(url); if (here) setLoaded(old => ({ ...old, [target]: url })); else URL.revokeObjectURL(url) } catch { /* go on with the next */ }
      }
    })()
    return () => { here = false; for (const url of made) URL.revokeObjectURL(url) }
  }, [note])
  const html = useMemo(() => readingHtml(note.text, { file: target => loaded[target] ?? null, note: target => (link && target ? link(target) : null) })
    // These would list other notes.
    .replace(/<pre><code class="language-(?:query|base)">[\s\S]*?<\/code><\/pre>/g, `<p class="muted">${t`A list of other notes, which is not part of this link.`}</p>`), [note, loaded])
  const others = note.files.filter(f => !loaded[f.target] && (!mediaKind(f.target) || f.size > AT_ONCE))
  const download = async (target: string) => {
    try {
      const a = document.createElement('a')
      a.href = await load(target)
      a.download = target.split('/').at(-1)!
      a.click()
    } catch (e) { setProblem(problemOf(e)) }
  }
  return (
    <>
      {problem && <p className="error" role="alert">{problem}</p>}
      {/* Links to notes that are not shared lead nowhere here. */}
      <article className="reading" onClickCapture={e => { const a = (e.target as Element).closest?.('a[href]'); if (a && !/^(https?:|mailto:|tel:|#shared\/)/i.test(a.getAttribute('href')!)) e.preventDefault() }}>
        <Html className="md" html={html} />
      </article>
      {others.length > 0 && <section><h2>{t`Files`}</h2><ul>{others.map(f => <li key={f.target}><button onClick={() => void download(f.target)}><Download />{f.target.split('/').at(-1)}<small className="muted">{fileSize(f.size)}</small></button></li>)}</ul></section>}
    </>
  )
}
