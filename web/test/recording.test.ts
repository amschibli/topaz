import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { mediaKind } from '../src/links.ts'
import { clock } from '../src/recording/RecordingBar.tsx'
import { Recorder, recordingName } from '../src/recording/recorder.ts'
import { pieces, RATE, wav, withTranscript } from '../src/recording/sound.ts'

describe('recordings', () => {
  it('get a name that Obsidian uses too, and are sound', () => {
    const d = new Date(2026, 11, 5, 9, 3, 7)
    expect(['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg'].map(m => recordingName(d, m))).toEqual(['Recording 20261205090307.m4a', 'Recording 20261205090307.webm', 'Recording 20261205090307.ogg'])
    expect(['a/Recording 20261205090307.webm', 'Recording 20261205090307 2.webm', 'Recording of a talk.webm'].map(mediaKind)).toEqual(['audio', 'audio', 'video'])
    expect([5, 65, 3725].map(clock)).toEqual(['0:05', '1:05', '1:02:05'])
  })
  it('are cut where it is quiet, and nothing gets lost', () => {
    const sound = new Float32Array(RATE * 130).fill(0.5)
    sound.fill(0, RATE * 52, RATE * 53)
    const parts = pieces(sound, 60, 20)
    expect(parts).toHaveLength(3)
    expect(parts[0]!.length / RATE).toBeGreaterThan(52)
    expect(parts[0]!.length / RATE).toBeLessThan(53)
    expect(parts.reduce((n, p) => n + p.length, 0)).toBe(sound.length)
    expect(Math.max(...parts.map(p => p.length))).toBeLessThanOrEqual(60 * RATE)
    expect(pieces(new Float32Array(0))).toEqual([])
  })
  it('become valid WAV files', async () => {
    const v = new DataView(await wav(new Float32Array([0, 1, -1, 2])).arrayBuffer())
    expect([v.byteLength, v.getUint32(4, true), v.getUint32(24, true), v.getUint16(22, true), v.getUint32(40, true)]).toEqual([52, 44, 16000, 1, 8])
    expect([44, 46, 48, 50].map(i => v.getInt16(i, true))).toEqual([0, 32767, -32767, 32767])
  })
  it('get their text below them, folded', () => {
    expect(withTranscript('# A\n![[Recording 1.m4a]]\nnext', 'Recording 1.m4a', 'Transcript', 'One.\n\nTwo.')).toBe('# A\n![[Recording 1.m4a]]\n\n> [!quote]- Transcript\n> One.\n>\n> Two.\n\nnext')
    expect(withTranscript('a\r\n![[x/Recording 1.m4a]]\r\n', 'x/Recording 1.m4a', 'T', 'One.')).toBe('a\r\n![[x/Recording 1.m4a]]\r\n\r\n> [!quote]- T\r\n> One.\r\n')
    expect(withTranscript('gone', 'x.m4a', 'T', 'One.')).toBe('gone\n\n> [!quote]- T\n> One.\n')
  })
})

it('an unfinished recording does not stay on the device after logging out', async () => {
  const left = async () => (await indexedDB.databases()).map(d => d.name)
  const r = new Recorder()
  expect(await r.unsaved('anna')).toBe(false)
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('topaz-recording', 1)
    open.onerror = () => reject(open.error!)
    open.onsuccess = () => {
      const tx = open.result.transaction(['info', 'sound'], 'readwrite')
      tx.objectStore('info').put({ mime: 'audio/webm', started: 1, seconds: 2, note: null, vault: 'anna' }, 'now')
      tx.objectStore('sound').add('sound')
      tx.oncomplete = () => { open.result.close(); resolve() }
    }
  })
  expect(await r.unsaved('anna')).toBe(true)
  expect(await r.unsaved('ben')).toBe(false)
  await r.erase('ben')
  expect(await r.unsaved('anna')).toBe(true)
  await r.erase('anna')
  expect(await left()).toEqual([])
})

it('a second window cannot take the place of a recording that is running or unfinished', async () => {
  const held = new Set<string>()
  const locks = {
    query: async () => ({ held: [...held].map(name => ({ name })) }),
    async request(name: string, _o: object, run: (lock: object | null) => Promise<void> | undefined) {
      if (held.has(name)) return run(null)
      held.add(name)
      try { await run({}) } finally { held.delete(name) }
    },
  }
  let works = true
  class Media extends EventTarget {
    static isTypeSupported = () => true
    state = 'recording'; mimeType = 'audio/webm'; ondataavailable: ((e: { data: Blob }) => void) | null = null
    stream = { getTracks: () => [] }
    start() { if (!works) throw new Error('no') }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['sound']) }); this.dispatchEvent(new Event('stop')) }
  }
  vi.stubGlobal('navigator', { locks, mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } })
  vi.stubGlobal('MediaRecorder', Media)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'hidden' }))
  const [one, two] = [new Recorder(), new Recorder()]
  await one.start('A.md', 'anna')
  expect(one.state.status).toBe('recording')
  await two.start('B.md', 'anna')
  expect(two.state).toMatchObject({ status: 'idle', problem: expect.stringContaining('another window') })
  // Saving fails, so it is still there. Nobody else may record over it.
  await one.save(async () => { throw new Error('offline') })
  await vi.waitFor(() => expect(held.size).toBe(0))
  await two.start('B.md', 'ben')
  expect(two.state).toMatchObject({ status: 'idle', lost: null, problem: expect.stringContaining('another vault') })
  await two.start('B.md', 'anna')
  expect(two.state).toMatchObject({ status: 'idle', lost: { note: 'A.md' } })
  const kept = vi.fn(async () => {})
  await one.save(kept)
  expect(kept).toHaveBeenCalledOnce()
  // One that did not start leaves nothing behind.
  works = false
  const three = new Recorder()
  await three.start(null, 'ben')
  expect([three.state.status, await three.unsaved('ben')]).toEqual(['idle', false])
  await vi.waitFor(() => expect(held.size).toBe(0))
  vi.unstubAllGlobals()
})
