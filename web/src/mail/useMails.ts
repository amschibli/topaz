import { useCallback, useEffect, useRef } from 'react'
import { api, ApiError } from '../api.ts'
import { t, translateMessage } from '../i18n.ts'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import type { Notice } from '../workspace/desk.ts'
import { errorText } from '../workspace/desk.ts'
import type { Mail } from './mail.ts'

/** Sent to the window when a mailbox was added or removed, or to look at once. */
export const MAILS_CHANGED = 'topaz-mails'
const OFTEN = 5 * 60_000
/** For the settings: what went wrong the last time. */
export const mailStatus: { failed: string[] } = { failed: [] }

/** Mails that are in the notes, but the server could not be told. */
const untold = new Set<string>()

interface Tools {
  folder: string
  addTasks: (lines: string[]) => Promise<string>
  /** Puts files next to the note and links to them at its end. */
  addFiles: (files: File[], note: string) => Promise<string>
  setNotice: (n: Notice) => void
  open: (path: string) => void
}
/** Fetches new mails right after a sync, one device at a time, and puts them into the notes. */
export function useMails(vault: Vault, on: boolean, tools: Tools) {
  const now = useRef(tools)
  useEffect(() => { now.current = tools })
  const state = useRef({ busy: false, off: false, last: 0 })
  const take = useCallback(async (m: Mail): Promise<{ path: string; problem: string }> => {
    const { subjectOf, pathOf, noteOf, taskOf } = await import('./mail.ts')
    const { title, as } = subjectOf(m)
    const name = title || t`Mail without a subject`
    const at = m.date ? new Date(m.date) : new Date()
    // Everything is here before the note is made, so it is never half there.
    const files = await Promise.all(m.files.map(async (f, n) => new File([await api.mailFile(m.account, m.uid, n)], f.name, { type: f.type })))
    let text = m.text ?? ''
    if (!text && m.html) {
      const doc = new DOMParser().parseFromString(m.html, 'text/html')
      for (const el of doc.querySelectorAll('img, picture, video, audio, svg, style, head')) el.remove()
      const { convert } = await import('../clip/convert.ts')
      text = convert({ url: 'https://mail.invalid/', title: '', html: '', selection: doc.body.innerHTML }, true).markdown
    }
    const path = pathOf(now.current.folder, name, at, vault.notes.keys())
    vault.create(path, noteOf(m, text, at, t`This mail is very large, so only its beginning is here.`))
    // From here on it must not come again, even if something below goes wrong.
    const id = `${m.account}/${m.uid}`
    untold.add(id)
    await api.mailDone(m.account, m.uid).then(() => untold.delete(id), () => { /* told with the next look */ })
    const problem = files.length ? await now.current.addFiles(files, path).catch(errorText) : ''
    if (as === 'task') await now.current.addTasks([taskOf(name, `${path.replace(/\.md$/, '')}|${t`Mail`}`)])
    return { path, problem }
  }, [vault])
  const run = useCallback(async (force = false) => {
    const s = state.current
    if (s.busy || (!force && (s.off || Date.now() - s.last < OFTEN))) return
    s.busy = true
    s.last = Date.now()
    try {
      const got: { path: string; problem: string }[] = []
      const problems = new Set<string>()
      // A few at a time, until there are no more.
      for (let round = 0; round < 50; round++) {
        const { accounts, mails, failed } = await api.mails(force && !round)
        s.off = !accounts
        const told = failed.map(f => `${f.name}: ${translateMessage(f.error)}`)
        mailStatus.failed = [...told, ...problems]
        for (const m of mails) {
          if (untold.has(`${m.account}/${m.uid}`)) { await api.mailDone(m.account, m.uid); untold.delete(`${m.account}/${m.uid}`) } else {
            // One that does not work must not hold up the others.
            try { got.push(await take(m)) } catch (e) {
              if (e instanceof ApiError && (e.status === 0 || e.status === 401)) throw e
              problems.add(`${m.subject || t`Mail without a subject`}: ${errorText(e)}`)
              mailStatus.failed = [...told, ...problems]
            }
          }
        }
        if (!mails.length) break
      }
      const problem = got.find(g => g.problem)?.problem
      const last = got.at(-1)
      if (last) now.current.setNotice({ text: problem || (got.length === 1 ? t`A mail is in your notes now: “${nameOf(last.path)}”.` : t`${got.length} mails are in your notes now.`), action: { label: t`Open`, run: () => now.current.open(last.path) } })
    } catch { /* offline, or the next look tries again */ } finally { s.busy = false }
  }, [take])
  useEffect(() => {
    if (!on) return
    let before = vault.state.kind
    if (before === 'synced') void run()
    const stop = vault.subscribe(() => { const kind = vault.state.kind; if (kind === 'synced' && before !== 'synced') void run(); before = kind })
    const changed = () => { void run(true) }
    window.addEventListener(MAILS_CHANGED, changed)
    return () => { stop(); window.removeEventListener(MAILS_CHANGED, changed) }
  }, [vault, run, on])
}
