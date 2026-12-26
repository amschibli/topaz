import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { placeholdersOf, toClipboard } from './clipboard.ts'
import { colorCode, languageOf } from './code.ts'
import { Fill } from './Fill.tsx'
import { t } from './i18n.ts'
import { nameOf } from './links.ts'
import { findSnippets, type Snippet } from './snippets.ts'
import type { Vault } from './vault.ts'

const languageName = (s: Snippet) => (s.inline ? t`In a sentence` : s.language ? languageOf(s.language)?.name ?? s.language : t`No language`)

/** Finds a command or a block of code in all notes, to copy it. */
export function Snippets({ vault, onOpen, onClose }: { vault: Vault; onOpen: (path: string, at: { from: number; to: number }) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  const [query, setQuery] = useState('')
  const [language, setLanguage] = useState('')
  const [selected, setSelected] = useState(0)
  const [limit, setLimit] = useState(40)
  const [copied, setCopied] = useState<Snippet | null>(null)
  const [filling, setFilling] = useState<Snippet | null>(null)
  const [error, setError] = useState('')
  const words = useDeferredValue(query)
  const { found, loose } = useMemo(() => findSnippets(vault.notes.values(), words, vault.times), [vault, version, words])
  const languages = useMemo(() => { const m = new Map<string, number>(); for (const s of found) m.set(languageName(s), (m.get(languageName(s)) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }, [found])
  const list = useMemo(() => (language ? found.filter(s => languageName(s) === language) : found), [found, language])
  useEffect(() => { ref.current?.showModal() }, [])
  useEffect(() => { setSelected(0); setLimit(40) }, [words, language])
  const copy = async (s: Snippet) => {
    setError('')
    if (placeholdersOf(s.text).length) return setFilling(s)
    try { await toClipboard(s.text); setCopied(s) } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`) }
  }
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(null), 1500); return () => clearTimeout(timer) }, [copied])
  const open = (s: Snippet) => { onClose(); onOpen(s.path, { from: s.from, to: s.from }) }
  const now = list[selected]
  return (
    <dialog ref={ref} className="snippets" onClose={e => { if (e.target === ref.current) onClose() }}>
      <form onSubmit={e => { e.preventDefault(); if (now) void copy(now) }}>
        <h2>{t`Commands and code`}</h2>
        <div className="snippet-search">
          <input type="search" autoFocus value={query} aria-label={t`Search commands and code`} placeholder={t`Such as “docker logs” or the name of a note`} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setSelected(i => Math.max(0, Math.min(Math.min(limit, list.length) - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))) }
              else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && now) { e.preventDefault(); open(now) }
            }} />
          <select aria-label={t`Language`} value={language} onChange={e => setLanguage(e.target.value)}>
            <option value="">{t`All languages`}</option>
            {languages.map(([name, n]) => <option key={name} value={name}>{`${name} (${n})`}</option>)}
            {language && !languages.some(([name]) => name === language) && <option value={language}>{language}</option>}
          </select>
        </div>
      </form>
      {loose && <p className="muted" role="status">{t`Nothing fits exactly. This is similar:`}</p>}
      <ul>
        {list.slice(0, limit).map((s, i) => (
          <li key={`${s.path} ${s.from}`} className={i === selected ? 'selected' : ''} ref={el => { if (i === selected && i) el?.scrollIntoView({ block: 'nearest' }) }}>
            <Code snippet={s} />
            <div>
              <button className="source" onClick={() => open(s)}>{nameOf(s.path)}{s.under && <small>{s.under}</small>}</button>
              <button aria-label={t`Copy: ${s.text.split('\n')[0]!.slice(0, 60)}`} onClick={() => { setSelected(i); void copy(s) }}>{copied === s ? t`Copied` : placeholdersOf(s.text).length ? t`Fill in and copy` : t`Copy`}</button>
            </div>
          </li>
        ))}
      </ul>
      {!list.length && <p className="muted">{query || language ? t`Nothing found.` : t`There is no code in your notes yet. Put three backticks and a language above it, and three backticks below.`}</p>}
      {list.length > limit && <button onClick={() => setLimit(limit + 100)}>{t`Show more`}</button>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <small className="muted desktop-only">{t`Enter copies, Ctrl+Enter opens the note.`}</small>
        <button onClick={() => ref.current?.close()}>{t`Close`}</button>
      </div>
      {filling && <Fill code={filling.text} path={filling.path} text={vault.notes.get(filling.path)?.text ?? ''} onDone={ok => { if (ok) setCopied(filling); setFilling(null) }} />}
    </dialog>
  )
}

function Code({ snippet: s }: { snippet: Snippet }) {
  const ref = useRef<HTMLElement>(null)
  const [all, setAll] = useState(false)
  const lines = s.text.split('\n')
  const long = lines.length > 10
  const text = long && !all ? lines.slice(0, 8).join('\n') : s.text
  useLayoutEffect(() => { ref.current!.textContent = text; void colorCode(ref.current!, s.inline ? 'sh' : s.language).catch(() => { /* offline, and never used before */ }) }, [text, s])
  return <div className="snippet-code"><pre tabIndex={0}><code ref={ref} /></pre>{long && <button className="link" onClick={() => setAll(!all)}>{all ? t`Show less` : t`${lines.length - 8} more lines`}</button>}</div>
}
