import { editing } from './editing.ts'
import { settings, useSettings } from './settings/store.ts'
import type { Settings } from './settings/schema.ts'

/** The width before the full one, so that switching back leads there. */
const BEFORE = 'samidian-text-width'
export const useWide = () => useSettings().textWidth === 'full'

/** Switches between the width of a page and all the room there is. What is on the screen stays on the screen. */
export function toggleWidth() {
  const { textWidth } = settings.get()
  const editors = [...document.querySelectorAll<HTMLElement>('.cm-editor')].flatMap(el => editing()?.EditorView.findFromDOM(el) ?? []).map(view => ({ view, place: view.scrollSnapshot() }))
  const pages = [...document.querySelectorAll<HTMLElement>('.reading')].flatMap(box => {
    const top = box.getBoundingClientRect().top
    const first = [...box.querySelectorAll('.md > *')].find(el => el.getBoundingClientRect().bottom > top)
    return first && box.scrollTop > 0 ? [{ box, first, from: first.getBoundingClientRect().top - top }] : []
  })
  if (textWidth === 'full') {
    const before = localStorage.getItem(BEFORE)
    settings.set('textWidth', (['narrow', 'normal', 'wide'].includes(before ?? '') ? before : 'normal') as Settings['textWidth'])
  } else {
    localStorage.setItem(BEFORE, textWidth)
    settings.set('textWidth', 'full')
  }
  for (const { box, first, from } of pages) box.scrollTop += first.getBoundingClientRect().top - box.getBoundingClientRect().top - Math.min(from, 0)
  for (const { view, place } of editors) { view.requestMeasure(); requestAnimationFrame(() => view.dispatch({ effects: place })) }
}
