import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'

/** Languages whose colors also work offline before they were first used. */
const CODE = /node_modules\/@codemirror\/(?:legacy-modes\/mode\/(?:shell|nginx|dockerfile|diff|properties|toml|powershell)\.|lang-(?:yaml|json|python|sql)\/)/
/** Writes dist/sw.js with the list of built files, and a version that changes with their content. */
function serviceWorker(): Plugin {
  let dist = ''
  let needed: string[] = []
  return {
    name: 'topaz-service-worker',
    apply: 'build',
    configResolved(c) { dist = join(c.root, c.build.outDir) },
    generateBundle(_options, bundle) {
      const chunks = new Map(Object.values(bundle).flatMap(c => (c.type === 'chunk' ? [[c.fileName, c] as const] : [])))
      const add = (file: string) => {
        if (needed.includes(file)) return
        needed.push(file)
        for (const f of chunks.get(file)?.imports ?? []) add(f)
      }
      // All of the app itself, so that it works offline from the first start on.
      const own = (m: string) => /\/web\/src\/(?!pdf\/)/.test(m)
      for (const c of chunks.values()) if (c.isEntry || Object.keys(c.modules).some(m => own(m) || (/node_modules\/katex\//.test(m) && !/mermaid/.test(m)) || CODE.test(m))) add(c.fileName)
    },
    closeBundle() {
      const source = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8')
      const hash = createHash('sha256').update(source)
      const files: string[] = []
      // Diagrams and the PDF viewer are as large as everything else together, so they are fetched later in the background.
      const later: string[] = []
      const wanted = new Set(needed)
      for (const f of readdirSync(dist, { recursive: true, withFileTypes: true })) {
        if (!f.isFile() || f.name === 'sw.js') continue
        const full = join(f.parentPath, f.name)
        const url = '/' + full.slice(dist.length + 1)
        // Character maps are only for some Asian PDFs, and are stored when first used.
        if (/\.(woff|ttf|sh|bcmap)$/.test(url)) continue
        // Only the system asks for these, when the app is installed.
        if (/^\/(app-(512|maskable|monochrome)|apple-touch-icon|favicon)\.(png|ico)$/.test(url)) continue
        if (url.endsWith('.mjs') || url.startsWith('/assets/pdf-') || (url.endsWith('.js') && !wanted.has(url.slice(1)))) { later.push(url); continue }
        files.push(url === '/index.html' ? '/' : url)
        hash.update(url).update(readFileSync(full))
      }
      writeFileSync(join(dist, 'sw.js'),
        `const VERSION = ${JSON.stringify(hash.digest('hex').slice(0, 12))}\nconst FILES = ${JSON.stringify(files.sort())}\nconst LATER = ${JSON.stringify(later.sort())}\n${source}`)
    },
  }
}

/** Puts a compressed copy next to each file, which the server sends instead. They are a third of the size. */
function compress(): Plugin {
  let dist = ''
  return {
    name: 'topaz-compress',
    apply: 'build',
    configResolved(c) { dist = join(c.root, c.build.outDir) },
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        for (const f of readdirSync(dist, { recursive: true, withFileTypes: true })) {
          if (!f.isFile() || !/\.(m?js|css|html|svg|webmanifest)$/.test(f.name)) continue
          const file = join(f.parentPath, f.name)
          const data = readFileSync(file)
          if (data.length < 1000) continue
          writeFileSync(file + '.br', brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }))
          writeFileSync(file + '.gz', gzipSync(data, { level: 9 }))
        }
      },
    },
  }
}

/** Fonts, letters of other scripts and decoders that only some PDF files need. web/src/pdf/open.ts asks for them. */
function pdfExtras(): Plugin {
  const lib = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist')), '..')
  const base = `assets/pdf-${(JSON.parse(readFileSync(join(lib, 'package.json'), 'utf8')) as { version: string }).version}/`
  // The security policy allows no WebAssembly, so only the decoders without it are of use.
  const files = ['cmaps', 'iccs', 'standard_fonts', 'wasm'].flatMap(dir => readdirSync(join(lib, dir)).filter(f => dir !== 'wasm' || /_nowasm_fallback\.js$|LICENSE/.test(f)).map(f => `${dir}/${f}`))
  return {
    name: 'topaz-pdf-extras',
    generateBundle() { for (const f of files) this.emitFile({ type: 'asset', fileName: base + f, source: readFileSync(join(lib, f)) }) },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files.find(f => req.url?.split('?')[0] === '/' + base + f)
        if (!file || !existsSync(join(lib, file))) return next()
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        res.end(readFileSync(join(lib, file)))
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), pdfExtras(), serviceWorker(), compress()],
  // The security policy forbids fonts inside the style sheet.
  build: { chunkSizeWarningLimit: 1000, assetsInlineLimit: 0 },
  server: {
    host: '0.0.0.0',
    port: 18000,
    strictPort: true,
    // Anyone in the network can ask for files. Only what the app is made of, not the settings of your servers or the test database.
    fs: { allow: ['src', 'public', 'index.html', '../shared', '../node_modules'] },
    // Hostnames your reverse proxy uses, comma separated. IP addresses always work.
    allowedHosts: process.env.DEV_ALLOWED_HOSTS?.split(',') ?? [],
    proxy: { '/api': 'http://127.0.0.1:18002' },
  },
})
