/** Where the letters of a page are. */
import type { PageViewport } from 'pdfjs-dist'
import { apart } from './markup.ts'
import type { Selection } from './place.ts'

export interface Box { left: number; top: number; width: number; height: number }

/** What of the page is selected, or null. */
export function selectionOn(pieces: HTMLElement[], range: Range): Selection | null {
  const hit: number[] = []
  pieces.forEach((p, i) => { if (p.firstChild && p.isConnected && range.intersectsNode(p)) hit.push(i) })
  if (!hit.length) return null
  const [first, last] = [hit[0]!, hit.at(-1)!]
  const letter = (i: number, node: Node, offset: number, otherwise: number) => (pieces[i]!.contains(node) ? (node.nodeType === Node.TEXT_NODE ? offset : offset ? pieces[i]!.textContent!.length : 0) : otherwise)
  const from = letter(first, range.startContainer, range.startOffset, 0)
  const to = letter(last, range.endContainer, range.endOffset, pieces[last]!.textContent!.length)
  return first < last || from < to ? [first, from, last, to] : null
}

/** Where a selection is on the page, in percent, one box for each line. */
export function boxesOf(pieces: HTMLElement[], [from, a, to, b]: Selection, page: DOMRect): Box[] {
  const out: DOMRect[] = []
  for (let i = from; i <= to && i < pieces.length; i++) {
    const text = pieces[i]!.firstChild
    if (!text || !pieces[i]!.isConnected) continue
    const length = text.textContent!.length
    const range = document.createRange()
    range.setStart(text, i === from ? Math.min(a, length) : 0)
    range.setEnd(text, i === to ? Math.min(b, length) : length)
    const r = range.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const last = out.at(-1)
    // Pieces of the same line that touch become one, so the color does not add up.
    if (last && Math.abs(last.top - r.top) < r.height / 2 && r.left - last.right < r.height && r.left > last.left - 1) {
      const top = Math.min(last.top, r.top)
      out[out.length - 1] = new DOMRect(last.left, top, Math.max(last.right, r.right) - last.left, Math.max(last.bottom, r.bottom) - top)
    } else out.push(r)
  }
  return out.map(r => ({ left: ((r.left - page.left) / page.width) * 100, top: ((r.top - page.top) / page.height) * 100, width: (r.width / page.width) * 100, height: (r.height / page.height) * 100 }))
}

/** The same in the points of the page: for each line the corners top left, top right, bottom left and bottom right. */
export function quadsOf(pieces: HTMLElement[], s: Selection, page: DOMRect, view: PageViewport): number[] {
  const point = (x: number, y: number) => (view.convertToPdfPoint((x / 100) * view.width, (y / 100) * view.height) as number[]).map(n => Math.round(n * 100) / 100)
  return apart(boxesOf(pieces, s, page)).flatMap(b => [...point(b.left, b.top), ...point(b.left + b.width, b.top), ...point(b.left, b.top + b.height), ...point(b.left + b.width, b.top + b.height)])
}

/** The letter at a place on the screen, as the number of its piece and the place in it. Unless `far`, there has to be text right there. */
export function textAt(pieces: HTMLElement[], x: number, y: number, far: boolean): [piece: number, letter: number] | null {
  let best = Infinity
  let at = -1
  let box: DOMRect | null = null
  pieces.forEach((p, i) => {
    if (!p.firstChild?.textContent?.trim()) return
    const r = p.getBoundingClientRect()
    if (!r.width || !r.height) return
    const [dx, dy] = [Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)]
    if (!far && (dy > r.height * 0.4 || dx > r.height)) return
    // The same line counts more than what is close in another one.
    const d = dy * 6 + dx
    if (d < best) { best = d; at = i; box = r }
  })
  if (at < 0) return null
  const text = pieces[at]!.firstChild!
  const n = text.textContent!.length
  const range = document.createRange()
  const right = (i: number) => { range.setStart(text, i); range.setEnd(text, i + 1); const r = range.getBoundingClientRect(); return (r.left + r.right) / 2 }
  if (x <= box!.left) return [at, 0]
  let [low, high] = [0, n]
  while (low < high) { const mid = (low + high) >> 1; if (right(mid) < x) low = mid + 1; else high = mid }
  return [at, low]
}
