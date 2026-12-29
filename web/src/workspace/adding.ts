import { appendCapture, appendText, fileName, type Draft } from '../capture.ts'
import { asNewLine, findLesson, kindOf, lessonBefore, lessonPath, lessonText, meetingText, movedAway, openLines, writingPlace } from '../calendar/lessons.ts'
import type { Occurrence } from '../calendar/events.ts'
import { answerText } from '../ai/chats.ts'
import { formatDate } from '../../../shared/dates.ts'
import { t } from '../i18n.ts'
import { focusLine } from '../learn/journal.ts'
import { folderOf, mediaKind, nameOf } from '../links.ts'
import { recentNotes } from '../recent.ts'
import { withTranscript } from '../recording/sound.ts'
import { asTasks, titleOf } from '../scratch.ts'
import { shrink } from '../shrink.ts'
import { starterTemplates } from '../starter.ts'
import { dailyPath, fillTemplate, insertTemplate, listTemplates } from '../templates.ts'
import { attachmentFolder } from '../vaultSettings.ts'
import { errorText, MAX_FILE, type Desk } from './desk.ts'

/** Whatever puts something new into notes: daily notes, quick notes, files, recordings and templates. */
export function adding({ vault, dbName, prefs, vaultSettings, settingsMissing, openPath, view, setNotice, setAsk, setPicking, setViewMode, open, editNote, changeNote }: Desk,
  setWriteOut: (of: { note: string; files: string[] }) => void, setMinutes: (note: string) => void) {
  /** The daily note of a day, which is created if it does not exist. */
  const dailyNote = async (day: Date): Promise<{ path: string; created: boolean } | null> => {
    if (!vaultSettings) { settingsMissing(); return null }
    const { daily, templates } = vaultSettings
    const path = dailyPath(daily, day)
    // Another day gets the current time, because templates may ask for it.
    const now = new Date()
    now.setFullYear(day.getFullYear(), day.getMonth(), day.getDate())
    const find = () => [...vault.notes.keys()].find(p => p.toLowerCase() === path.toLowerCase())
    // The phone may have created today's note already, so look before making another one.
    if (!find()) await vault.sync()
    const existing = find()
    if (existing) return { path: existing, created: false }
    const template = daily.template && vault.notes.get(daily.template.replace(/\.md$/i, '') + '.md')
    vault.create(path, template ? fillTemplate(template.text, path, templates, now) : '')
    if (daily.template && !template) setNotice({ text: t`The template “${daily.template}” for daily notes does not exist.` })
    return { path, created: true }
  }
  const openToday = async (day = new Date()) => {
    try {
      const note = await dailyNote(day)
      if (note?.created) setViewMode({ path: note.path, reading: false })
      if (note) open(note.path, { focus: note.created })
    } catch (e) { setNotice({ text: errorText(e) }) }
  }
  /** The note for a lesson or a meeting. */
  const openLesson = async (o: Occurrence) => {
    if (!vaultSettings) return settingsMissing()
    try {
      // Another device may have made it already.
      if (!findLesson(vault, o)) await vault.sync()
      const there = findLesson(vault, o)
      if (there) return open(there)
      const meeting = kindOf(o, prefs.noteKinds) === 'meeting'
      const path = lessonPath(meeting ? prefs.meetingFolder : prefs.lessonFolder, o)
      const before = lessonBefore(vault.notes.keys(), o)
      const wanted = (meeting ? prefs.meetingTemplate : prefs.lessonTemplate).trim().replace(/^\/+|\.md$/gi, '')
      const template = wanted ? vault.notes.get(wanted + '.md') : null
      const link = before && vault.links.linkText(before, path)
      const left = meeting && before && prefs.carryTasks ? openLines(vault.notes.get(before)!) : []
      const text = meeting ? meetingText(o, path, link, left.map(asNewLine), template?.text ?? null, vaultSettings.templates) : lessonText(o, path, link, template?.text ?? null, vaultSettings.templates)
      vault.create(path, text)
      if (left.length) {
        changeNote(before!, old => movedAway(old, left, vault.links.linkText(path, before!)))
        setNotice({ text: left.length === 1 ? t`One open task came along from the last time.` : t`${left.length} open tasks came along from the last time.`, action: { label: t`Open the last note`, run: () => open(before!) } })
      }
      if (wanted && !template) setNotice({ text: t`The template “${wanted}” does not exist.` })
      setViewMode({ path, reading: false })
      const at = meeting ? writingPlace(text) : text.length
      open(path, { focus: true, at: { from: at, to: at } })
    } catch (e) { setNotice({ text: errorText(e) }) }
  }
  const capturePath = prefs.capturePath.trim().replace(/^\/+|\.md$/gi, '')
  /** Puts files next to a note and answers with the links to them. What could not be added is left over. */
  const store = async (files: File[], note: string) => {
    const links: string[] = []
    const left: File[] = []
    let problem = ''
    for (const original of files) {
      const f = await shrink(original, prefs.photoSize === 'off' ? 0 : Number(prefs.photoSize))
      const name = fileName(f.name, formatDate(new Date(), 'YYYYMMDDHHmmss'))
      try {
        if (f.size > MAX_FILE) throw new Error(t`“${name}” is larger than 200 MB.`)
        const path = await vault.addFile([attachmentFolder(vaultSettings!.attachmentFolder, folderOf(note)), name].filter(Boolean).join('/'), f)
        const short = path.split('/').at(-1)!
        links.push(`${mediaKind(path) ? '!' : ''}[[${vault.findFile(short, note) === path ? short : path}]]`)
      } catch (e) { left.push(original); problem ||= t`“${name}” was not added: ${errorText(e)}` }
    }
    return { links, left, problem }
  }
  /** A quick note, also with files. Notes that were shared as a file become notes here. */
  const capture = async ({ text, files }: Draft, target: string | null) => {
    if (files.length && !vaultSettings) throw new Error(t`The settings of your vault are not loaded yet. Try again in a moment.`)
    const path = target ?? await captureNote()
    const isMd = (f: File) => /\.md$/i.test(f.name)
    const { links, left, problem } = await store(files.filter(f => !isMd(f)), path)
    for (const f of files.filter(isMd)) {
      const name = fileName(f.name, '')
      const base = [prefs.newNoteFolder.trim().replace(/^\/+|\/+$/g, ''), name].filter(Boolean).join('/')
      let to = base
      const there = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
      for (let n = 2; there.has(to.toLowerCase()); n++) to = base.replace(/\.md$/i, ` ${n}.md`)
      vault.create(to, await f.text())
      links.push(`[[${vault.links.linkText(to, path)}]]`)
    }
    const entry = [text, ...links].filter(Boolean).join('\n')
    if (entry) changeNote(path, old => (target ? appendText(old, entry) : appendCapture(old, entry, prefs.captureTime ? new Date() : null)))
    return { left, problem }
  }
  /** Every recording that a note shows. */
  const recordingsIn = (path: string) => {
    const targets = [...(vault.notes.get(path)?.text ?? '').matchAll(/\[\[([^\]|#]+)|\]\(<?([^)>]+)/g)].map(m => { try { return m[1] ?? decodeURI(m[2]!) } catch { return m[2]! } })
    return [...new Set(targets.map(x => vault.findFile(x, path)).filter((x): x is string => !!x && mediaKind(x) === 'audio'))]
  }
  /** Recordings without a transcript below them. */
  const silentRecordings = (path: string) => {
    const lines = (vault.notes.get(path)?.text ?? '').split(/\r?\n/)
    return recordingsIn(path).filter(f => { const i = lines.findIndex(l => l.includes(nameOf(f)) || l.includes(encodeURI(nameOf(f)))); return !/^>\s*\[!quote\]/i.test(lines.slice(i + 1).find(l => l.trim()) ?? '') })
  }
  const keepRecording = async (file: File, to: string | null) => {
    // The note may have been deleted in the meantime.
    const path = to && vault.notes.has(to) ? to : await captureNote()
    const { left, problem } = await capture({ text: '', files: [file] }, to && path === to ? to : null)
    if (left.length) throw new Error(problem)
    const files = recordingsIn(path).filter(f => nameOf(f).startsWith(file.name.replace(/\.\w+$/, '')))
    setNotice({ text: t`Recording saved in “${nameOf(path)}”.`, action: prefs.transcribeAi && files.length ? { label: t`Write out`, run: () => setWriteOut({ note: path, files }) } : { label: t`Open`, run: () => open(path) } })
  }
  /** A drawing that was started without a note. */
  const keepDrawing = async (file: File) => {
    const path = await captureNote()
    const { left, problem } = await capture({ text: '', files: [file] }, null)
    if (left.length) throw new Error(problem)
    setNotice({ text: t`Drawing saved in “${nameOf(path)}”.`, action: { label: t`Open`, run: () => open(path) } })
  }
  const insertTranscript = (note: string, file: string, text: string) => {
    const before = vault.notes.get(note)?.text
    if (before === undefined) return
    changeNote(note, old => withTranscript(old, nameOf(file), t`Transcript`, text))
    open(note)
    setNotice({ text: t`The transcript is in the note.`, action: { label: t`Make minutes…`, run: () => setMinutes(note) } })
  }
  const insertPictureText = (note: string, file: string, text: string) => {
    if (!vault.notes.has(note)) return
    changeNote(note, old => withTranscript(old, nameOf(file), t`Text in the picture`, text))
    open(note)
  }
  /** The note for quick notes, up to date if possible. */
  const captureNote = async () => {
    let path = capturePath && capturePath + '.md'
    // Adding to an old version could end in a conflict, but a slow connection must not hold up the thought.
    await Promise.race([vault.sync(), new Promise(r => setTimeout(r, 1500))])
    if (path) {
      const find = () => [...vault.notes.keys()].find(p => p.toLowerCase() === path.toLowerCase())
      if (!find()) await vault.sync()
      const found = find()
      if (found) path = found
      else vault.create(path)
    } else {
      const note = await dailyNote(new Date())
      if (!note) throw new Error(t`Your daily note is not ready yet. Try again in a moment`)
      path = note.path
    }
    return path
  }
  /** Tasks from the scratchpad or a mail go where quick notes go. Answers with that note. */
  const addTasks = async (lines: string[]) => {
    const path = await captureNote()
    changeNote(path, old => { const eol = old.includes('\r\n') ? '\r\n' : '\n'; return (!old || old.endsWith('\n') ? old : old + eol) + lines.join(eol) + eol })
    return path
  }
  /** What a part of the scratchpad can become. `done` takes it out there. */
  const scratched = {
    task: (text: string, done: (message: string) => void) => {
      const lines = asTasks(text)
      if (!lines.length) return
      addTasks(lines).then(path => { const text = lines.length === 1 ? t`The task is in “${nameOf(path)}”.` : t`${lines.length} tasks are in “${nameOf(path)}”.`; done(text); setNotice({ text, action: { label: t`Open`, run: () => open(path) } }) }, e => setNotice({ text: errorText(e) }))
    },
    note: (text: string, done: (message: string) => void) => setAsk({
      title: t`New note`, label: t`Name, with folder if you like`, value: [prefs.newNotePlace === 'folder' ? prefs.newNoteFolder.trim().replace(/^\/+|\/+$/g, '') : '', titleOf(text)].filter(Boolean).join('/'), submit: t`Create`,
      run: name => { const path = name.replace(/\.md$/i, '') + '.md'; vault.create(path, text.trimEnd() + '\n'); const said = t`“${nameOf(path)}” is a note now.`; done(said); setNotice({ text: said, action: { label: t`Open`, run: () => open(path) } }) },
    }),
    move: (scratch: string) => (text: string, done: (message: string) => void) => setPicking({
      title: t`Put it into which note?`, paths: [...new Set([openPath, ...recentNotes(dbName), ...vault.notes.keys()])].filter((p): p is string => !!p && p !== scratch && vault.notes.has(p)),
      run: path => { changeNote(path, old => appendText(old, text)); const said = t`Moved to “${nameOf(path)}”.`; done(said); setNotice({ text: said, action: { label: t`Open`, run: () => open(path) } }) },
    }),
  }
  const addStarters = () => {
    if (!vaultSettings) return settingsMissing()
    const folder = vaultSettings.templates.folder || 'Templates'
    const there = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
    const missing = starterTemplates().map(s => ({ ...s, path: `${folder}/${s.name}.md` })).filter(s => !there.has(s.path.toLowerCase()))
    try { for (const s of missing) vault.create(s.path, s.text) } catch (e) { return setNotice({ text: errorText(e) }) }
    setNotice(missing.length ? { text: t`Added templates to “${folder}”: ${missing.map(s => s.name).join(', ')}.` } : { text: t`The ready-made templates are all in “${folder}” already.` })
  }
  const chooseTemplate = () => {
    if (!vaultSettings) return settingsMissing()
    const list = listTemplates(vault.notes.keys(), vaultSettings.templates)
    if (list.length) setPicking({ title: t`Insert template`, paths: list, run: applyTemplate })
    else setNotice({ text: t`There are no templates. Put notes in the folder “${vaultSettings.templates.folder || 'Templates'}” to use them as templates.`, action: { label: t`Add ready-made ones`, run: addStarters } })
  }
  const applyTemplate = (path: string) => editNote((text, pos) =>
    insertTemplate(text, pos, fillTemplate(vault.notes.get(path)?.text ?? '', openPath!, vaultSettings!.templates)))

  const attach = async (files: File[]) => {
    const v = view.current
    if (!v || !openPath) return
    if (!vaultSettings) return settingsMissing()
    setNotice(null)
    const others = files.filter(f => !/\.md$/i.test(f.name))
    const { links, problem: failed } = await store(others, openPath)
    let problem = failed || (others.length < files.length ? t`Notes cannot be attached. Drag them into the sidebar instead.` : '')
    if (links.length && view.current === v) {
      const insert = links.join('\n')
      const { from, to } = v.state.selection.main
      v.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.paste' })
    } else if (links.length) problem ||= t`Added, but the note was closed. Link: ${links.join(' ')}`
    setNotice(problem ? { text: problem } : null)
  }
  /** An answer of the AI at the end of a note. The open one is the first in the list. */
  const saveAnswer = (question: string, answer: string, saved: (path: string) => void) => {
    const entry = answerText(question, answer)
    const near = [openPath, ...recentNotes(dbName)].filter((p): p is string => !!p && vault.notes.has(p))
    setPicking({
      title: t`Save the answer in a note`, paths: [...new Set([...near, ...vault.notes.keys()])],
      run: path => { changeNote(path, old => appendText(old, entry)); saved(path) },
      create: name => { const path = name.replace(/\.md$/i, '') + '.md'; try { vault.create(path, entry + '\n'); saved(path) } catch (e) { setNotice({ text: errorText(e) }) } },
    })
  }
  /** Adds a line to the daily note of the time. */
  const noteDown = async (line: string, at = new Date()) => {
    const note = await dailyNote(at)
    if (!note) throw new Error(t`Your daily note is not ready yet. Try again in a moment`)
    changeNote(note.path, text => appendCapture(text, line, at))
  }
  const endFocus = (minutes: number, topic: string, at: Date, complete: boolean) => {
    if (!minutes) return setNotice({ text: t`Stopped. Less than a minute is not noted.` })
    noteDown(focusLine(minutes, topic), at).then(
      () => setNotice({ text: complete ? t`${minutes} minutes done and noted. Take a short break!` : t`Stopped. ${minutes} min are noted in the daily note.` }),
      e => setNotice({ text: t`${minutes} minutes of focus could not be noted: ${errorText(e)}` }))
  }

  /** Files that belong to a note, with links at its end. Answers with what went wrong. */
  const addFiles = async (files: File[], note: string) => (await capture({ text: '', files }, note)).problem
  return { addTasks, addFiles, scratched, dailyNote, openToday, openLesson, capturePath, capture, recordingsIn, silentRecordings, keepRecording, keepDrawing, insertTranscript, insertPictureText, addStarters, chooseTemplate, attach, saveAnswer, noteDown, endFocus }
}
