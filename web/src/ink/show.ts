import { heightOf, readDrawing, type Drawing } from '../drawing/drawing.ts'
import { onForget } from '../forget.ts'
import { areaOf } from '../drawing/select.ts'
import { drawInto, emptySvg, fitTo, holdText, PAD } from './svg.ts'

const read = new Map<string, Promise<Drawing | null>>()
onForget(() => read.clear())
/** The address changes with every version of the file, so it is only loaded once. */
export function loadInk(url: string): Promise<Drawing | null> {
  let d = read.get(url)
  if (!d) {
    d = fetch(url).then(async r => { if (!r.ok) throw new Error(String(r.status)); return readDrawing(await r.text()) })
    d.catch(() => read.delete(url))
    if (read.size > 100) read.clear()
    read.set(url, d)
  }
  return d
}
const isBreak = (n: Node | null | undefined) => n instanceof HTMLBRElement
const isBlank = (n: Node) => n instanceof Text && !n.data.trim()

/** In a finished note: puts writing from the page over its line. What cannot be read stays a picture. */
export async function showInk(img: HTMLImageElement, root: HTMLElement): Promise<void> {
  const d = await loadInk(img.src).catch(() => null)
  if (!d?.page || !img.parentElement) return
  const { page } = d
  const svg = emptySvg()
  const over = document.createElement('div')
  over.className = 'ink-over'
  const found = page.over ? wrapped(img, over) : null
  // A table or code keeps its size, and the writing is measured from its end.
  const text = found && !/^(H\d|DIV|P)$/.test(found.tagName) || found?.matches('.code-box, .diagram, .note-embed, .live-list') ? null : found
  if (!found) { over.classList.add('ink-own'); img.replaceWith(over) }
  over.append(svg)
  const place = () => {
    const look = getComputedStyle(root)
    const box = root.getBoundingClientRect()
    const left = box.left + parseFloat(look.paddingLeft) + parseFloat(look.borderLeftWidth)
    const column = root.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight)
    if (column <= 0) return
    const size = parseFloat(look.fontSize)
    const { scale } = fitTo(d, column, size)
    if (text) holdText(text, d, column, size, 4)
    drawInto(svg, d, scale)
    const { x, y } = over.getBoundingClientRect()
    // The editor has two pixels beside each line.
    svg.style.left = left - x - (PAD + 2) * scale + 'px'
    const first = d.strokes.length ? areaOf(d.strokes).y : 0
    const line = text ? text.getBoundingClientRect().top : found?.getBoundingClientRect().bottom
    svg.style.top = line !== undefined ? line - y - page.top * scale + 'px' : (8 - first) * scale + 'px'
    if (!found) over.style.height = (heightOf(d) - first + 8) * scale + 'px'
  }
  place()
  if (typeof ResizeObserver === 'undefined') return
  const seen = new ResizeObserver(place)
  seen.observe(root)
  if (found) seen.observe(found)
}

/** Puts the line above the picture into `over`, which takes the place of both. */
function wrapped(img: HTMLElement, over: HTMLElement): HTMLElement | null {
  const line: Node[] = []
  let at = img.previousSibling
  if (isBreak(at) || (at && isBlank(at) && isBreak(at.previousSibling))) { while (!isBreak(at)) at = at!.previousSibling; const br = at!; at = br.previousSibling; br.remove() }
  for (; at && !isBreak(at) && !(at instanceof HTMLElement && at.classList.contains('ink-over')); at = at.previousSibling) line.unshift(at)
  if (line.some(n => !isBlank(n))) {
    if (isBreak(at)) at!.remove()
    const text = document.createElement('div')
    text.append(...line)
    over.append(text)
    // It is a block, so the line below needs no break of its own.
    for (let next = img.nextSibling; next && (isBlank(next) || isBreak(next)); next = img.nextSibling) { const end = isBreak(next); next.remove(); if (end) break }
    img.replaceWith(over)
    return text
  }
  // A heading ends with its line, so the picture is in a paragraph below it.
  const own = img.parentElement!
  const above = own.previousElementSibling as HTMLElement | null
  if (!above || own.childElementCount > 1 || above.classList.contains('ink-over')) return null
  above.before(over)
  over.append(above)
  own.remove()
  return above
}
