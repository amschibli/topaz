/**
 * Gives an account a new password, for someone who has forgotten theirs. Whoever can run this on the server owns it anyway.
 *   node server/src/password.ts [username]
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

process.removeAllListeners('warning')
const { makePassword, Store } = await import('./store.ts')

const dataDir = process.env.TOPAZ_DATA ?? join(import.meta.dirname, '../../data')
const stop = (message: string): never => { console.error(message); process.exit(1) }
// Without this, a wrong folder would get a new, empty database.
if (!existsSync(join(dataDir, 'topaz.db'))) stop(`There is no database of Topaz in ${dataDir}. Set TOPAZ_DATA to the folder with the data.`)
const store = new Store(dataDir)
const users = store.users()
const wanted = process.argv[2]
const names = users.map(u => u.username).join(', ')
if (!users.length) stop('There are no accounts yet. Open Topaz to create the first one.')
if (!wanted && users.length > 1) stop(`Say for which account, for example: node server/src/password.ts ${users[0]!.username}\nAccounts: ${names}`)
const user = wanted ? users.find(u => u.username.toLowerCase() === wanted.toLowerCase()) : users[0]
if (!user) stop(`There is no account "${wanted}". Accounts: ${names}`)
const password = makePassword()
await store.setPassword(user!.id, password)
store.endSessions(user!.id)
store.close()
console.log(`New password for ${user!.username}: ${password}\nAll devices of this account are logged out. Choose a password of your own in Settings, Account.`)
