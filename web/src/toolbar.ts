import { indentLess, indentMore, redo, undo } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { bold, heading, highlight, italic, link, list, task } from './commands.ts'
import { t } from './i18n.ts'
import { host, openSlash } from './slash.ts'
import { insertTable } from './tableEdit.ts'

/** The buttons above the keyboard of a phone. */
export const toolbar: { label: string; title: string; /** How the label looks. */ look?: string; run: (v: EditorView) => boolean }[] = [
  { label: '/', title: t`Insert…`, run: openSlash },
  { label: '✎', title: t`Write by hand`, run: host('drawing') },
  { label: '[[ ]]', title: t`Link to note`, run: link },
  { label: 'H', title: t`Heading`, run: heading },
  { label: 'B', title: t`Bold`, run: bold },
  { label: 'I', title: t`Italic`, run: italic },
  { label: 'ab', title: t`Highlight`, look: 'md-highlight', run: highlight },
  { label: '•', title: t`List`, run: list },
  { label: '☐', title: t`Task`, run: task },
  { label: '▦', title: t`Table`, run: insertTable },
  { label: '⇤', title: t`Outdent`, run: indentLess },
  { label: '⇥', title: t`Indent`, run: indentMore },
  { label: '↶', title: t`Undo`, run: undo },
  { label: '↷', title: t`Redo`, run: redo },
]
/** The buttons of the simple mode. */
export const simple = { bold, heading, list, undo }
