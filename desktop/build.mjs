// Puts the program and the server with all its packages into one file, for electron-builder and for "npm start".
import { copyFileSync } from 'node:fs'
import { build } from 'vite'

const here = import.meta.dirname
await build({
  root: here, configFile: false, logLevel: 'warn',
  ssr: { noExternal: true, external: ['electron'], target: 'node' },
  build: { ssr: 'main.ts', outDir: 'dist', emptyOutDir: true, target: 'node24', minify: false, rolldownOptions: { output: { entryFileNames: 'main.mjs', codeSplitting: false } } },
})
for (const f of ['preload.cjs', 'ask.cjs', 'ask.html']) copyFileSync(here + '/' + f, here + '/dist/' + f)
for (const f of ['next', 'mono']) copyFileSync(`${here}/../node_modules/@fontsource-variable/atkinson-hyperlegible-${f}/files/atkinson-hyperlegible-${f}-latin-wght-normal.woff2`, `${here}/dist/${f}.woff2`)
copyFileSync(here + '/../web/public/app-512.png', here + '/dist/icon.png')
