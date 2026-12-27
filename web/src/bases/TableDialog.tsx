import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../i18n.ts'
import { columnName, EMPTY_FORM, formOf, knownProperties, writeBase, type BaseFile, type TableForm } from './base.ts'
import { showBase } from './showBase.ts'

interface Props {
  /** The text of a table that is changed, or null for a new one. */
  code: string | null
  files: () => BaseFile[]
  folders: string[]
  tags: string[]
  onSave: (code: string) => void
  onClose: () => void
}
const OF_FILES = ['file.name', 'file.folder', 'file.tags', 'file.mtime']

/** Puts a table together: which notes, which of their properties, and in which order. */
export function TableDialog({ code, files: readFiles, folders, tags, onSave, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const preview = useRef<HTMLDivElement>(null)
  const [files] = useState(readFiles)
  const [f, setForm] = useState<TableForm>(() => { try { return code === null ? EMPTY_FORM : formOf(code) } catch { return EMPTY_FORM } })
  const change = (c: Partial<TableForm>) => setForm(old => ({ ...old, ...c }))
  useEffect(() => { ref.current!.showModal() }, [])
  const known = useMemo(() => knownProperties(f, files), [f.folder, f.tag, f.rule, files])
  const text = useMemo(() => writeBase(f, code ?? ''), [f, code])
  useEffect(() => { const el = document.createElement('div'); preview.current!.replaceChildren(el); showBase(el, text, '', 'preview') }, [text])
  const others = [...known.map(p => p.key), ...OF_FILES].filter(id => !f.columns.some(c => c.toLowerCase() === id.toLowerCase()))
  const move = (i: number, by: number) => { const list = [...f.columns]; const [x] = list.splice(i, 1); list.splice(i + by, 0, x!); change({ columns: list }) }
  const countOf = (id: string) => known.find(p => p.key === id)?.count
  return (
    <dialog ref={ref} className="wide" onClose={onClose}>
      <form className="table-form" onSubmit={e => { e.preventDefault(); onSave(text); onClose() }}>
        <h2>{t`Table from notes`}</h2>
        {f.rule ? <p className="muted">{t`Which notes it shows is written by hand and stays as it is.`}</p> : (
          <div className="pair">
            <label>{t`Folder`}<select value={f.folder} onChange={e => change({ folder: e.target.value })}>
              <option value="">{t`All folders`}</option>
              {[...new Set([...folders, ...(f.folder ? [f.folder] : [])])].map(x => <option key={x} value={x}>{x.replaceAll('/', ' / ')}</option>)}
            </select></label>
            <label>{t`Tag`}<select value={f.tag} onChange={e => change({ tag: e.target.value })}>
              <option value="">{t`All tags`}</option>
              {[...new Set([...tags, ...(f.tag ? [f.tag] : [])])].map(x => <option key={x} value={x}>#{x}</option>)}
            </select></label>
          </div>
        )}
        <fieldset>
          <legend>{t`Columns`}</legend>
          <ul className="table-columns">
            {f.columns.map((id, i) => (
              <li key={id}>
                <label className="check"><input type="checkbox" checked onChange={() => change({ columns: f.columns.filter(c => c !== id) })} disabled={f.columns.length === 1} />{columnName(id)}</label>
                <button type="button" className="icon" disabled={i === 0} aria-label={t`Move “${columnName(id)}” forward`} onClick={() => move(i, -1)}><ArrowUp /></button>
                <button type="button" className="icon" disabled={i === f.columns.length - 1} aria-label={t`Move “${columnName(id)}” back`} onClick={() => move(i, 1)}><ArrowDown /></button>
              </li>
            ))}
            {others.map(id => <li key={id}><label className="check"><input type="checkbox" checked={false} onChange={() => change({ columns: [...f.columns, id] })} />{columnName(id)}{countOf(id) !== undefined && <small className="muted">{countOf(id)}</small>}</label></li>)}
          </ul>
          {!known.length && <p className="muted">{t`These notes have no properties yet. Add some at the top of a note, such as “ip: 10.0.0.5”.`}</p>}
        </fieldset>
        <div className="pair">
          <label>{t`Sort by`}<select value={f.sort?.property ?? ''} onChange={e => change({ sort: e.target.value ? { property: e.target.value, direction: f.sort?.direction ?? 'ASC' } : null })}>
            <option value="">{t`Path`}</option>
            {[...new Set([...f.columns, ...OF_FILES, ...known.map(p => p.key), ...(f.sort ? [f.sort.property] : [])])].map(id => <option key={id} value={id}>{columnName(id)}</option>)}
          </select></label>
          <label>{t`Direction`}<select value={f.sort?.direction ?? 'ASC'} disabled={!f.sort} onChange={e => change({ sort: f.sort && { ...f.sort, direction: e.target.value as 'ASC' | 'DESC' } })}>
            <option value="ASC">{t`Smallest or oldest first`}</option>
            <option value="DESC">{t`Largest or newest first`}</option>
          </select></label>
        </div>
        <div ref={preview} className="table-preview" aria-label={t`Preview`} role="region" />
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          <button className="primary">{code === null ? t`Insert table` : t`Save`}</button>
        </div>
      </form>
    </dialog>
  )
}
