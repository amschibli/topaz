import { Decoration, MatchDecorator, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view'

/** When a flashcard is due stands in the note. In the simple mode that line is small and pale, because nobody has to read it. */
const matcher = new MatchDecorator({ regexp: /<!--SR:.+?-->/g, decoration: Decoration.mark({ class: 'md-schedule' }) })
export const schedules = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = matcher.createDeco(view) }
  update(u: ViewUpdate) { this.decorations = matcher.updateDeco(u, this.decorations) }
}, { decorations: v => v.decorations })
