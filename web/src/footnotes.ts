/** From a footnote number to its text, or back. An embedded note has its own footnotes. */
export function jumpToFootnote(el: Element): boolean {
  const link = el.closest<HTMLElement>('[data-footnote], [data-footnote-back]')
  if (!link) return false
  const { footnote, footnoteBack } = link.dataset
  const box = link.closest('.note-embed, .md')
  const to = [...box?.querySelectorAll<HTMLElement>(footnote ? `[data-footnote-text="${footnote}"]` : `[data-footnote="${footnoteBack}"]`) ?? []].find(x => x.closest('.note-embed, .md') === box)
  to?.scrollIntoView({ block: 'center' })
  const focus = footnote ? to?.querySelector<HTMLElement>('[data-footnote-back]') : to
  focus?.focus({ preventScroll: true })
  return true
}
