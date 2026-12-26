import { t } from '../i18n.ts'

/** Something the user asks for with one button. The chat shows the short text. */
export interface Ask { label: string; text: string }
export const testMe = (path: string): Ask => ({
  label: t`Test me on this note`,
  text: t`Test me on the note “${path}”. Read it first. Ask one question at a time and wait for my answer. Begin with something easy, then ask about reasons, connections and examples, not only facts. After each answer, say what was right and what was missing, then ask the next question. After five questions, sum up my gaps and offer to add flashcards about them to the note.`,
})
export const explainMyself = (path: string): Ask => ({
  label: t`I explain it, you check`,
  text: t`I want to explain the note “${path}” to you in my own words. Read it first, but do not summarize it, then ask me to begin. Afterwards, do not correct everything at once: ask me about what was wrong, vague or missing, so that I find the answer myself. At the end, tell me which parts I should read again.`,
})
export const lookBack = (paths: string[]): Ask => ({
  label: t`Look back on my week`,
  text: t`Help me look back on my week of learning. Read these daily notes: ${paths.join(', ')}. Lines with #learned say what I learned, lines with #focus how long I worked on something. Tell me briefly what I got done and which topics belong together. Then ask me two or three questions about it, to check what stayed, and suggest what to look at next week.`,
})
export const repeatLessons = (paths: string[]): Ask => ({
  label: t`Repeat today’s lessons`,
  text: t`Help me repeat what I learned at school today. Read these notes: ${paths.join(', ')}. Then ask me five short questions about them, one at a time, and wait for each answer. Take turns between the subjects, and ask about what matters most. After each answer, say briefly what was right and what was missing. At the end, name what I should look at again, and suggest one or two flashcards for each gap, to add to the note they belong to.`,
})
