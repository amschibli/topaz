/** Shows a picture or diagram of a note large, to zoom in and move around. */
import { editing } from './editing.ts'
import { t } from './i18n.ts'

export interface Place { scale: number; x: number; y: number }
interface Size { w: number; h: number }

/** How large something can be drawn so that all of it is seen. Small pictures only grow so far, because they get blurry. */
export function fitScale(picture: Size, room: Size, limit = 3): number {
  return Math.min(room.w / picture.w, room.h / picture.h, limit)
}
/** Zooms so that the point under the finger or mouse stays where it is. */
export function zoomed(p: Place, scale: number, at: { x: number; y: number }): Place {
  const k = scale / p.scale
  return { scale, x: at.x - (at.x - p.x) * k, y: at.y - (at.y - p.y) * k }
}
/** Keeps the picture in the middle, or, if it is larger than the room, without a gap at its edges. */
export function held(p: Place, picture: Size, room: Size): Place {
  const one = (at: number, size: number, all: number) => (size <= all ? (all - size) / 2 : Math.min(0, Math.max(all - size, at)))
  return { scale: p.scale, x: one(p.x, picture.w * p.scale, room.w), y: one(p.y, picture.h * p.scale, room.h) }
}

/** The picture or diagram at this place, unless it belongs to a link or button. */
function pictureAt(target: EventTarget | null): HTMLImageElement | SVGSVGElement | null {
  const el = target instanceof Element ? target : null
  // A picture card would show what it hides.
  if (!el || el.closest('a, button, summary, .viewer, .occlusion')) return null
  const img = el.closest<HTMLImageElement>(':is(.md-media, .md) img')
  if (img) return img.complete && img.naturalWidth ? img : null
  return el.closest('.diagram:not(.failed)')?.querySelector('svg') ?? null
}

const button = (label: string, text: string, run: () => void) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = text
  if (label !== text) { b.setAttribute('aria-label', label); b.title = label }
  b.addEventListener('click', run)
  return b
}

/** Shows the text of a picture. Only set where someone is logged in. */
let onText: ((address: string) => void) | null = null
export const setPictureText = (fn: typeof onText) => { onText = fn }
/** Opens a drawing of Topaz to go on with it. Answers false for any other picture. */
let onDrawing: ((address: string, editor: HTMLElement) => Promise<boolean>) | null = null
export const setDrawingOpener = (fn: typeof onDrawing) => { onDrawing = fn }

