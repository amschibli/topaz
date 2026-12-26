import { ArrowLeftRight, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { codeBlocks, rows, wholeNote, type Part, type Side } from './compare.ts'
import { t } from './i18n.ts'
import { folderOf, nameOf } from './links.ts'
import type { Vault } from './vault.ts'

/** Two notes, blocks of code or pasted texts next to each other. */
export function Compare({ vault, start, onPick, onClose }: { vault: Vault; start: [Part, Part]; onPick: (title: string, run: (path: string) => void) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [sides, setSides] = useState(start)
  const [spaces, setSpaces] = useState(true)
  const [all, setAll] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])
  const set = (at: 0 | 1, change: Partial<Part>) => setSides(s => (at ? [s[0], { ...s[1], ...change }] : [{ ...s[0], ...change }, s[1]]))
  const textOf = (p: Part) => {
    if (p.path === null) return p.pasted
    const text = vault.notes.get(p.path)?.text ?? ''
    return p.block < 0 ? text : codeBlocks(text)[p.block]?.text ?? ''
  }
  const [a, b] = [textOf(sides[0]), textOf(sides[1])]
  const { rows: list, changes } = useMemo(() => rows(a, b, { spaces, all }), [a, b, spaces, all])
  const side = (at: 0 | 1) => {
    const p = sides[at]
    const blocks = p.path === null ? [] : codeBlocks(vault.notes.get(p.path)?.text ?? '')
    const name = at ? t`Right` : t`Left`
    return (
      <div className="compare-side" role="group" aria-label={name}>
        <div>
          <button onClick={() => onPick(t`Compare with`, path => set(at, wholeNote(path)))} title={p.path ? folderOf(p.path) : undefined}>{p.path === null ? t`Choose a note` : nameOf(p.path)}</button>
          {blocks.length > 0 && (
            <select value={p.block} aria-label={t`${name}: which part`} onChange={e => set(at, { block: Number(e.target.value) })}>
              <option value={-1}>{t`Whole note`}</option>
              {blocks.map((c, i) => <option key={i} value={i}>{[t`Code ${i + 1}`, c.language, c.text.trim().split('\n')[0]!.slice(0, 40)].filter(Boolean).join(' · ')}</option>)}
            </select>
          )}
          {p.path !== null && <button onClick={() => set(at, wholeNote(null))}>{t`Paste text`}</button>}
        </div>
        {p.path === null && <textarea rows={4} value={p.pasted} aria-label={t`${name}: pasted text`} placeholder={t`Paste a text here, for example a configuration. It is not saved.`} spellCheck={false} autoCapitalize="none" autoComplete="off" onChange={e => set(at, { pasted: e.target.value })} />}
      </div>
    )
  }
  const cell = (s: Side | null, kind: string) => (
    <>
      <span className="line-number" aria-hidden="true">{s?.line}</span>
      <code className={s ? kind : 'none'}>{s && (s.from === undefined ? s.text : <>{s.text.slice(0, s.from)}<mark>{s.text.slice(s.from, s.to)}</mark>{s.text.slice(s.to)}</>)}</code>
    </>
  )
  const empty = !a.trim() || !b.trim()
  return (
    <dialog ref={ref} className="history compare" aria-label={t`Compare`} onClose={onClose}>
      <header><h2>{t`Compare`}</h2><button className="icon" aria-label={t`Close`} onClick={onClose}><X /></button></header>
      <div className="compare-sides">
        {side(0)}
        <button className="icon" aria-label={t`Swap sides`} title={t`Swap sides`} onClick={() => setSides(([x, y]) => [y, x])}><ArrowLeftRight /></button>
        {side(1)}
      </div>
      <div className="compare-options">
        <span role="status">{empty ? t`Choose two texts.` : changes === 0 ? t`Both are the same.` : changes === 1 ? t`1 difference` : t`${changes} differences`}</span>
        <label className="check"><input type="checkbox" checked={spaces} onChange={e => setSpaces(e.target.checked)} />{t`Ignore spaces`}</label>
        <label className="check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />{t`Show all lines`}</label>
      </div>
      {!empty && (changes > 0 || all) && (
        <div className="compare-rows" tabIndex={0} role="group" aria-label={t`Differences`}>
          {list.map((r, i) => (r.kind === 'gap' ? <p key={i} className="muted">{r.hidden === 1 ? t`1 line is the same` : t`${r.hidden} lines are the same`}</p>
            : <div key={i} className={r.kind}>{cell(r.left, r.kind === 'same' ? '' : 'old')}{cell(r.right, r.kind === 'same' ? '' : 'new')}</div>))}
        </div>
      )}
    </dialog>
  )
}
