import { Clock, Download } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Html } from '../Html.tsx'
import { locale, t } from '../i18n.ts'
import { mediaKind } from '../links.ts'
import { readingHtml } from '../Reading.tsx'
import { fileSize } from '../settings/OfflineFiles.tsx'

interface Shared { title: string; text: string; expires: number; files: { target: string; size: number }[] }
/** Larger files are only loaded when somebody wants them. */
const AT_ONCE = 25 * 1024 * 1024
const DATE = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' })
class Gone extends Error {}

/** One note for someone with the link. It knows nothing of the app: no login, no copy on the device. */
export function SharedPage({ secret }: { secret: string }) {
  const [note, setNote] = useState<Shared | null>(null)
  const [problem, setProblem] = useState('')
  const [loaded, setLoaded] = useState<Record<string, string>>({})

  const get = async (url: string) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${secret}` } }).catch(() => { throw new Error(t`Topaz cannot be reached. It may only be available in its own network.`) })
    if (res.status === 404) throw new Gone(t`This link is no longer valid.`)
    if (!res.ok) throw new Error(res.status === 429 ? t`Too many requests. Try again in a few minutes.` : t`The note cannot be loaded at the moment. Try again later.`)
    return res
  }
  const load = async (target: string) => URL.createObjectURL(await (await get('/api/shared/file?target=' + encodeURIComponent(target))).blob())
  useEffect(() => {
    void (async () => {
      const found = await (await get('/api/shared')).json() as Shared
      document.title = found.title
      setNote(found)
      for (const { target, size } of found.files) {
        if (!mediaKind(target) || size > AT_ONCE) continue
        // One that is missing leaves its name in the text.
        try { const url = await load(target); setLoaded(old => ({ ...old, [target]: url })) } catch { /* go on with the next */ }
      }
    })().catch(e => setProblem(e.message))
  }, [])
  const html = useMemo(() => !note ? '' : readingHtml(note.text, { file: target => loaded[target] ?? null })
    // These would list other notes.
    .replace(/<pre><code class="language-(?:query|base)">[\s\S]*?<\/code><\/pre>/g, `<p class="muted">${t`A list of other notes, which is not part of this link.`}</p>`), [note, loaded])
  const others = note?.files.filter(f => !loaded[f.target] && (!mediaKind(f.target) || f.size > AT_ONCE)) ?? []
  const download = async (target: string) => {
    try {
      const a = document.createElement('a')
      a.href = await load(target)
      a.download = target.split('/').at(-1)!
      a.click()
    } catch (e) { setProblem((e as Error).message) }
  }
  if (!note) return <main className="shared-page">{problem ? <p role="alert">{problem}</p> : <p className="muted">{t`Loading…`}</p>}</main>
  return (
    <main className="shared-page">
      <header><strong>{note.title}</strong><span className="muted"><Clock />{t`Visible until ${DATE.format(note.expires)}`}</span></header>
      {problem && <p className="error" role="alert">{problem}</p>}
      {/* Links to other notes lead nowhere here. */}
      <article className="reading" onClickCapture={e => { const a = (e.target as Element).closest?.('a[href]'); if (a && !/^(https?:|mailto:|tel:)/i.test(a.getAttribute('href')!)) e.preventDefault() }}>
        <Html className="md" html={html} />
      </article>
      {others.length > 0 && <section><h2>{t`Files`}</h2><ul>{others.map(f => <li key={f.target}><button onClick={() => void download(f.target)}><Download />{f.target.split('/').at(-1)}<small className="muted">{fileSize(f.size)}</small></button></li>)}</ul></section>}
    </main>
  )
}
