import { t } from '../i18n.ts'

/** The settings of the Obsidian Spaced Repetition plugin that matter here, with its defaults. */
export interface CardSettings {
  flashcardTags: string[]
  /** Notes with one of these tags are read again after growing breaks. */
  tagsToReview: string[]
  flashcardTagsToIgnore: string[]
  flashcardFoldersToIgnore: string[]
  convertFoldersToDecks: boolean
  burySiblingCards: boolean
  clozePatterns: string[]
  singleLineCardSeparator: string
  singleLineReversedCardSeparator: string
  multilineCardSeparator: string
  multilineReversedCardSeparator: string
  multilineCardEndMarker: string
  useCalloutsForSchedulingComments: boolean
  cardCommentOnSameLine: boolean
  algorithm: string
  dataStore: string
  baseEase: number
  lapsesIntervalChange: number
  easyBonus: number
  /** How likely a card should still be known when it is due, for FSRS. */
  fsrsDesiredRetention: number
  loadBalance: boolean
  maximumInterval: number
  startOfDay: string
}
export const DEFAULTS: CardSettings = {
  flashcardTags: ['#flashcards'],
  tagsToReview: ['#review'],
  flashcardTagsToIgnore: [],
  flashcardFoldersToIgnore: ['**/*.excalidraw.md'],
  convertFoldersToDecks: false,
  burySiblingCards: false,
  clozePatterns: ['==[123;;]answer[;;hint]=='],
  singleLineCardSeparator: '::',
  singleLineReversedCardSeparator: ':::',
  multilineCardSeparator: '?',
  multilineReversedCardSeparator: '??',
  multilineCardEndMarker: '',
  useCalloutsForSchedulingComments: false,
  cardCommentOnSameLine: false,
  algorithm: 'SM-2-OSR',
  dataStore: 'NOTES',
  baseEase: 250,
  lapsesIntervalChange: 0.5,
  easyBonus: 1.3,
  fsrsDesiredRetention: 0.9,
  loadBalance: true,
  maximumInterval: 36525,
  startOfDay: '00:00:00',
}

/** Takes over values of the right type, and keeps the default for everything else. */
export function readSettings(raw: unknown): CardSettings {
  const out: Record<string, unknown> = { ...DEFAULTS }
  if (raw && typeof raw === 'object') {
    for (const [key, fallback] of Object.entries(DEFAULTS)) {
      const v = (raw as Record<string, unknown>)[key]
      if (Array.isArray(fallback) ? Array.isArray(v) && v.every(x => typeof x === 'string') : typeof v === typeof fallback && !Number.isNaN(v)) out[key] = v
    }
  }
  const s = out as unknown as CardSettings
  // The calculation refuses anything else.
  if (!(s.fsrsDesiredRetention > 0 && s.fsrsDesiredRetention <= 1)) s.fsrsDesiredRetention = DEFAULTS.fsrsDesiredRetention
  return s
}

/** Why Topaz must not schedule cards with these plugin settings, or null. */
export function unsupported(s: CardSettings): string | null {
  if (!['SM-2-OSR', 'FSRS'].includes(s.algorithm)) return t`Your Spaced Repetition plugin calculates in a way that Topaz does not know (${s.algorithm}), so reviewing is turned off to protect your schedules.`
  if (s.dataStore !== 'NOTES') return t`Your Spaced Repetition plugin stores schedules outside the notes. Topaz only supports schedules in notes, so reviewing is turned off.`
  return null
}
