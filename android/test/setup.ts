import { mkdirSync } from 'node:fs'
import sqlite3 from '@sqlite.org/sqlite-wasm'
import { useDisk } from '../src/node/disk.ts'
import { onFolder } from '../src/node/small.ts'
import { useSqlite } from '../src/node/sqlite.ts'
import { afterAll } from 'vitest'
import { javaDisk } from './javaDisk.ts'
import { nodeDisk } from './nodeDisk.ts'

useSqlite(await sqlite3())
// With TOPAZ_DISK=java, the tests of the server use the Java code of the app for the files.
if (process.env.TOPAZ_DISK === 'java') {
  const java = javaDisk()
  useDisk(java.disk)
  afterAll(java.stop)
} else useDisk(nodeDisk)
onFolder.also = path => { if (path.includes('/files/') || path.includes('topaz-folder')) mkdirSync(path, { recursive: true }) }
