import { useEffect, useMemo, useRef, useState } from 'react'
import { stringify } from 'yaml'
import { propertiesOf } from '../bases/base.ts'
import { dollarMath, render } from '../cards/markdown.ts'
import { fileName } from '../capture.ts'
import { Html } from '../Html.tsx'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { isWaiting, type Vault } from '../vault.ts'
import type { Article } from './convert.ts'
import { inbox, type Clip } from './inbox.ts'

/** The note of a saved page. The names of the properties are those of the clipper of Obsidian. */
export function clipNote(a: Article & { url: string; tags: string[] }, today: string): string {
  const all = { title: a.title, source: a.url, author: a.author, published: a.published, created: today, description: a.description, tags: a.tags }
  const head = Object.fromEntries(Object.entries(all).filter(([, v]) => v.length))
  return `---\n${stringify(head, { lineWidth: 0 })}---\n\n${a.markdown.trim()}\n`
}
const NOTHING: Article = { title: '', author: '', published: '', description: '', markdown: '' }
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

interface Props { clip: Clip; vault: Vault; folder: string; folders: string[]; onOpen: (path: string) => void }

/** Shows what a web page becomes, and saves it as a note. */
export function ClipDialog({ clip, vault, folder: usual, folders, onOpen }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const save = useRef<HTMLButtonElement>(null)
  const [article, setArticle] = useState<Article | null>(null)
  const [title, setTitle] = useState<string | null>(null)
  const [url, setUrl] = useState(clip.url)
  const [folder, setFolder] = useState(usual)
  const [tags, setTags] = useState('clippings')
  const [part, setPart] = useState(!!clip.selection)
  const [text, setText] = useState('')
  const [saved, setSaved] = useState<{ path: string; synced: boolean } | null>(null)
  const [problem, setProblem] = useState('')
  const close = () => inbox.set(null)
  useEffect(() => { ref.current!.showModal() }, [])
  useEffect(() => { setPart(!!clip.selection) }, [clip.selection])
  useEffect(() => {
    if (clip.state === 'waiting') return
    if (!clip.html && !clip.selection) return setArticle({ ...NOTHING, title: clip.title })
    let gone = false
    import('./convert.ts').then(m => { if (!gone) { setArticle(m.convert(clip, part)); save.current?.focus() } }).catch(e => { if (!gone) { setArticle({ ...NOTHING, title: clip.title }); setProblem(e instanceof Error ? e.message : t`Something went wrong`) } })
    return () => { gone = true }
  }, [clip, part])
  // Without the page itself, its text can be pasted.
  const byHand = clip.state === 'address' && !article?.markdown
  const markdown = byHand ? text : article?.markdown ?? ''
  const html = useMemo(() => render(dollarMath(markdown)), [markdown])
  const before = useMemo(() => (url ? [...vault.notes.values()].find(n => propertiesOf(n).get('source') === url)?.path : undefined), [url, vault])
  const name = (title ?? article?.title ?? '').trim()

  async function submit() {
    if (!article || saved) return
    setProblem('')
    try {
      const base = [folder, fileName(name.slice(0, 120).trim(), '')].filter(Boolean).join('/')
      let path = base + '.md'
      for (let n = 2; [...vault.notes.keys()].some(p => p.toLowerCase() === path.toLowerCase()); n++) path = `${base} ${n}.md`
      vault.create(path, clipNote({ ...article, title: name, markdown, url: url.trim(), tags: tags.split(/[\s,#]+/).filter(Boolean) }, day(new Date())))
      setSaved({ path, synced: false })
      await Promise.race([vault.sync(), new Promise(r => setTimeout(r, 8000))])
      const note = vault.notes.get(path)
      const synced = !note || !isWaiting(note)
      setSaved({ path, synced })
      // The window was only opened for this page.
      if (synced && window.opener) setTimeout(() => window.close(), 1200)
    } catch (e) { setSaved(null); setProblem(e instanceof Error ? e.message : t`Something went wrong`) }
  }
  async function paste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = e.clipboardData.getData('text/html')
    if (!pasted) return
    e.preventDefault()
    const el = e.currentTarget
    const [a, b] = [el.selectionStart, el.selectionEnd]
    const { convert } = await import('./convert.ts')
    const { markdown: md } = convert({ url: url || 'https://unknown.invalid/', title: name, html: '', selection: pasted }, true)
    setText(old => old.slice(0, a) + md + old.slice(b))
  }
  return (
    <dialog ref={ref} className="wide clip" onClose={close}>
      <form className="clip-form" onSubmit={e => { e.preventDefault(); void submit() }}>
        <h2>{t`Save a web page`}</h2>
        {saved ? (
          <>
            <p role="status">{saved.synced ? t`Saved in ${folder ? `“${folder}”` : t`the top folder`}.` : t`Saved on this device. It is sent to your cloud with the next sync.`}</p>
            <div className="actions">
              {window.opener ? <button type="button" onClick={() => window.close()}>{t`Close window`}</button> : <button type="button" onClick={close}>{t`Close`}</button>}
              <button type="button" className="primary" onClick={() => { close(); onOpen(saved.path) }}>{t`Open note`}</button>
            </div>
          </>
        ) : !article ? <p className="muted" role="status">{t`Fetching the page…`}</p> : (
          <>
            {before && <p className="notice-line">{t`You saved this page before:`} <button type="button" className="link" onClick={() => { close(); onOpen(before) }}>{nameOf(before)}</button></p>}
            <label>{t`Title`}<input value={title ?? article.title} required onChange={e => setTitle(e.target.value)} /></label>
            {clip.state === 'address' && <label>{t`Address`}<input type="url" value={url} onChange={e => setUrl(e.target.value)} /></label>}
            <div className="pair">
              <label>{t`Folder`}<select value={folder} onChange={e => setFolder(e.target.value)}>
                <option value="">{t`Top folder`}</option>
                {[...new Set([usual, ...folders])].filter(Boolean).map(f => <option key={f} value={f}>{f.replaceAll('/', ' / ')}</option>)}
              </select></label>
              <label>{t`Tags`}<input value={tags} autoCapitalize="none" onChange={e => setTags(e.target.value)} /></label>
            </div>
            {clip.selection && clip.html && <label className="check"><input type="checkbox" checked={part} onChange={e => setPart(e.target.checked)} />{t`Only the selected part`}</label>}
            {byHand ? (
              <label>{t`Text`}<textarea rows={9} value={text} placeholder={t`Copy the text on the page and paste it here. Headings, lists, tables and code are kept.`} onChange={e => setText(e.target.value)} onPaste={e => void paste(e)} /></label>
            ) : <div className="clip-preview" role="region" aria-label={t`Preview`} tabIndex={0}><Html className="md" html={html} /></div>}
            {problem && <p role="alert" className="error">{problem}</p>}
            <div className="actions">
              <button type="button" onClick={() => (window.opener ? window.close() : close())}>{t`Cancel`}</button>
              <button ref={save} className="primary" disabled={!name}>{t`Save`}</button>
            </div>
          </>
        )}
      </form>
    </dialog>
  )
}
