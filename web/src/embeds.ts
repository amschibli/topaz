import type { Links } from './cards/markdown.ts'
import { hashOf, isDocument, nameOf } from './links.ts'
import { sectionOf } from './outline.ts'
import { placeText, readPlace } from './pdf/place.ts'
import { readingHtml } from './Reading.tsx'
import type { Vault } from './vault.ts'

/** Notes in notes in notes. More would be hard to read, and a note may contain itself. */
const DEPTH = 3

/** Finds everything a note refers to: links, files, and the text of embedded notes. */
export function linksFor(vault: Pick<Vault, 'links' | 'findFile' | 'fileUrl' | 'notes'>, source: string, depth = 0): Links {
  return {
    note: (t, heading) => {
      const note = vault.links.resolve(t, source)
      const pdf = !note && isDocument(t) ? vault.findFile(t, source) : null
      const place = pdf && readPlace(heading)
      return note ? hashOf(note) : pdf && hashOf(pdf) + (place ? '?' + placeText(place) : '')
    },
    file: t => { const p = vault.findFile(t, source); return p && vault.fileUrl(p) },
    embedNote: (target, heading) => {
      const path = depth < DEPTH ? vault.links.resolve(target, source) : null
      const text = path && vault.notes.get(path)?.text
      if (!path || text === undefined || text === null) return null
      const part = heading ? sectionOf(text, heading) : text
      if (part === null) return null
      return { href: hashOf(path), title: heading ? `${nameOf(path)} › ${heading.replace(/^\^/, '').replaceAll('#', ' › ')}` : nameOf(path), html: readingHtml(part, linksFor(vault, path, depth + 1)) }
    },
  }
}
