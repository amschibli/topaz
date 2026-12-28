import type { Picture } from './word.ts'

const RIGHT = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif' } as const

/** Draws a picture anew, for formats that Word does not know. Sharp enough for paper. */
async function redrawn(img: HTMLImageElement, width: number, height: number): Promise<Uint8Array> {
  const scale = Math.min(2, 4000 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'))
  if (!blob) throw new Error('no picture')
  return new Uint8Array(await blob.arrayBuffer())
}
async function fromSvg(svg: SVGSVGElement): Promise<Picture> {
  const box = svg.getBoundingClientRect()
  const view = svg.viewBox.baseVal
  const [width, height] = [Math.round(box.width || view?.width || 600), Math.round(box.height || view?.height || 400)]
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  copy.style.maxWidth = 'none'
  const img = new Image()
  // From a data address, the browser lets a canvas be read again.
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
  await img.decode()
  return { data: await redrawn(img, width, height), type: 'png', width, height }
}

/** All pictures and diagrams of a finished book. Also says how many could not be read. */
export async function picturesOf(root: HTMLElement): Promise<{ pictures: Map<Element, Picture>; failed: number }> {
  const pictures = new Map<Element, Picture>()
  const known = new Map<string, Picture>()
  let failed = 0
  for (const img of root.querySelectorAll('img')) {
    try {
      if (!img.naturalWidth) throw new Error('not loaded')
      const width = Number(img.getAttribute('width')) || img.naturalWidth
      const size = { width, height: width * img.naturalHeight / img.naturalWidth }
      let p = known.get(img.src)
      if (!p) {
        const blob = await (await fetch(img.src)).blob()
        const type = RIGHT[blob.type as keyof typeof RIGHT]
        p = type ? { data: new Uint8Array(await blob.arrayBuffer()), type, ...size } : { data: await redrawn(img, img.naturalWidth, img.naturalHeight), type: 'png', ...size }
        known.set(img.src, p)
      }
      pictures.set(img, { ...p, ...size })
    } catch { failed++ }
  }
  for (const el of root.querySelectorAll('.diagram')) {
    const svg = el.querySelector('svg')
    if (svg) try { pictures.set(el, await fromSvg(svg)) } catch { failed++ }
  }
  return { pictures, failed }
}
