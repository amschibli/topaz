/** The answer to "When are you free?", to paste into an email. */
import { t } from '../i18n.ts'
import type { Span } from './free.ts'

export const freeText = (days: { day: string; spans: Span[] }[], date: (day: string) => string, clock: (d: Date) => string): string =>
  days.length ? [t`I am free at these times:`, '', ...days.map(d => `${date(d.day)}: ${d.spans.map(s => `${clock(new Date(s.start))}–${clock(new Date(s.end))}`).join(', ')}`)].join('\n') : ''
