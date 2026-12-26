/** Turns a recording into small WAV files, which every service for speech understands. */
export const RATE = 16_000

/** Sound as one channel. The browser does the decoding, so it knows every format that it can play. */
export async function decode(file: ArrayBuffer): Promise<Float32Array> {
  const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(file)
  const out = buffer.getChannelData(0)
  for (let c = 1; c < buffer.numberOfChannels; c++) { const more = buffer.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] = (out[i]! * c + more[i]!) / (c + 1) }
  return out
}

/** Cuts it into pieces, each time at the quietest place in the last seconds, so that no word is cut in half. */
export function pieces(sound: Float32Array, seconds = 300, search = 20): Float32Array[] {
  const out: Float32Array[] = []
  const step = RATE / 5
  let from = 0
  while (sound.length - from > seconds * RATE) {
    const end = from + seconds * RATE
    let best = end
    let least = Infinity
    for (let i = end - search * RATE; i + step <= end; i += step) {
      let sum = 0
      for (let k = i; k < i + step; k++) sum += Math.abs(sound[k]!)
      if (sum < least) { least = sum; best = i + step / 2 }
    }
    out.push(sound.subarray(from, best))
    from = best
  }
  if (sound.length > from) out.push(sound.subarray(from))
  return out
}

export function wav(sound: Float32Array): Blob {
  const v = new DataView(new ArrayBuffer(44 + sound.length * 2))
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); v.setUint32(4, 36 + sound.length * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, sound.length * 2, true)
  for (let i = 0; i < sound.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sound[i]!)) * 0x7fff, true)
  return new Blob([v.buffer], { type: 'audio/wav' })
}

/** Puts the text below the recording, folded, so that it does not fill the note. */
export function withTranscript(note: string, file: string, title: string, text: string): string {
  const eol = note.includes('\r\n') ? '\r\n' : '\n'
  const block = [`> [!quote]- ${title}`, ...text.trim().split(/\r?\n/).map(l => (l ? '> ' + l : '>'))]
  const lines = note.split(/\r?\n/)
  const at = lines.findIndex(l => l.includes(`[[${file}`) || l.includes(encodeURI(file)))
  if (at < 0) return note.trimEnd() + eol + eol + block.join(eol) + eol
  const rest = lines.slice(at + 1)
  return [...lines.slice(0, at + 1), '', ...block, ...(rest[0]?.trim() ? ['', ...rest] : rest)].join(eol)
}
