/** Finds text that looks like a password, key or token. It can be wrong both ways. */
export interface Secret { from: number; to: number }

/** The secret itself is the group "s", or everything. */
const KNOWN: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----(?:[\s\S]{0,20000}?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|(?:\r?\n[ \t>]*[A-Za-z0-9+/=]{16,})*)/dg,
  // Tokens of Topaz, GitHub, GitLab, Slack, npm, AWS, Google, Stripe, and AI services.
  /\b(?:(?:tpz|sam)_[\w-]{43}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|glpat-[\w-]{20,}|xox[abeprs]-[\w-]{10,}|npm_[A-Za-z0-9]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{35}|[sr]k_live_[A-Za-z0-9]{16,}|sk-[\w-]{20,})(?![\w-])/dg,
  // JSON web tokens, and hashes as in /etc/shadow and .htpasswd.
  /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/dg,
  /\$(?:1|2[aby]|5|6|y|apr1)\$[./A-Za-z0-9$=]{20,}/dg,
  /\bBearer\s+(?<bearer>(?<s>[\w.~+/-]{16,}=*))/dgi,
  /\bBasic\s+(?<basic>(?<s>[A-Za-z0-9+/]{12,}={0,2}))/dgi,
  /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@]{1,100}:(?<s>[^\s/@]{3,200})@/dgi,
  /\bcurl\b[^\n]{0,300}?\s(?:-u|--user)[ =]?["']?[^\s:"']{1,100}:(?<s>[^\s"']{3,200})/dg,
  /\bsshpass\s+-p\s*["']?(?<s>[^\s"']{3,200})/dg,
]
/** "password: …", "DB_PASSWORD=…", "| Password | … |" and similar. */
const NAME = String.raw`(?:^|[^A-Za-z0-9])[\w.-]{0,40}?(?:password|passwd|passwort|kennwort|passphrase|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|preshared[_-]?key)["'\x60*]{0,3}[ \t]{0,4}(?<sign>=|\||:(?!:))[*]{0,2}[ \t]{0,4}[*]{0,2}`
const NAMED = [
  new RegExp(NAME + String.raw`(?<q>["'\x60])(?<s>(?:(?!\k<q>)[^\n]){4,300})\k<q>`, 'dgi'),
  new RegExp(NAME + String.raw`(?<s>[^\s"'\x60]\S{5,300})(?<rest>[^\n]{0,40})`, 'dgi'),
]

/** The patterns above are slow, and most notes have none of these words. */
const WORDS = /passw|kennwort|passphrase|pwd|secret|token|key/i
const SIGNS = /-----BEGIN|\b(?:tpz|sam)_|gh[pousr]_|github_pat_|glpat-|xox|npm_|AKIA|ASIA|AIza|k_live_|sk-|eyJ|\$\w{1,4}\$|Bearer|Basic\s+[A-Za-z0-9+/]{12}|:\/\/[^\s/:@]+:|curl|sshpass/i

/** Values that stand for something else: variables, examples, and words like "none". */
const HARMLESS = new RegExp([
  String.raw`\$(?:[A-Z_][A-Z0-9_]*|[a-z_]+)["')]*$|\$[{(]|\{\{|<[^>]*>|\[[[a-z]|%\w+%|\.\.\.|…|=|https?:|x{3,}|\*{3,}|!(?:vault|secret|ref|env|sub)|~?\/[\w./-]+$`,
  String.raw`(?:changeme|change[-_]|your[-_]?|deine?[-_]|example|beispiel)(?![a-z0-9])|(?:required|optional|none|null|undefined|true|false|pass(?:word|wort|wd)?|secret|token)$|(?:process|os|env|secrets?|vault|config|var)\.[a-z]`,
].map(x => `^(?:${x})`).join('|'), 'i')
function looksReal(value: string, sign: string, rest: string | undefined): boolean {
  if (HARMLESS.test(value)) return false
  // In quotes.
  if (rest === undefined) return !/\s/.test(value) || /\d/.test(value)
  // A call, not a value.
  if (sign === '=') return !/^[a-z_.]+\(/i.test(value)
  // Otherwise it is often just a sentence.
  return (/\d/.test(value) && /[a-z]/i.test(value)) || (/[a-z][A-Z]|[^\w.!?)-]/.test(value.slice(0, -1)) && !/^\s+[a-z]/i.test(rest))
}

/** "Basic" and "Bearer" are ordinary words as well. A login is "name:password" in Base64, and a token is not just a long word. */
function isLogin(g: Record<string, string | undefined>, before: string): boolean {
  if (/authorization["']?\s*[:=]\s*["']?$/i.test(before)) return true
  if (g.bearer) return !/^[A-Z]?[a-z]+(?:[-/.][A-Za-z]?[a-z]*)*$/.test(g.bearer)
  if (!g.basic) return true
  const packed = g.basic.replace(/=+$/, '')
  try { return /^[\x20-\x7e]+:[^\x00-\x1f]*$/.test(atob(packed.slice(0, packed.length - (packed.length % 4 === 1 ? 1 : 0)))) } catch { return false }
}

export function findSecrets(text: string): Secret[] {
  const found: Secret[] = []
  const add = (m: RegExpExecArray | RegExpMatchArray) => { const [from, to] = m.indices!.groups?.s ?? m.indices![0]!; found.push({ from, to }) }
  if (SIGNS.test(text)) for (const re of KNOWN) for (const m of text.matchAll(re)) if (!m.groups?.s || (!HARMLESS.test(m.groups.s) && isLogin(m.groups, text.slice(Math.max(0, m.index - 30), m.index)))) add(m)
  if (WORDS.test(text)) for (const re of NAMED) for (const m of text.matchAll(re)) if (looksReal(m.groups!.s!, m.groups!.sign!, m.groups!.rest)) add(m)
  found.sort((a, b) => a.from - b.from || b.to - a.to)
  const out: Secret[] = []
  for (const s of found) {
    const last = out.at(-1)
    if (last && s.from < last.to) last.to = Math.max(last.to, s.to)
    else out.push(s)
  }
  return out
}

const cache = new WeakMap<object, Secret[]>()
/** The same for a note, which is only looked through once. */
export function secretsOf(note: { text: string }): Secret[] {
  let s = cache.get(note)
  if (!s) cache.set(note, s = findSecrets(note.text))
  return s
}

export const HIDDEN = '[secret hidden]'
/** A part of the text without its secrets. One that is only partly inside is hidden, too. */
export function redact(text: string, from = 0, to = text.length): string {
  let out = ''
  let at = from
  for (const s of findSecrets(text)) {
    if (s.to <= from || s.from >= to) continue
    out += text.slice(at, Math.max(at, s.from)) + HIDDEN
    at = s.to
  }
  return at < to ? out + text.slice(at, to) : out
}
