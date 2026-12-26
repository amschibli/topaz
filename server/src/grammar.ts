/** Grammar and style, checked by a LanguageTool server of the user. */
import { ask, OutsideError, outsideUrl, parsed } from './outside.ts'

const NAME = 'The grammar server'
/** Text that is checked, or signs that are not, with what they stand for. */
export type Piece = { text: string } | { markup: string; interpretAs?: string }
export interface Problem { from: number; to: number; message: string; short: string; rule: string; kind: 'spelling' | 'grammar' | 'style'; instead: string[] }

/** The address up to /v2, however much of it the user has typed. */
export function grammarHome(typed: string, only?: string[]): string {
  const u = outsideUrl(typed.trim(), only)
  // They do not allow automatic requests, and the notes would leave the house.
  if (/(^|\.)languagetool(plus)?\.(org|com)$/i.test(u.hostname)) throw new OutsideError('The public servers of LanguageTool do not allow programs that check while you write. Run your own one')
  return u.origin + u.pathname.replace(/\/+$/, '').replace(/\/v2(?:\/[a-z]*)?$/, '')
}

const CODE = /^[a-z]{2,3}(-[A-Za-z]{2,10}){0,2}$/
const codes = (v: unknown) => (Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && CODE.test(c)).slice(0, 10) : [])
export function checkPieces(v: unknown): Piece[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 5000) return null
  let size = 0
  const out: Piece[] = []
  for (const p of v as Record<string, unknown>[]) {
    if (typeof p?.text === 'string') { size += p.text.length; out.push({ text: p.text }) }
    else if (typeof p?.markup === 'string') { size += p.markup.length; out.push({ markup: p.markup, ...(typeof p.interpretAs === 'string' && { interpretAs: p.interpretAs.slice(0, 20) }) }) }
    else return null
  }
  return size <= 40_000 ? out : null
}

interface Answer { language?: { code?: string; detectedLanguage?: { code?: string } }; matches?: { message?: string; shortMessage?: string; offset?: number; length?: number; replacements?: { value?: string }[]; rule?: { id?: string; issueType?: string; category?: { id?: string } } }[] }
export async function checkGrammar(home: string, pieces: Piece[], { language, variants, picky, mother }: { language: unknown; variants: unknown; picky: unknown; mother: unknown }): Promise<{ language: string; problems: Problem[] }> {
  const code = typeof language === 'string' && CODE.test(language) ? language : 'auto'
  const body = new URLSearchParams({ data: JSON.stringify({ annotation: pieces }), language: code, level: picky === true ? 'picky' : 'default' })
  const preferred = codes(variants)
  if (code === 'auto' && preferred.length) body.set('preferredVariants', preferred.join(','))
  if (codes([mother]).length) body.set('motherTongue', mother as string)
  const { status, text } = await ask(NAME, home + '/v2/check', { method: 'POST', body, headers: { Accept: 'application/json' } }, { timeout: 30_000 })
  if (status === 413) throw new OutsideError('This text is too long for the grammar server')
  if (status === 429) throw new OutsideError('The grammar server has too much to do')
  if (status !== 200) throw new OutsideError(`${NAME} answered with error ${status}`)
  const a = parsed(NAME, text) as Answer | null
  if (!a || !Array.isArray(a.matches)) throw new OutsideError(`${NAME} did not answer as expected. Check the address`)
  return {
    language: a.language?.code ?? code,
    problems: a.matches.slice(0, 1000).flatMap((m): Problem[] => {
      if (!Number.isInteger(m.offset) || !Number.isInteger(m.length) || m.length! <= 0) return []
      const type = m.rule?.issueType ?? ''
      return [{
        from: m.offset!, to: m.offset! + m.length!, message: String(m.message ?? '').slice(0, 1000), short: String(m.shortMessage ?? '').slice(0, 200), rule: String(m.rule?.id ?? '').slice(0, 200),
        kind: type === 'misspelling' ? 'spelling' : ['style', 'locale-violation', 'register', 'typographical', 'whitespace'].includes(type) || ['STYLE', 'REDUNDANCY', 'TYPOGRAPHY'].includes(m.rule?.category?.id ?? '') ? 'style' : 'grammar',
        instead: (m.replacements ?? []).slice(0, 8).flatMap(r => (typeof r.value === 'string' ? [r.value.slice(0, 200)] : [])),
      }]
    }),
  }
}
/** What runs at this address, for the settings. */
export async function lookAtGrammar(home: string): Promise<number> {
  const { problems } = await checkGrammar(home, [{ text: 'This are a test.' }], { language: 'en-US', variants: [], picky: false, mother: null })
  if (!problems.length) throw new OutsideError(`${NAME} did not answer as expected. Check the address`)
  const { status, text } = await ask(NAME, home + '/v2/languages')
  const list = status === 200 ? parsed(NAME, text) : null
  return [...new Set((Array.isArray(list) ? list as { code?: string }[] : []).map(l => String(l.code ?? '')).filter(Boolean))].length
}
