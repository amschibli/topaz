import { defineConfig } from 'vitest/config'
import { replaceNode } from './replace.mjs'

/** What only a server in a network has. The app cannot do these things yet, or never will. */
const NOT_HERE = ['claudeCode', 'fullMode', 'backup', 'calendarLinks', 'deploy', 'mail', 'passkeys', 'proxy', 'reminders', 'restore', 'update', 'updateScript', 'security', 'desktop', 'age', 'offsite']
/** Single tests that look into the database file with Node, or need a network. What they check is in android/test, too, where it matters. */
const WITH_NODE = [
  'limits login attempts', 'tells the other devices at once', 'knows devices that logged in before there was a list', 'keeps them encrypted and only hands out what is new',
  'removes everything when turned off, and stores texts encrypted', 'lists what is assigned in all accounts', 'keeps the secret to itself and to its server',
  'understands the part of Topaz that uses other servers',
  'is part of the backup, and still there after another choice and a restart',
  'goes on without names that are no valid UTF-8', 'leaves the rights of a file as they are', 'puts the notes of a removed account aside', 'gives a new password on the server',
]
/** The tests of the server, with the replacements under it, and the app's own ones. */
export default defineConfig({
  root: import.meta.dirname + '/..',
  plugins: [replaceNode()],
  test: {
    include: ['android/test/*.test.ts', 'server/test/*.test.ts'], exclude: NOT_HERE.map(n => `server/test/${n}.test.ts`),
    testNamePattern: new RegExp(`^(?!.*(?:${WITH_NODE.join('|')}))`),
    setupFiles: [import.meta.dirname + '/test/setup.ts'], testTimeout: 30_000,
  },
})
