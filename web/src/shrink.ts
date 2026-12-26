/** Photos of a phone have several megabytes and far more pixels than a page of text needs. */

/** The size that fits into `max` pixels on the longer side. Null if it fits already. */
export function fit(width: number, height: number, max: number): { width: number; height: number } | null {
  const by = max / Math.max(width, height)
  return by >= 1 ? null : { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) }
}
const HEIC = /\.hei[cf]$/i
/** Screenshots and drawings are no photos. They would get blurred edges and hardly become smaller. */
export const isPhoto = (f: Pick<File, 'name' | 'type'>) => /^image\/(jpeg|hei[cf])$/.test(f.type) || /\.jpe?g$/i.test(f.name) || HEIC.test(f.name)
/** Not worth another loss of quality. */
const SMALL = 400_000

/** A smaller copy of a photo, or the file itself if it is no photo, small enough already or cannot be read here. `max` in pixels, 0 for never. */
export async function shrink(file: File, max: number): Promise<File> {
  // Only few browsers can show the photos of an iPhone, so these always become JPEG where that is possible.
  const heic = HEIC.test(file.name) || /^image\/hei[cf]$/.test(file.type)
  if (!max || !isPhoto(file) || (!heic && file.size < SMALL)) return file
  let picture: ImageBitmap
  try { picture = await createImageBitmap(file) } catch { return file }
  try {
    const smaller = fit(picture.width, picture.height, max)
    if (!smaller && !heic) return file
    const canvas = Object.assign(document.createElement('canvas'), smaller ?? { width: picture.width, height: picture.height })
    const c = canvas.getContext('2d')
    if (!c) return file
    c.imageSmoothingQuality = 'high'
    c.drawImage(picture, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.85))
    // Frees the memory at once. A phone does not have much of it.
    canvas.width = canvas.height = 0
    if (!blob || (!heic && blob.size > file.size * 0.9)) return file
    return new File([blob], file.name.replace(HEIC, '.jpg'), { type: 'image/jpeg', lastModified: file.lastModified })
  } finally { picture.close() }
}
