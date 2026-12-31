/** A picture with hidden labels for a new account, to try out how cards from pictures work. */
import type { Box } from './cards/occlusion.ts'
import { putBoxes } from './cards/occlusionEdit.ts'
import { deckTag } from './cards/parse.ts'
import type { CardSettings } from './cards/settings.ts'
import { t } from './i18n.ts'
import type { Vault } from './vault.ts'
import { attachmentFolder } from './vaultSettings.ts'

const [WIDTH, HEIGHT] = [800, 480]
/** Where each label is, and what its line points at. */
const parts = () => [
  { label: t`Cell wall`, y: 70, to: [522, 70] },
  { label: t`Chloroplast`, y: 175, to: [462, 150] },
  { label: t`Vacuole`, y: 280, to: [330, 270] },
  { label: t`Cell nucleus`, y: 385, to: [168, 350] },
]
const LABEL = { x: 590, w: 200, h: 52 }

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
/** A plant cell, with its labels in the language of the app. */
export function cellPicture(): string {
  const green = [[440, 150, 20], [420, 385, -25], [110, 110, -15], [270, 100, 5]].map(([x, y, turn]) => `<ellipse cx="${x}" cy="${y}" rx="34" ry="18" fill="#5fa657" stroke="#2f6b2a" stroke-width="3" transform="rotate(${turn} ${x} ${y})"/>`)
  const labels = parts().map(({ label, y, to: [x, py] }) => `<path d="M${x} ${py}L${LABEL.x - 8} ${y}" stroke="#444" stroke-width="2"/><circle cx="${x}" cy="${py}" r="4" fill="#444"/><text x="${LABEL.x}" y="${y + 9}">${escape(label)}</text>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="sans-serif" font-size="26" fill="#222"><rect width="${WIDTH}" height="${HEIGHT}" fill="#fff"/><rect x="36" y="36" width="488" height="408" rx="46" fill="#e4f3d8" stroke="#4c8a3f" stroke-width="14"/><rect x="200" y="160" width="190" height="210" rx="80" fill="#bfe0f2" stroke="#5d9dbd" stroke-width="3"/><circle cx="132" cy="330" r="50" fill="#d9b3e0" stroke="#8a559a" stroke-width="3"/><circle cx="122" cy="322" r="16" fill="#8a559a"/>${green.join('')}${labels.join('')}</svg>\n`
}
const percent = (n: number, of: number) => Math.round(n / of * 1000) / 10
export const cellBoxes = (): Box[] => parts().map(({ label, y }) => ({ label, x: percent(LABEL.x - 6, WIDTH), y: percent(y - LABEL.h / 2, HEIGHT), w: percent(LABEL.w, WIDTH), h: percent(LABEL.h, HEIGHT) }))

/** Adds the note with its picture, and answers with its path. */
export async function addExample(vault: Pick<Vault, 'notes' | 'files' | 'addFile' | 'create' | 'findFile'>, attachments: string, s: CardSettings): Promise<string> {
  const folder = t`Example`
  const taken = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
  let path = `${folder}/${t`Plant cell`}.md`
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${folder}/${t`Plant cell`} ${n}.md`
  const about = `# ${t`Plant cell`}\n\n${t`This is an example, and you can delete it. Four labels in the picture are hidden, and each is a flashcard. Open “Flashcards” to be asked about them.`}\n\n${t`To do this with a picture of your own, insert it into a note and choose “Hide parts of a picture as flashcards” in the menu of the note.`}\n`
  const own = { ...s, flashcardTags: [[s.flashcardTags[0]!, deckTag(folder)].join('/'), ...s.flashcardTags] }
  // Tried before anything is written. The settings may allow no such cards.
  putBoxes(path, about, null, 'x.svg', cellBoxes(), own)
  const file = await vault.addFile([attachmentFolder(attachments, folder), `${t`Plant cell`}.svg`].filter(Boolean).join('/'), new Blob([cellPicture()], { type: 'image/svg+xml' }))
  const short = file.split('/').at(-1)!
  vault.create(path, putBoxes(path, about, null, vault.findFile(short, path) === file ? short : file, cellBoxes(), own))
  return path
}
