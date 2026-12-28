import { describe, expect, it } from 'vitest'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as CARDS, ownCardSettings } from '../src/cards/settings.ts'
import { ALL_AREAS, commandOn, PACKS, withAreas } from '../src/settings/areas.ts'
import { findSettings } from '../src/settings/find.ts'
import { clean, DEFAULTS, fewSections, ITEMS, sectionsFor, type Settings } from '../src/settings/schema.ts'

const S: Settings = { ...DEFAULTS, grammarUrl: 'http://example.com', ownFolders: true }

describe('areas', () => {
  it('changes nothing for those who never chose', () => {
    expect(withAreas(S)).toBe(S)
    expect(sectionsFor(S).map(x => x.id)).toContain('plugins')
    // Each setting is there once, whether simple or advanced.
    const all = { ...S, newNotePlace: 'folder', goalKind: 'cards' } as Settings
    const shown = (s: Settings) => sectionsFor(s).flatMap(x => [...x.groups, ...x.more]).flatMap(g => g.items.map(i => i.key))
    const keys = shown(all)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set([...keys, ...shown({ ...all, goalKind: 'minutes' })])).toEqual(new Set(ITEMS.map(i => i.key)))
  })
  it('hides what is off, and reminds of nothing from it', () => {
    const off = { ...S, areasOff: [...ALL_AREAS] }
    const ids = sectionsFor(off).map(x => x.id)
    for (const id of ['cards', 'plugins']) expect(ids).not.toContain(id)
    expect(sectionsFor(off, true).map(x => x.id)).toContain('plugins')
    expect(withAreas(off)).toMatchObject({ remindCards: false, remindExams: false, remindLessons: false, remindExpiry: false, checkMonths: '0', goalKind: 'off' })
    for (const id of ['review', 'learn', 'graph', 'runbook', 'own-tool-x']) expect(commandOn(off, id)).toBe(false)
    for (const id of ['new-note', 'calendar', 'tasks', 'settings', 'share']) expect(commandOn(off, id)).toBe(true)
    expect(findSettings('runbooks', off).map(x => x.id)).toEqual(['areas'])
  })
  it('keeps the goal and reminders that still make sense', () => {
    expect(withAreas({ ...S, areasOff: ['cards'], goalKind: 'cards' }).goalKind).toBe('off')
    expect(withAreas({ ...S, areasOff: ['cards'], goalKind: 'minutes' })).toMatchObject({ goalKind: 'minutes', remindCards: true })
    for (const p of PACKS) expect(p.off.every(a => ALL_AREAS.includes(a))).toBe(true)
    expect(clean({ areasOff: ['mail', 'of a later version'], welcome: true })).toMatchObject({ areasOff: ['mail', 'of a later version'], welcome: true })
    expect(() => withAreas({ ...S, areasOff: ['of a later version'] as never })).not.toThrow()
    expect(commandOn({ areasOff: ['of a later version'] as never }, 'graph')).toBe(true)
  })
})

describe('own way to write cards', () => {
  const own = (o: Partial<Settings>) => ownCardSettings(CARDS, { ...DEFAULTS, ...o })
  it('is as before if nothing is filled in', () => { expect(own({})).toEqual(CARDS); expect(own({ cardTags: ' , #', cardInline: '  ' })).toEqual(CARDS) })
  it('finds cards by the own tags and separators', () => {
    const s = own({ cardTags: 'lernen, #vokabeln', cardInline: '=>', cardInlineBoth: '<=>', cardLines: '---?' })
    expect(s.flashcardTags).toEqual(['#lernen', '#vokabeln'])
    const read = parseNote('A.md', '#vokabeln/fr\n\nchien=>Hund\n\nchat<=>Katze\n\nQ1\n---?\nA1\n\nold::one', s)
    expect(read.map(q => [q.type, q.cards.length])).toEqual([['basic', 1], ['reversed', 2], ['multi', 1]])
  })
  it('leaves folders out and does not mix up the two ways', () => {
    const s = own({ cardLeaveOut: '/Archive/, Old', cardInline: ':::', cardFolders: 'on', cardBury: 'on', cardReviewTags: 'again' })
    expect([s.singleLineCardSeparator, s.singleLineReversedCardSeparator]).toEqual(['::', ':::'])
    expect(s).toMatchObject({ convertFoldersToDecks: true, burySiblingCards: true, tagsToReview: ['#again'] })
    expect(parseNote('Archive/2024/A.md', 'a::b', s)).toEqual([])
    expect(parseNote('School/A.md', 'a::b', s)).toHaveLength(1)
  })
})

describe('the simple mode', () => {
  it('hides more without changing what is set', () => {
    const s = { ...S, simple: true, areasOff: ['mail' as const] }
    expect(withAreas(s).areasOff).not.toContain('cards')
    expect(withAreas(s).areasOff).toEqual(ALL_AREAS.filter(a => a !== 'cards'))
    expect(s.areasOff).toEqual(['mail'])
    expect(withAreas(S).simple).toBe(false)
  })
  it('has few settings, but always the one that switches it off', () => {
    const all = sectionsFor({ ...S, simple: true })
    const few = fewSections(all)
    expect(few.map(x => x.id)).toEqual(['appearance', 'areas', 'editor', 'calendar', 'cards', 'reminders', 'account'])
    expect(few.flatMap(x => x.groups.flatMap(g => g.items)).length).toBeLessThan(17)
    expect(few.every(x => !x.more.length)).toBe(true)
  })
})
