/** Issues and pull requests that are assigned to the user, from GitHub, GitLab and Forgejo or Gitea. They are only read. */
import { ask, OutsideError, outsideUrl, parsed } from './outside.ts'

export const SERVICES = ['github', 'gitlab', 'forgejo'] as const
export type Service = typeof SERVICES[number]
export interface IssueAccount { service: Service; name: string; url: string; token: string }
export interface Issue { id: string; title: string; repo: string; number: number; url: string; due: string | null; updated: string; labels: string[]; pull: boolean }

const DEFAULT: Record<Service, string> = { github: 'https://github.com', gitlab: 'https://gitlab.com', forgejo: '' }
/** The address of the website, however the user has typed it. */
export function issueHome(service: Service, typed: string, only?: string[]): string {
  const wanted = typed.trim() || DEFAULT[service]
  if (!wanted) throw new OutsideError('The address is missing')
  const u = outsideUrl(wanted, only)
  if (u.hostname === 'api.github.com') u.hostname = 'github.com'
  return u.origin + u.pathname.replace(/\/api\/v\d\/?$/, '').replace(/\/+$/, '')
}

const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)
const web = (v: unknown) => { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol) ? u.href : null } catch { return null } }
type Raw = Record<string, unknown>
const names = (v: unknown) => (Array.isArray(v) ? v.map(l => (typeof l === 'string' ? l : String((l as Raw | null)?.name ?? ''))).filter(Boolean).slice(0, 12).map(l => l.slice(0, 60)) : [])
function issueOf(r: Raw, more: { repo: unknown; number: unknown; url: unknown; due: unknown; pull: boolean }): Issue[] {
  const url = web(more.url)
  if (!url || typeof r.title !== 'string') return []
  return [{ id: url, title: r.title.slice(0, 500), repo: String(more.repo ?? '').slice(0, 200), number: Number(more.number) || 0, url, due: day(more.due), updated: String(r.updated_at ?? ''), labels: names(r.labels), pull: more.pull }]
}

export async function assignedIssues({ service, name, url, token }: IssueAccount): Promise<Issue[]> {
  const get = async (path: string, headers: Record<string, string>): Promise<Raw[]> => {
    const { status, text } = await ask(name, path, { headers: { 'User-Agent': 'Topaz', ...headers } })
    if (status === 401 || status === 403) throw new OutsideError(`${name} refused the token`)
    if (status !== 200) throw new OutsideError(`${name} answered with error ${status}`)
    const list = parsed(name, text)
    if (!Array.isArray(list)) throw new OutsideError(`${name} did not answer as expected. Check the address`)
    return list as Raw[]
  }
  if (service === 'github') {
    const api = new URL(url).hostname === 'github.com' ? 'https://api.github.com' : url + '/api/v3'
    const list = await get(api + '/issues?filter=assigned&state=open&sort=updated&per_page=100', { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' })
    return list.flatMap(r => issueOf(r, { repo: (r.repository as Raw | null)?.full_name, number: r.number, url: r.html_url, due: (r.milestone as Raw | null)?.due_on, pull: !!r.pull_request }))
  }
  if (service === 'gitlab') {
    const headers = { 'PRIVATE-TOKEN': token }
    const [issues, merges] = await Promise.all(['issues', 'merge_requests'].map(what => get(`${url}/api/v4/${what}?scope=assigned_to_me&state=opened&order_by=updated_at&per_page=100`, headers)))
    const of = (pull: boolean) => (r: Raw) => issueOf(r, { repo: String((r.references as Raw | null)?.full ?? '').replace(/[#!]\d+$/, ''), number: r.iid, url: r.web_url, due: r.due_date ?? (r.milestone as Raw | null)?.due_date, pull })
    return [...issues!.flatMap(of(false)), ...merges!.flatMap(of(true))]
  }
  const list = await get(url + '/api/v1/repos/issues/search?assigned=true&state=open&limit=50', { Authorization: 'token ' + token })
  return list.flatMap(r => issueOf(r, { repo: (r.repository as Raw | null)?.full_name, number: r.number, url: r.html_url, due: r.due_date ?? (r.milestone as Raw | null)?.due_on, pull: !!r.pull_request }))
}
