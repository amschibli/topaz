import { t } from '../i18n.ts'
import type { Settings } from '../settings/schema.ts'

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

type Own = Pick<Settings, 'cardTags' | 'cardReviewTags' | 'cardLeaveOut' | 'cardInline' | 'cardInlineBoth' | 'cardLines' | 'cardLinesBoth' | 'cardFolders' | 'cardBury'>
const list = (text: string) => text.split(/[,\s]+/).filter(Boolean)
/** What the user has set in Topaz goes before what the plugin says. */
export function ownCardSettings(s: CardSettings, own: Own): CardSettings {
  const tags = (text: string, usual: string[]) => { const all = list(text).map(x => x.replace(/^#*/, '#')).filter(x => x.length > 1); return all.length ? all : usual }
  /** Two that are the same would make every card one kind. Then neither counts. */
  const pair = (one: string, both: string, usual: [string, string]): [string, string] => { const next: [string, string] = [one.trim() || usual[0], both.trim() || usual[1]]; return next[0] === next[1] ? usual : next }
  const yes = (v: 'auto' | 'on' | 'off', usual: boolean) => (v === 'auto' ? usual : v === 'on')
  const [singleLineCardSeparator, singleLineReversedCardSeparator] = pair(own.cardInline, own.cardInlineBoth, [s.singleLineCardSeparator, s.singleLineReversedCardSeparator])
  const [multilineCardSeparator, multilineReversedCardSeparator] = pair(own.cardLines, own.cardLinesBoth, [s.multilineCardSeparator, s.multilineReversedCardSeparator])
  const folders = own.cardLeaveOut.split(',').map(f => f.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean).map(f => `${f}/**`)
  return {
    ...s, singleLineCardSeparator, singleLineReversedCardSeparator, multilineCardSeparator, multilineReversedCardSeparator,
    flashcardTags: tags(own.cardTags, s.flashcardTags), tagsToReview: tags(own.cardReviewTags, s.tagsToReview),
    flashcardFoldersToIgnore: [...s.flashcardFoldersToIgnore, ...folders],
    convertFoldersToDecks: yes(own.cardFolders, s.convertFoldersToDecks), burySiblingCards: yes(own.cardBury, s.burySiblingCards),
  }
}

/** Why Topaz must not schedule cards with these plugin settings, or null. */
export function unsupported(s: CardSettings): string | null {
  if (!['SM-2-OSR', 'FSRS'].includes(s.algorithm)) return t`Your Spaced Repetition plugin calculates in a way that Topaz does not know (${s.algorithm}), so reviewing is turned off to protect your schedules.`
  if (s.dataStore !== 'NOTES') return t`Your Spaced Repetition plugin stores schedules outside the notes. Topaz only supports schedules in notes, so reviewing is turned off.`
  return null
}
