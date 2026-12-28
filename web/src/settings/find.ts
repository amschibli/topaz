import { fold, insteadOf, wordsOf } from '../fuzzy.ts'
import { t } from '../i18n.ts'
import { AREAS, PARTS } from './areas.ts'
import { DEFAULTS, sectionsFor, type Item, type Section, type Settings } from './schema.ts'

/** Words to find the sections that are not made of simple settings. */
const EXTRA: Record<string, string> = {
  areas: [...Object.values(AREAS).flat(), ...PARTS.flatMap(g => [g.title, ...g.parts.flatMap(p => p.slice(1))])].join(' ') + ' ' + t`show hide areas simple mode`,
  calendar: t`calendar account school work CalDAV link ICS Outlook reminder before events minutes`,
  notes: t`web page clipper bookmark button save article`, reminders: t`quiet night weekend holidays notifications push`,
  connect: t`languagetool grammar spelling style dictionary nextcloud onlyoffice office issues github gitlab forgejo gitea mail imap tasks caldav`,
  plugins: t`plugin own tools script webhook service n8n command mcp server tools for the ai`,
  ai: t`provider model api key claude openai ollama search by meaning embeddings`, sync: t`offline files images folders vault address nextcloud download again status zip export backup encrypted copy passphrase deleted notes trash restore`,
  keys: t`keyboard shortcuts keys`, account: t`password log out devices username reset passkey fingerprint access token script server shared link`,
}

const extraText = (x: Section) => (EXTRA[x.id] ? fold(`${x.title} ${EXTRA[x.id]}`) : '')
const itemText = (i: Item, group: string) => fold(`${i.label} ${i.hint ?? ''} ${group} ${i.type === 'select' ? i.options.map(o => o[1]).join(' ') : ''}`)
/** The settings with this text, or else with all its words, or with similar ones. */
export function findSettings(q: string, s: Settings = DEFAULTS, hasPlugins = false) {
  const SECTIONS = sectionsFor(s, hasPlugins).map(x => ({ ...x, groups: [...x.groups, ...x.more] }))
  const that = (fits: (text: string) => boolean) => SECTIONS.map(x => ({
    ...x, extra: fits(extraText(x)),
    groups: x.groups.map(g => ({ ...g, items: g.items.filter(i => fits(itemText(i, g.title))) })).filter(g => g.items.length),
  })).filter(x => x.groups.length || x.extra)
  const exact = that(text => text.includes(q))
  if (exact.length) return exact
  const words = q.split(/\s+/)
  const all = that(text => words.every(w => text.includes(w)))
  if (all.length) return all
  const texts = SECTIONS.flatMap(x => [extraText(x), ...x.groups.flatMap(g => g.items.map(i => itemText(i, g.title)))])
  const known = wordsOf(texts)
  const any = words.map(w => [w, ...insteadOf(w, known, x => texts.some(text => text.includes(x)))])
  return that(text => any.every(group => group.some(w => text.includes(w))))
}
