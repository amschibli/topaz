/** Several people on one server. The first account looks after the others: it invites them, and helps if a password is forgotten. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Store, User } from './store.ts'

class Refused extends Error { statusCode: number; constructor(statusCode: number, message: string) { super(message); this.statusCode = statusCode } }
export const INVITE_DAYS = 7
const GONE = () => new Refused(404, 'This link is no longer valid')
type Body = Record<string, unknown> | null | undefined

export function accountRoutes(app: FastifyInstance, { store, locked, strict, confirmPassword, startSession, userOf }: {
  store: Store
  /** In the demo, everybody knows the password. */
  locked: boolean
  strict: object
  confirmPassword: (req: FastifyRequest<{ Body: Record<string, unknown> | undefined }>) => Promise<User>
  startSession: (req: FastifyRequest, reply: FastifyReply, user: User) => object
  userOf: (req: FastifyRequest) => User
}) {
  const mustManage = (user: User) => { if (locked || !store.isFirst(user.id)) throw new Refused(403, 'Only the first account can do this') }
  app.get('/api/users', async req => {
    const me = userOf(req)
    mustManage(me)
    return { users: store.users().map(u => ({ ...u, here: u.id === me.id })), invites: store.invites() }
  })
  /** A link for a new account, or for a new password of somebody who has one. A stolen login must not be enough for that. */
  app.post<{ Body: Record<string, unknown> | undefined }>('/api/invites', strict, async req => {
    mustManage(userOf(req))
    const me = await confirmPassword(req)
    const { user = null } = req.body ?? {}
    if (user !== null && (typeof user !== 'number' || user === me.id || !store.user(user))) throw new Refused(404, 'This account no longer exists')
    if (store.invites().length >= 100) throw new Refused(400, 'There are too many open invitations. Remove some first')
    return { secret: store.addInvite(user as number | null, Date.now() + INVITE_DAYS * 86_400_000) }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/invites', async req => {
    mustManage(userOf(req))
    store.removeInvite(Number(req.query.id) || 0)
    return { ok: true }
  })
  app.post<{ Body: Record<string, unknown> | undefined }>('/api/users/remove', strict, async req => {
    mustManage(userOf(req))
    const me = await confirmPassword(req)
    const { id } = req.body ?? {}
    if (typeof id !== 'number' || id === me.id || !store.user(id)) throw new Refused(404, 'This account no longer exists')
    return { kept: store.removeUser(id) }
  })

  // ---- For whoever has the link. The secret is in a header, because addresses end up in the logs of proxies. ----
  const secretOf = (req: FastifyRequest) => /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
  app.get('/api/invite', { config: { rateLimit: { max: 60, timeWindow: '5 minutes' } } }, async (req, reply) => {
    const invite = store.invite(secretOf(req))
    if (!invite) throw GONE()
    void reply.header('Cache-Control', 'no-store')
    return { username: invite.username }
  })
  app.post<{ Body: Body }>('/api/invite', strict, async (req, reply) => {
    const { username, password } = req.body ?? {}
    const secret = secretOf(req)
    const invite = store.invite(secret)
    if (!invite) throw GONE()
    if (typeof password !== 'string' || password.length < 10 || password.length > 500) throw new Refused(400, 'Use at least 10 characters for the password')
    const name = invite.username ?? (typeof username === 'string' ? username.trim() : '')
    if (!name || name.length > 60) throw new Refused(400, 'Username is missing or invalid')
    const user = await store.useInvite(secret, name, password)
    if (user === 'gone') throw GONE()
    if (user === 'taken') throw new Refused(409, 'This username is taken')
    return startSession(req, reply, user)
  })
}
