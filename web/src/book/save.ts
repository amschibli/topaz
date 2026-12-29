/** Makes a document of notes and hands it to the user, as a Word file or through the print window. */
import { locale } from '../i18n.ts'
import { fileName } from '../links.ts'
import { fillBook, finish, type Notes, type Plan } from './book.ts'
import { picturesOf } from './pictures.ts'
import { wordFile } from './word.ts'

export type FileKind = 'pdf' | 'word'

/** Says how many pictures could not be loaded, or null if nobody waits for it any more. */
export async function saveBook(vault: Notes, plan: Plan, kind: FileKind, { gone = () => false, beforePrint }: { gone?: () => boolean; beforePrint?: () => void } = {}): Promise<{ failed: number } | null> {
  const root = document.createElement('div')
  // Some browsers never say when printing is over.
  document.querySelector('body > .book')?.remove()
  // Before the browser draws, or its pictures would have no size.
  document.body.append(root)
  let printing = false
  try {
    fillBook(root, vault, plan)
    await finish(root, kind === 'word')
    if (gone()) return null
    if (kind === 'word') {
      const { pictures, failed } = await picturesOf(root)
      const url = URL.createObjectURL(new Blob([wordFile(root, plan.title, pictures, locale) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${fileName(plan.title)}.docx`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      return { failed }
    }
    printing = true
    // The browser suggests the title of the page as the name of the file.
    const before = document.title
    const over = () => { document.title = before; document.body.classList.remove('printing-book'); root.remove() }
    addEventListener('afterprint', over, { once: true })
    document.title = plan.title
    document.body.classList.add('printing-book')
    beforePrint?.()
    print()
    return { failed: 0 }
  } finally { if (!printing) root.remove() }
}
