/** Copying code, and the placeholders in it. */
import { t } from './i18n.ts'

/** {{host}} or {{port=22}}. With spaces inside, as in Ansible and Jinja, it is no placeholder. */
const PLACEHOLDER = /\{\{([\p{L}_][\p{L}\p{N}_-]*)(?:=([^{}\n]*))?\}\}/gu
export interface Placeholder { name: string; preset: string }
export function placeholdersOf(code: string): Placeholder[] {
  const found = new Map<string, Placeholder>()
  for (const [, name, preset = ''] of code.matchAll(PLACEHOLDER)) {
    const key = name!.toLowerCase()
    const old = found.get(key)
    if (!old) found.set(key, { name: name!, preset })
    else old.preset ||= preset
  }
  return [...found.values()]
}
/** Puts the values in. Places without a value stay as they are. The names in `values` are in small letters. */
export const fillCode = (code: string, values: Record<string, string>) =>
  code.replace(PLACEHOLDER, (all, name: string) => (Object.hasOwn(values, name.toLowerCase()) && values[name.toLowerCase()]) || all)

export async function toClipboard(text: string): Promise<void> {
  try { return await navigator.clipboard.writeText(text) } catch { /* not allowed without HTTPS, so the old way */ }
  const box = document.createElement('textarea')
  box.value = text
  box.style.cssText = 'position:fixed;opacity:0'
  // Outside of an open dialog nothing can be selected.
  const place = document.querySelector('dialog[open]') ?? document.body
  const before = document.activeElement
  place.append(box)
  box.select()
  const ok = document.execCommand('copy')
  box.remove()
  if (before instanceof HTMLElement) before.focus()
  if (!ok) throw new Error(t`The browser did not allow copying`)
}

type Fill = (code: string) => Promise<boolean>
let fill: Fill | null = null
/** Who asks for the values of placeholders. */
export function onFill(fn: Fill) { fill = fn; return () => { if (fill === fn) fill = null } }

export function copyButton(code: () => string): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'copy-code'
  b.textContent = t`Copy`
  b.setAttribute('aria-label', t`Copy code`)
  // The cursor and the keyboard of a phone stay as they are.
  b.addEventListener('mousedown', e => e.preventDefault())
  b.addEventListener('click', e => {
    e.preventDefault()
    e.stopPropagation()
    void (async () => {
      const text = code()
      try {
        if (fill && placeholdersOf(text).length) { if (!await fill(text)) return } else await toClipboard(text)
        b.textContent = t`Copied`
      } catch { b.textContent = t`Not copied` }
      setTimeout(() => { b.textContent = t`Copy` }, 1500)
    })()
  })
  return b
}
