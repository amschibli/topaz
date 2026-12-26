import { redact } from '../secrets.ts'
import { settings } from '../settings/store.ts'

/** Text of a note as the AI may see it. */
export const forAi = (text: string, from = 0, to = text.length) => (settings.get().aiHideSecrets ? redact(text, from, to) : text.slice(from, to))
