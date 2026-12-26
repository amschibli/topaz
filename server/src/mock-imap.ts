/** A made-up mailbox, for tests and development. It knows just enough of IMAP to be read. */
import { createServer, type Socket } from 'node:net'
import type { AddressInfo } from 'node:net'

export class MockImap {
  readonly username = 'anna@mail.example'
  readonly password = 'mail-password'
  folders = new Map<string, { validity: number; next: number; mails: Map<number, Buffer> }>([['INBOX', { validity: 1, next: 1, mails: new Map() }], ['Topaz', { validity: 7, next: 1, mails: new Map() }]])
  /** Every command, without its number. */
  asked: string[] = []
  #sockets = new Set<Socket>()
  #server = createServer(s => this.#talk(s))
  get port() { return (this.#server.address() as AddressInfo).port }
  get address() { return `imap://127.0.0.1:${this.port}` }
  listen(port = 0) { return new Promise<void>(done => this.#server.listen(port, '127.0.0.1', done)) }
  close() { return new Promise<void>(done => { this.#server.close(() => done()); for (const s of this.#sockets) s.destroy() }) }

  /** A mail as text, with a real line end after each line. */
  put(folder: string, mail: string) {
    const f = this.folders.get(folder)!
    f.mails.set(f.next, Buffer.from(mail.replace(/\r?\n/g, '\r\n')))
    return f.next++
  }

  #talk(s: Socket) {
    this.#sockets.add(s)
    s.on('close', () => this.#sockets.delete(s)).on('error', () => {})
    let rest = ''
    let logged = false
    let open: { validity: number; next: number; mails: Map<number, Buffer> } | null = null
    const say = (line: string) => s.write(line + '\r\n')
    const bare = (v: string) => v.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')
    say('* OK Made-up mailbox')
    s.on('data', d => {
      rest += d.toString('latin1')
      for (;;) {
        const at = rest.indexOf('\r\n')
        if (at < 0) return
        // A name or password that is sent on a line of its own.
        const literal = /\{(\d+)(\+?)\}$/.exec(rest.slice(0, at))
        if (literal) {
          const from = at + 2
          const size = Number(literal[1])
          if (rest.length < from + size) { if (!literal[2] && rest.length === from) say('+ go on'); return }
          rest = `${rest.slice(0, literal.index)}"${rest.slice(from, from + size)}"${rest.slice(from + size)}`
          continue
        }
        const line = rest.slice(0, at)
        rest = rest.slice(at + 2)
        const [, tag = '*', command = '', args = ''] = /^(\S+) (UID \S+|\S+) ?(.*)$/.exec(line) ?? []
        const what = command.toUpperCase()
        this.asked.push(what === 'LOGIN' ? 'LOGIN' : `${what} ${args}`.trim())
        const ok = (text = 'done') => say(`${tag} OK ${text}`)
        const no = (text: string) => say(`${tag} NO ${text}`)
        const word = /"(?:[^"\\]|\\.)*"|[^\s()]+/g
        if (what === 'CAPABILITY') { say('* CAPABILITY IMAP4rev1 UIDPLUS'); ok() }
        else if (what === 'LOGIN') {
          const [user = '', pass = ''] = (args.match(word) ?? []).map(bare)
          logged = user === this.username && pass === this.password
          if (logged) ok(); else no('[AUTHENTICATIONFAILED] Wrong user name or password')
        } else if (what === 'LOGOUT') { say('* BYE'); ok(); s.end() }
        else if (what === 'NOOP' || what === 'ID') ok()
        else if (!logged) no('Log in first')
        else if (what === 'LIST' || what === 'LSUB') { if (!/""$/.test(args)) for (const name of this.folders.keys()) say(`* ${what} (\\HasNoChildren) "/" "${name}"`); else say(`* ${what} (\\Noselect) "/" ""`); ok() }
        else if (what === 'STATUS') {
          const name = bare(args.match(word)![0]!)
          const f = this.folders.get(name)
          if (!f) { no('[NONEXISTENT] No such folder'); continue }
          say(`* STATUS "${name}" (MESSAGES ${f.mails.size} UIDNEXT ${f.next} UIDVALIDITY ${f.validity})`)
          ok()
        } else if (what === 'SELECT' || what === 'EXAMINE') {
          open = this.folders.get(bare(args.match(word)![0]!)) ?? null
          if (!open) { no('[NONEXISTENT] No such folder'); continue }
          for (const l of ['* FLAGS (\\Seen)', `* ${open.mails.size} EXISTS`, `* OK [UIDVALIDITY ${open.validity}] ok`, `* OK [UIDNEXT ${open.next}] ok`]) say(l)
          ok(what === 'EXAMINE' ? '[READ-ONLY] done' : '[READ-WRITE] done')
        } else if (what === 'UID SEARCH' && open) {
          const from = Number(/(\d+):\*/.exec(args)?.[1] ?? 1)
          const all = [...open.mails.keys()]
          const hits = all.filter(u => u >= from)
          // As the standard wants it: the star is the last mail, even if it is an older one.
          say('* SEARCH ' + (hits.length ? hits : all.slice(-1)).join(' '))
          ok()
        } else if (what === 'UID FETCH' && open) {
          const uid = Number(/^\d+/.exec(args)?.[0])
          const mail = open.mails.get(uid)
          if (mail) {
            const seq = [...open.mails.keys()].indexOf(uid) + 1
            const part = /BODY(?:\.PEEK)?\[\](?:<(\d+)\.(\d+)>)?/i.exec(args)
            const body = part?.[2] ? mail.subarray(Number(part[1]), Number(part[1]) + Number(part[2])) : mail
            s.write(`* ${seq} FETCH (UID ${uid}${/RFC822\.SIZE/i.test(args) ? ` RFC822.SIZE ${mail.length}` : ''}`)
            if (part) { s.write(` BODY[]${part[1] ? `<${part[1]}>` : ''} {${body.length}}\r\n`); s.write(body) }
            say(')')
          }
          ok()
        } else say(`${tag} BAD Unknown command`)
      }
    })
  }
}
