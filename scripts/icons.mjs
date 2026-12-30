// Draws the logo and makes all icons from it: node scripts/icons.mjs
// A topaz in an emerald cut, seen from above. Its table is a page with lines of text.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const out = fileURLToPath(new URL('../web/public/', import.meta.url))
const octagon = (x0, y0, x1, y1, c) => [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]]
const d = points => `M${points.map(p => p.join(' ')).join('L')}Z`
/** From the top one clockwise. The light comes from the upper left. */
const FACETS = ['#ffd772', '#f7b03a', '#e58a1c', '#b85a0c', '#cc6c12', '#e2861e', '#fbbd4a', '#ffe9ad']
const INK = '#8a4306'

function gem(outer, table, lines) {
  const a = octagon(...outer), b = octagon(...table)
  // The thin outline and the shape below close the gaps between two facets.
  const facets = a.map((p, i) => { const j = (i + 1) % 8; return `<path fill="${FACETS[i]}" stroke="${FACETS[i]}" stroke-width=".25" d="${d([p, a[j], b[j], b[i]])}"/>` })
  return `<defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff3cf"/><stop offset="1" stop-color="#ffc24d"/></linearGradient></defs><path fill="#f0a63a" d="${d(a)}"/>${facets.join('')}<path fill="url(#t)" d="${d(b)}"/>${lines}`
}
const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>\n`
const at = (body, scale, k = 32 - 32 * scale) => `<g transform="translate(${k} ${k}) scale(${scale})">${body}</g>`

const logo = gem([8, 2, 56, 62, 14], [17, 12.5, 47, 51.5, 9], `<path stroke="${INK}" stroke-width="4.2" stroke-linecap="round" d="M25 23.5h14M25 32h14M25 40.5h7"/>`)
// For the browser tab: every edge is on a whole pixel at 16, 32 and 48.
const small = gem([8, 0, 56, 64, 16], [16, 8, 48, 56, 10], `<path fill="${INK}" d="M20 20h24v4H20zM20 28h24v4H20zM20 36h16v4H20z"/>`)
// In one color, for the status bar of the phone and themed icons.
const plain = `<path fill="#fff" fill-rule="evenodd" d="${d(octagon(8, 2, 56, 62, 14))}M20 18h24v6H20zM20 29h24v6H20zM20 40h13v6H20z"/>`
const back = more => `<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#17544a"/><stop offset="1" stop-color="#0b2f29"/></linearGradient></defs><rect width="64" height="64" ${more}fill="url(#b)"/>`

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  async function png(body, size) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(body)}`)
    return page.screenshot({ omitBackground: true })
  }
  writeFileSync(out + 'logo.svg', svg(logo))
  writeFileSync(out + 'favicon.svg', svg(small))
  for (const [name, body, size] of [
    ['app-192.png', back('rx="14" ') + at(logo, 0.74), 192], ['app-512.png', back('rx="14" ') + at(logo, 0.74), 512],
    // Android and iOS cut these into their own shape.
    ['app-maskable.png', back('') + at(logo, 0.6), 512], ['apple-touch-icon.png', back('') + at(logo, 0.72), 180],
    ['app-monochrome.png', at(plain, 0.56), 512], ['badge.png', at(plain, 0.92), 96],
  ]) writeFileSync(out + name, await png(body, size))

  // An .ico is a list of PNG files with a short header.
  const sizes = [16, 32, 48]
  const images = []
  for (const size of sizes) images.push(await png(small, size))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let offset = head.length
  images.forEach((image, i) => {
    const o = 6 + 16 * i
    head.writeUInt8(sizes[i], o); head.writeUInt8(sizes[i], o + 1)
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(image.length, o + 8); head.writeUInt32LE(offset, o + 12)
    offset += image.length
  })
  writeFileSync(out + 'favicon.ico', Buffer.concat([head, ...images]))
} finally {
  await browser.close()
}
