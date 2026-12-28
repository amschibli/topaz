// Puts the page of Topaz (web/dist), the server and what connects them into one folder, for "cap sync".
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { build } from 'vite'
import { replaceNode } from './replace.mjs'

const here = import.meta.dirname
const www = here + '/www'
rmSync(www, { recursive: true, force: true })
// The compressed copies and the service worker are only for a server in a network.
cpSync(here + '/../web/dist', www, { recursive: true, filter: f => !/\.(?:br|gz)$|\/(?:sw\.js|topaz\.sh|manifest\.webmanifest)$/.test(f) })

const common = { root: here, configFile: false, logLevel: 'warn', publicDir: false }
const one = (entry, name, format) => ({ outDir: www, emptyOutDir: false, target: 'es2022', minify: true, assetsInlineLimit: 0, lib: { entry, formats: [format], name: 'topaz', fileName: () => name }, rolldownOptions: { output: { codeSplitting: false, assetFileNames: '[name][extname]' } } })
await build({ ...common, build: one('src/page.ts', 'topaz-app.js', 'iife') })
// The database program is a file of its own (server.ts). Vite would also write it into the script.
const once = { name: 'topaz-once', enforce: 'pre', transform: (code, id) => (id.includes('sqlite-wasm') ? { code: code.replaceAll(/new URL\("sqlite3\.wasm", import\.meta\.url\)/g, 'new URL("/sqlite3.wasm", location.href)'), map: null } : null) }
await build({ ...common, plugins: [once, replaceNode()], build: one('src/server.ts', 'topaz-server.js', 'es') })
const wasm = createRequire(import.meta.url).resolve('@sqlite.org/sqlite-wasm/sqlite3.wasm')
cpSync(wasm, www + '/sqlite3.wasm')

// Shown instead of the app if the part of Android that shows pages is too old for it.
writeFileSync(www + '/old.html', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Topaz</title>
<body style="font:18px/1.5 sans-serif;margin:15vh auto;padding:0 24px;max-width:30em"><h1>Topaz</h1>
<p>Please update “Android System WebView” and “Chrome” in the Play Store. Topaz needs a newer version. Your notes are still on the device.</p>
<p>Bitte aktualisiere «Android System WebView» und «Chrome» im Play Store. Topaz braucht eine neuere Version. Deine Notizen sind weiterhin auf dem Gerät.</p>`)

const html = readFileSync(www + '/index.html', 'utf8')
// The same rules as those of the server (server/src/app.ts), which sends no pages here. Nothing may be loaded from elsewhere.
const rules = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'"
const first = html.replace(/<link rel="manifest"[^>]*>\s*/, '').replace('<meta charset="utf-8" />', `$&\n    <meta http-equiv="Content-Security-Policy" content="${rules}" />\n    <script src="/topaz-app.js"></script>`)
if (!first.includes('/topaz-app.js')) throw new Error('index.html looks different than expected')
writeFileSync(www + '/index.html', first)
