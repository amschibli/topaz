import { t } from '../i18n.ts'
import { appendCards } from './convert.ts'
import { boxesOf, type Box } from './occlusion.ts'
import { parseNote, replaceQuestion, withoutId, type Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

/** Signs that mean something in cards would end the name of a box. */
const safeLabel = (label: string, s: CardSettings) => {
  let out = label.replace(/\s+/g, ' ').replace(/([=;%:?*{}])\1+/g, '$1').replace(/<!--|-->/g, ' ').replace(/^[=\s]+|[=\s]+$/g, '')
  for (const sep of [s.singleLineReversedCardSeparator, s.singleLineCardSeparator]) if (sep) out = out.replaceAll(sep, ' ')
  return out.replace(/\s+/g, ' ').trim()
}
const short = (n: number) => String(Math.round(n * 10) / 10)

/** The text of the note with new or changed picture cards. The schedules of boxes that stay are kept. */
export function putBoxes(path: string, text: string, old: Question | null, target: string, boxes: Box[], s: CardSettings): string {
  const lines = boxes.map(b => {
    const label = safeLabel(b.label, s)
    if (!label) throw new Error(t`Every box needs an answer.`)
    return `- ${b.source !== undefined && b.was !== undefined && old && boxesOf(old)?.boxes.find(o => o.was === b.was)?.label === b.label ? b.source : `==${label}==`} %%box ${[b.x, b.y, b.w, b.h].map(short).join(' ')}%%`
  })
  let next: string | null
  let body: string
  if (old) {
    const id = old.key.slice(withoutId(old.key).length)
    const above = old.key.split('\n')
    body = [...above.slice(0, above.findIndex(l => l.includes('![')) + 1), ...lines].join('\n') + id
    next = replaceQuestion(path, text, old, body, boxes.map(b => b.was ?? null), s)
  } else {
    body = [`![[${target}]]`, ...lines].join('\n') + (s.multilineCardEndMarker ? '\n' + s.multilineCardEndMarker : '')
    next = appendCards(path, text, [body], s)
  }
  // Trust only what reads back as the same boxes.
  const read = next === null ? [] : parseNote(path, next, s).filter(q => (old ? q.from === old.from : true))
  const found = read.at(-1)
  if (next === null || !found || boxesOf(found)?.boxes.length !== boxes.length) throw new Error(t`The boxes cannot be saved in this note. The plugin Spaced Repetition has to know ==text== as a blank, which is its default.`)
  return next
}
