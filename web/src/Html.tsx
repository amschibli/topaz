import { memo, useLayoutEffect, useRef } from 'react'
import { jumpToFootnote } from './footnotes.ts'
import { enrich } from './rich.ts'

/** Shows HTML from `render`, with formulas and diagrams. `growing` is for text that still arrives. */
export const Html = memo(function Html({ html, className, growing = false }: { html: string; className: string; growing?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current!.innerHTML = html
    void enrich(ref.current!, !growing)
  }, [html, growing])
  return <div ref={ref} className={className} onClick={e => { if (jumpToFootnote(e.target as Element)) e.preventDefault() }}
    onKeyDown={e => { if (e.key === 'Enter' && jumpToFootnote(e.target as Element)) e.preventDefault() }} />
})