/** `at` is where it was clicked, from 0 to 1 across the picture. */
export function openViewer(source: HTMLImageElement | SVGSVGElement, at: { x: number; y: number }, onEdit?: () => void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'viewer'
  const name = source instanceof HTMLImageElement ? source.alt : t`Diagram`
  dialog.setAttribute('aria-label', name || t`Picture`)
  const stage = document.createElement('div')
  stage.className = 'viewer-stage'
  const picture = source.cloneNode(true) as HTMLImageElement | SVGSVGElement
  // The colors of a diagram are in its style, so it has to stay.
  if (picture instanceof HTMLImageElement) picture.removeAttribute('style')
  picture.removeAttribute('width')
  picture.removeAttribute('height')
  const box = source.getBoundingClientRect()
  const drawn = source instanceof HTMLImageElement ? null : source.viewBox.baseVal
  // An SVG file may have no size of its own. Drawings stay sharp at any size.
  const vector = !!drawn || /\.svg(\?|&|$)/i.test((source as HTMLImageElement).alt)
  const size: Size = drawn ? { w: drawn.width || box.width, h: drawn.height || box.height } : { w: (source as HTMLImageElement).naturalWidth, h: (source as HTMLImageElement).naturalHeight }
  if (picture instanceof HTMLImageElement) picture.draggable = false

  let place: Place = { scale: 1, x: 0, y: 0 }
  let whole = true
  const room = (): Size => ({ w: stage.clientWidth, h: stage.clientHeight })
  const fit = () => fitScale(size, room(), vector ? Infinity : 3)
  const percent = button(t`Whole picture or original size`, '', () => (whole ? zoom(Math.abs(fit() - 1) < 0.01 ? 2 : 1) : showWhole()))
  function draw() {
    place = held(place, size, room())
    picture.style.width = `${size.w * place.scale}px`
    picture.style.height = `${size.h * place.scale}px`
    picture.style.transform = `translate(${place.x}px, ${place.y}px)`
    percent.textContent = `${Math.round(place.scale * 100)} %`
  }
  function showWhole() { whole = true; place = { scale: fit(), x: 0, y: 0 }; draw() }
  function zoom(scale: number, at = { x: room().w / 2, y: room().h / 2 }) {
    const least = fit()
    const next = Math.min(Math.max(8, least * 4), Math.max(Math.min(least, 1), scale))
    whole = Math.abs(next - least) < 0.001
    place = zoomed(place, next, at)
    draw()
  }

  // One finger or the mouse moves the picture, two fingers zoom. A click zooms in there, and next to the picture it closes.
  const fingers = new Map<number, { x: number; y: number }>()
  let moved = false
  const point = (e: { clientX: number; clientY: number }) => { const b = stage.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top } }
  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0) return
    if (!fingers.size) moved = false
    stage.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, point(e))
  })
  stage.addEventListener('pointermove', e => {
    const old = fingers.get(e.pointerId)
    if (!old) return
    const now = point(e)
    if (!moved && fingers.size === 1 && Math.hypot(now.x - old.x, now.y - old.y) < 6) return
    moved = true
    const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1]
    fingers.set(e.pointerId, now)
    if (!other) { place = { ...place, x: place.x + now.x - old.x, y: place.y + now.y - old.y }; return draw() }
    const middle = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 }
    const before = { x: (old.x + other.x) / 2, y: (old.y + other.y) / 2 }
    place = { ...place, x: place.x + middle.x - before.x, y: place.y + middle.y - before.y }
    const apart = Math.hypot(old.x - other.x, old.y - other.y)
    zoom(place.scale * (apart ? Math.hypot(now.x - other.x, now.y - other.y) / apart : 1), middle)
  })
  const lift = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || moved || fingers.size || e.type === 'pointercancel') return
    const at = point(e)
    const inside = at.x >= place.x && at.x <= place.x + size.w * place.scale && at.y >= place.y && at.y <= place.y + size.h * place.scale
    if (!inside) dialog.close()
    else if (whole) zoom(Math.max(1, fit() * 2.5), at)
    else showWhole()
  }
  stage.addEventListener('pointerup', lift)
  stage.addEventListener('pointercancel', lift)
  stage.addEventListener('wheel', e => { e.preventDefault(); zoom(place.scale * Math.exp(-e.deltaY * (e.deltaMode ? 20 : 1) / 400), point(e)) }, { passive: false })
  dialog.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const step = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key]
    if (step) { place = { ...place, x: place.x + step[0]!, y: place.y + step[1]! }; draw() }
    else if (e.key === '+') zoom(place.scale * 1.4)
    else if (e.key === '-') zoom(place.scale / 1.4)
    else if (e.key === '0') showWhole()
    else return
    e.preventDefault()
  })

  const bar = document.createElement('div')
  bar.className = 'viewer-bar'
  const label = document.createElement('span')
  label.textContent = name
  const close = button(t`Close`, '✕', () => dialog.close())
  close.autofocus = true
  bar.append(label)
  const address = source instanceof HTMLImageElement ? source.getAttribute('src') ?? '' : ''
  if (onText && /^(\/api\/attachment|blob:)/.test(address)) bar.append(button(t`Text`, t`Text`, () => { dialog.close(); onText?.(address) }))
  if (onEdit) bar.append(button(t`Edit`, t`Edit`, () => { dialog.close(); onEdit() }))
  bar.append(button(t`Smaller`, '−', () => zoom(place.scale / 1.4)), percent, button(t`Larger`, '+', () => zoom(place.scale * 1.4)), close)
  stage.append(picture)
  dialog.append(bar, stage)
  const resized = new ResizeObserver(() => (whole ? showWhole() : draw()))
  dialog.addEventListener('close', () => { resized.disconnect(); dialog.remove() })
  document.body.append(dialog)
  dialog.showModal()
  showWhole()
  // On a phone a picture is often as wide as the screen already. Then it is only of use to begin closer.
  const least = fit()
  if (size.w * least < box.width * 1.4) zoom(Math.max(least * 2.5, Math.min(1, least * 4)), { x: place.x + size.w * least * at.x, y: place.y + size.h * least * at.y })
  resized.observe(stage)
}

/** Every picture in a note, card or answer opens with a click. */
export function startViewer() {
  // The editor would otherwise go to the text of the picture, and the picture would be gone before the click.
  document.addEventListener('mousedown', e => {
    if (e.button !== 0 || !(e.target as Element).closest?.('.cm-editor') || !pictureAt(e.target)) return
    e.preventDefault()
    e.stopPropagation()
  }, true)
  document.addEventListener('click', e => {
    const picture = e.button === 0 && !e.defaultPrevented ? pictureAt(e.target) : null
    if (!picture) return
    e.preventDefault()
    e.stopPropagation()
    const editor = picture.closest<HTMLElement>('.cm-editor')
    const view = editor && editing()?.EditorView.findFromDOM(editor)
    const box = picture.getBoundingClientRect()
    const place = { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }
    if (!view) return openViewer(picture, place)
    const from = view.posAtDOM(picture)
    const large = () => openViewer(picture, place, () => { view.dispatch({ selection: { anchor: Math.min(from, view.state.doc.length) }, scrollIntoView: true, userEvent: 'select' }); view.focus() })
    if (onDrawing && picture instanceof HTMLImageElement && /\.svg$/i.test(picture.alt)) void onDrawing(picture.getAttribute('src') ?? '', editor).then(is => { if (!is) large() })
    else large()
  }, true)
}
