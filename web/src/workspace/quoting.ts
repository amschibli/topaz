import { toClipboard } from '../clipboard.ts'
import type { Passage } from '../cards/DraftCards.tsx'
import { editing } from '../editing.ts'
import { forAi } from '../ai/hide.ts'
import { t } from '../i18n.ts'
import type { Ask as AiAsk } from '../learn/prompts.ts'
import { nameOf } from '../links.ts'
import { appendQuote, documentName, flow, pageName, pdfLink, quote, type Place } from '../pdf/place.ts'
import { beside, visit } from '../tabs.ts'
import { errorText, type Desk } from './desk.ts'

/** From a PDF, Word or PowerPoint file into notes, flashcards and the chat. */
export function quoting({ vault, halves, phone, views, setTabs, setViewMode, setNotice, open, changeNote }: Desk,
  setDrafting: (of: { path: string; passages: Passage[] }) => void, askAi: (ask: AiAsk) => void) {
  /** The note that gets quotes from a PDF: the one beside it, or else one with the same name next to the file. */
  const noteFor = (pdf: string) => halves.find(h => vault.notes.has(h)) ?? pdf.replace(/\.(pdf|docx|pptx)$/i, '.md')
  const linkTo = (pdf: string, source: string, place: Place, title?: string) => { const name = pdf.split('/').at(-1)!; return pdfLink(vault.findFile(name, source) === pdf ? name : pdf, place, title) }
  const quotePdf = (pdf: string, text: string, place: Place, title?: string) => {
    const to = noteFor(pdf)
    const q = quote(text, linkTo(pdf, to, place, title))
    try { if (vault.notes.has(to)) changeNote(to, note => appendQuote(note, q)); else vault.create(to, q) } catch (e) { return setNotice({ text: errorText(e) }) }
    const end = () => { const v = views.current.get(to); v?.dispatch({ selection: { anchor: v.state.doc.length }, effects: editing()!.EditorView.scrollIntoView(v.state.doc.length) }) }
    if (halves.includes(to)) return end()
    if (phone) return setNotice({ text: t`Quoted in “${nameOf(to)}”.`, action: { label: t`Open`, run: () => open(to) } })
    setViewMode({ path: to, reading: false })
    // The PDF stays the one that is used, so the next quote is only one click away.
    setTabs(o => visit(beside(o, to), pdf))
    requestAnimationFrame(end)
  }
  const copyPdfLink = (pdf: string, place: Place, title?: string) => toClipboard(linkTo(pdf, noteFor(pdf), place, title)).then(() => setNotice({ text: t`The link to “${pageName(pdf, place.page, title)}” is copied. Paste it into a note.` }), e => setNotice({ text: errorText(e) }))
  /** Each card gets a link to its place in the PDF. */
  const cardsFromPdf = (pdf: string, list: { text: string; place: Place; title?: string }[]) => {
    const path = noteFor(pdf)
    setDrafting({ path, passages: list.map(p => ({ text: p.text, page: p.place.page, where: pageName(pdf, p.place.page, p.title), link: linkTo(pdf, path, p.place, p.title) })) })
  }
  const askAboutPdf = (pdf: string, text: string, page: number) => askAi({ label: t`Explain a passage from “${nameOf(pdf)}”`, text: t`Explain this passage from “${nameOf(pdf)}” (${pageName(pdf, page)}) in simple words and with an example. Then ask me one question about it, to see whether I understood it.` + '\n\n> ' + flow(forAi(text)).slice(0, 20_000) })

  /** What is written in a picture, or on a scanned page. */
  const askAboutText = (file: string, text: string, page?: number) => (page ? askAboutPdf(file, text, page)
    : askAi({ label: t`Explain the picture “${nameOf(file)}”`, text: t`Explain in simple words what is on the picture “${nameOf(file)}”, with an example. This text was read from it:` + '\n\n' + forAi(text) }))

  return { askAboutText, noteFor, quotePdf, copyPdfLink, cardsFromPdf, askAboutPdf }
}
