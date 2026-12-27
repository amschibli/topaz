import { t } from './i18n.ts'
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react'
import { render } from './cards/markdown.ts'
import { linksFor } from './embeds.ts'
import { foldReading } from './fold.ts'
import { Html } from './Html.tsx'
import { splitFrontmatter } from './properties.ts'
import { withoutComments } from '../../shared/comments.ts'
import type { Vault } from './vault.ts'

/** A note as finished text, without anything that only matters for writing. */
export function readingHtml(text: string, links: Parameters<typeof render>[1]): string {
  // The id of a card from Anki only matters for the next import.
  const body = withoutComments(splitFrontmatter(text).body).replace(/ \^anki-[a-z0-9]+-[a-z0-9]+$/gm, '')
  return render(body, links).replace(/<li>(\s*<p>)?\s*\[([ xX!-])\]\s/g, (_, p: string | undefined, mark: string) =>
    `<li class="task-item">${p ?? ''}${mark === '!' ? `<span class="step-mark failed" role="img" aria-label="${t`with a problem`}">!</span>` : mark === '-' ? `<span class="step-mark skipped" role="img" aria-label="${t`skipped`}">–</span>` : `<input type="checkbox" disabled${mark === ' ' ? '' : ' checked'}>`} `)
}

/** Goes to a heading, counted from the top of the note. */
export interface Reader { toHeading: (index: number) => void }

export const Reading = forwardRef<Reader, { vault: Vault; path: string }>(function Reading({ vault, path }, ref) {
  const box = useRef<HTMLDivElement>(null)
  /** What is collapsed. It stays so when the text changes. */
  const shut = useRef(new Set<string>())
  const reveal = useRef<(el: Element) => void>(() => {})
  const text = vault.notes.get(path)?.text ?? ''
  const html = useMemo(() => readingHtml(text, linksFor(vault, path)), [text, path, vault, vault.links, vault.listVersion])
  useLayoutEffect(() => { reveal.current = foldReading(box.current!.querySelector<HTMLElement>('.md')!, shut.current) }, [html])
  useImperativeHandle(ref, () => ({
    toHeading: index => {
      const el = [...box.current!.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(h => !h.closest('.note-embed'))[index]
      if (!el) return
      reveal.current(el)
      el.scrollIntoView({ block: 'start' })
    },
  }), [])
  return <div className="reading" ref={box} tabIndex={0} role="article" aria-label={t`Note`}><Html className="md" html={html} /></div>
})
