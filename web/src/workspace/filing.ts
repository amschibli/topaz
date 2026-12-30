import { tagMatches } from '../cards/parse.ts'
import { formatDate } from '../../../shared/dates.ts'
import { afterRename, allFolders, into, isInside, reversed, type FileActions } from '../files.ts'
import { notesText, t } from '../i18n.ts'
import { addTag } from '../learn/notes.ts'
import { hashOf, isPage, nameOf, nextcloudLink } from '../links.ts'
import { linkMention, type Mention } from '../mentions.ts'
import type { InkStore } from '../ink/store.ts'
import type { Change } from '../ReplaceAll.tsx'
import { metaOf } from '../meta.ts'
import { OfflineFiles } from '../offlineFiles.ts'
import { pending } from '../pdf/pending.ts'
import { renameRecent } from '../recent.ts'
import { cleanTag, renameTag } from '../renameTag.ts'
import { scratchPath } from '../scratch.ts'
import { isPhone } from '../screen.ts'
import { settings } from '../settings/store.ts'
import { close, existing } from '../tabs.ts'
import { cleanPath, isHidden, noteText, pick, pickZip, type Upload } from '../upload.ts'
import { pathFromHash } from './address.ts'
import { errorText, MAX_FILE, type Desk } from './desk.ts'

export interface FilingParts {
  duplicate: (path: string) => void
  askMerge: (paths: string[]) => void
  askBook: (folder: string) => void
  offlineFiles: OfflineFiles
  /** Shows a new folder in the sidebar. */
  setReveal: (folder: string) => void
  setChoosing: (of: { title: string; folders: string[]; run: (folder: string) => void }) => void
  setQuery: (query: string) => void
  exists: (path: string) => boolean
  togglePin: (path: string) => void
  inNextcloud: boolean
  shareFolder: (folder: string) => void
  showDeleted: () => void
  ink: Pick<InkStore, 'renamed'>
}

/** Moving, renaming, tagging and deleting notes, files and folders. Nearly all of it can be undone. */
export function filing({ vault, dbName, prefs, vaultSettings, cardSettings, openPath, tabs, setTabs, setHashPath, setNotice, setAsk, open, closeNote, askNew, changeNote }: Desk,
  { offlineFiles, setReveal, setChoosing, setQuery, exists, togglePin, inNextcloud, shareFolder, showDeleted, duplicate, askMerge, askBook, ink }: FilingParts) {
  const newFolder = (inside = '') => setAsk({
    title: t`New folder`, label: t`Folder name`, value: inside && inside + '/', submit: t`Create`, run: v => { vault.createFolder(v); setReveal(v + '/') },
  })
  /** Everything that knows a note by its path goes along with it. */
  const follow = (moves: ReadonlyMap<string, string>, before = tabs.current) => {
    if (!moves.size) return
    const now = (path: string) => moves.get(path) ?? path
    setTabs(() => ({ ...before, tabs: before.tabs.map(now), active: before.active && now(before.active), other: before.other && now(before.other) }))
    for (const [from, to] of moves) renameRecent(dbName, from, to)
    pending.renamed(moves)
    ink.renamed(moves)
    const { pins, scratchNote } = settings.get()
    const scratch = moves.get(scratchPath(scratchNote))
    if (scratch) settings.set('scratchNote', scratch.replace(/\.md$/i, ''))
    if (pins.some(p => moves.has(p))) settings.set('pins', pins.map(now))
    const path = pathFromHash()
    if (path && moves.has(path)) { history.replaceState(null, '', hashOf(now(path))); setHashPath(now(path)) }
  }
  const relocate = (moves: ReadonlyMap<string, string>) => { const before = tabs.current; vault.move(moves); follow(moves, before) }
  const undoable = (text: string, undo: () => void) => setNotice({ text, action: { label: t`Undo`, run: () => { try { undo() } catch (e) { setNotice({ text: errorText(e) }) } } } })
  const attempt = (run: () => void) => { try { run() } catch (e) { setNotice({ text: errorText(e) }) } }
  const shownFolder = (folder: string) => folder.replaceAll('/', ' / ') || t`Top of the vault`
  const moveTo = (paths: string[], folder: string) => attempt(() => {
    const moves = into(paths, folder)
    if (!moves.size) return
    relocate(moves)
    undoable(moves.size === 1 ? t`Moved “${nameOf([...moves.keys()][0]!)}” to “${shownFolder(folder)}”.` : t`Moved ${moves.size} to “${shownFolder(folder)}”.`, () => relocate(reversed(moves)))
  })
  /** Folders whose names are in the settings of Topaz are changed there too. */
  const relocateFolder = (from: string, to: string) => {
    const before = tabs.current
    const moves = new Map([...vault.notes.keys(), ...vault.files.keys()].filter(p => isInside(p, from)).map(p => [p, afterRename(p, from, to)]))
    vault.moveFolder(from, to)
    follow(moves, before)
    offlineFiles.renamed(from, to, vault)
    const s = settings.get()
    for (const key of ['newNoteFolder', 'capturePath', 'dailyFolder', 'templateFolder', 'attachmentFolder', 'runFolder', 'lessonFolder', 'lessonTemplate'] as const) {
      const clean = s[key].trim().replace(/^\/+|\/+$/g, '')
      if (clean && afterRename(clean, from, to) !== clean) settings.set(key, afterRename(clean, from, to))
    }
  }
  const moveFolder = (from: string, to: string) => {
    if (from === to) return
    const { daily, templates, attachmentFolder: files } = vaultSettings ?? { daily: { folder: '' }, templates: { folder: '' }, attachmentFolder: '' }
    // Those of Obsidian are only read here.
    const used = !prefs.ownFolders && [daily.folder, templates.folder, files].some(f => f && afterRename(f, from, to) !== f)
    relocateFolder(from, to)
    undoable(t`The folder is now “${shownFolder(to)}”.` + (used ? ' ' + t`The settings of Obsidian still have the old name for daily notes, templates or attachments. Change it there too.` : ''), () => relocateFolder(to, from))
  }
  const askRename = (path: string) => {
    const end = /\.[^./]*$/.exec(path)?.[0] ?? ''
    setAsk({
      title: isPage(path) ? t`Rename or move file` : t`Rename or move note`, label: t`Name, with folder. Links to this note are updated.`, value: path.slice(0, path.length - end.length), submit: t`Rename`,
      run: v => relocate(new Map([[path, (v.toLowerCase().endsWith(end.toLowerCase()) ? v.slice(0, v.length - end.length) : v) + end]])),
    })
  }
  /** Another name in the same folder. Answers with the new path, or null if that did not work. */
  const rename = (path: string, name: string): string | null => {
    const to = path.slice(0, path.lastIndexOf('/') + 1) + name + '.md'
    const moves = new Map([[path, to]])
    try { relocate(moves) } catch (e) { setNotice({ text: errorText(e) }); return null }
    undoable(t`This note is called “${name}” now.`, () => relocate(reversed(moves)))
    return to
  }
  const keepsFiles = () => settings.get().versionDays !== 'off'
  /** What becomes of files. Notes have "Undo". */
  const kept = () => (keepsFiles() ? t`Topaz keeps files for 30 days. You find them in the settings under Sync, “Deleted notes and files”.` : [t`Topaz cannot bring back files, because you keep no old versions.`, inNextcloud && t`Nextcloud may still have it in its deleted files.`].filter(Boolean).join(' '))
  const removeAll = (paths: string[], done?: () => void) => {
    const notes = paths.filter(p => vault.notes.has(p))
    const others = paths.length - notes.length
    const name = nameOf(paths[0]!)
    if (others === 1 && !notes.length) { if (!confirm(t`Delete the file “${name}”?` + ' ' + kept())) return }
    else if (others) { if (!confirm(t`Delete ${paths.length}, of which ${others} are files?` + ' ' + kept())) return }
    else if (prefs.confirmDelete && !confirm(notes.length === 1 ? t`Delete “${name}”?` : t`Delete ${notesText(notes.length)}?`)) return
    attempt(() => {
      const texts = notes.map(p => [p, vault.notes.get(p)!.text] as const)
      vault.remove(paths)
      const here = pathFromHash()
      setTabs(o => paths.reduce(close, o))
      if (here && paths.includes(here)) { const next = tabs.current.active; if (next && !isPhone()) open(next); else closeNote(true) }
      done?.()
      const text = paths.length === 1 ? t`Deleted “${name}”.` : t`Deleted ${paths.length}.`
      if (!notes.length) setNotice({ text, ...(keepsFiles() && { action: { label: t`Show deleted`, run: showDeleted } }) })
      else undoable(text, () => { for (const [p, text] of texts) vault.create(p, text); if (texts.length === 1) open(texts[0]![0]) })
    })
  }
  const removeFolder = (folder: string) => attempt(() => {
    const notes = [...vault.notes.values()].filter(n => isInside(n.path, folder))
    const others = [...vault.files.keys()].filter(p => isInside(p, folder)).length
    const name = folder.split('/').at(-1)!
    if (others ? !confirm(t`Delete the folder “${name}” with ${notesText(notes.length)} and ${others} other files?` + ' ' + kept()) : notes.length > 0 && !confirm(t`Delete the folder “${name}” with ${notesText(notes.length)}?`)) return
    vault.removeFolder(folder)
    setTabs(o => existing(o, exists))
    const here = pathFromHash()
    if (here && isInside(here, folder)) closeNote(true)
    undoable(t`Deleted the folder “${name}”.`, () => { vault.createFolder(folder); for (const n of notes) vault.create(n.path, n.text) })
  })
  const askTag = (paths: string[], done?: () => void) => setAsk({
    title: t`Add a tag`, label: t`Tag for the selected notes`, value: '', submit: t`Add`,
    run: value => {
      const tag = cleanTag(value)
      if (!tag) throw new Error(t`Tags can have letters, numbers, _, - and /, but not only numbers`)
      const before = new Map<string, { old: string; now: string }>()
      let failed = 0
      for (const path of paths) {
        const n = vault.notes.get(path)
        if (!n || metaOf(n).tags.some(x => x.toLowerCase() === tag.toLowerCase())) continue
        const now = addTag(n.text, tag)
        if (now === null) { failed++; continue }
        before.set(path, { old: n.text, now })
        changeNote(path, () => now)
      }
      done?.()
      undoable(t`Added #${tag} to ${notesText(before.size)}.` + (failed ? ' ' + t`The properties of ${notesText(failed)} are not simple YAML, so they were left as they are.` : ''),
        () => { for (const [path, { old, now }] of before) if (vault.notes.get(path)?.text === now) changeNote(path, () => old) })
    },
  })
  /** Notes that have changed since then are left alone, here and when it is undone. */
  const replaceAll = (changes: Change[], places: number) => {
    const swap = (list: Change[], back = false) => list.filter(c => {
      const [from, to] = back ? [c.now, c.old] : [c.old, c.now]
      if (vault.notes.get(c.path)?.text !== from) return false
      changeNote(c.path, () => to)
      return true
    })
    const done = swap(changes)
    const left = changes.length - done.length
    undoable((left ? t`Replaced in ${notesText(done.length)}. ${notesText(left)} had just changed and were left as they are.` : places === 1 ? t`Replaced 1 place.` : t`Replaced ${places} places in ${notesText(done.length)}.`), () => {
      const kept = done.length - swap(done, true).length
      setNotice({ text: kept ? t`Undone, except in ${notesText(kept)} that changed since then.` : t`Everything is as before.`, brief: !kept })
    })
  }
  /** Files and folders from this device. What is there already stays as it is. */
  const addFiles = async ({ files, folders, exact }: Upload, folder: string) => {
    if (!files.length && !folders.length) return
    const stamp = formatDate(new Date(), 'YYYYMMDDHHmmss')
    const place = (path: string) => [folder, exact ? path : cleanPath(path, stamp)].filter(Boolean).join('/')
    const whole = exact || folders.length > 0 || files.some(f => f.path.includes('/'))
    const wanted = files.filter(f => !whole || !isHidden(f.path))
    let [added, there, hidden] = [0, 0, files.length - wanted.length]
    const problems: string[] = []
    const known = new Set([...vault.notes.keys(), ...vault.files.keys()].map(p => p.toLowerCase()))
    const texts: [path: string, text: string][] = []
    // Each of them redraws the list, so many notes come in groups.
    const flush = () => {
      for (const [path, text] of texts.splice(0)) try { vault.create(path, text); added++ } catch (e) { problems.push(t`“${nameOf(path)}” was not added: ${errorText(e)}`) }
      if (files.length > 50) setNotice({ text: t`Adding files: ${added} of ${wanted.length}. Keep this page open.` })
    }
    for (const f of folders) if (!isHidden(f)) try { vault.createFolder(place(f)) } catch (e) { problems.push(t`“${f}” was not added: ${errorText(e)}`) }
    for (const { path: from, file } of wanted) {
      const path = place(from)
      const name = path.split('/').at(-1)!
      const note = /\.md$/i.test(name)
      if (whole && known.has(path.toLowerCase())) { there++; continue }
      known.add(path.toLowerCase())
      try {
        if (file.size > MAX_FILE) throw new Error(t`“${name}” is larger than 200 MB.`)
        if (note) {
          const text = await noteText(file)
          if (text === null) throw new Error(t`This file is not valid UTF-8 text`)
          texts.push([path, text])
        } else if (!file.size) throw new Error(t`The file is empty`)
        else { await vault.addFile(path, file); added++ }
      } catch (e) { problems.push(t`“${name}” was not added: ${errorText(e)}`) }
      if (texts.length >= 200) flush()
    }
    flush()
    if (whole && added && !exact) setReveal(place((folders[0] ?? files.find(f => f.path.includes('/'))!.path).split('/')[0]!))
    const single = files.length === 1 && !whole
    setNotice({ text: [
      single && problems.length ? '' : added === 1 && single ? t`Added “${files[0]!.file.name}” to “${shownFolder(folder)}”.` : t`Added ${added} files to “${shownFolder(folder)}”.`,
      there > 0 && t`There already, and left as they are: ${there}.`,
      hidden > 0 && t`Hidden files left out: ${hidden}.`,
      problems.length > 1 && t`Not added: ${problems.length}. The first of them:`,
      problems[0],
    ].filter(Boolean).join(' ') })
  }
  /** Brings back what is in a ZIP file with notes. What is there already stays as it is. */
  const restoreZip = () => void pickZip().then(async file => {
    if (!file) return
    setNotice({ text: t`Reading the ZIP file…` })
    const { readZip } = await import('../restore.ts')
    await addFiles(await readZip(file), '')
  }).catch(e => setNotice({ text: errorText(e) }))
  const otherFolders = (without?: string) => allFolders(vault).filter(f => without === undefined || (f !== without && !isInside(f, without))).sort((a, b) => a.localeCompare(b))
  const fileActions: FileActions = {
    inNextcloud: inNextcloud ? path => window.open(nextcloudLink(path), '_blank', 'noopener') : null,
    move: moveTo,
    moveFolder: (folder, to) => attempt(() => moveFolder(folder, [to, folder.split('/').at(-1)!].filter(Boolean).join('/'))),
    askMove: (paths, done) => setChoosing({ title: paths.length === 1 ? t`Move “${nameOf(paths[0]!)}”` : t`Move ${paths.length}`, folders: otherFolders(), run: folder => { moveTo(paths, folder); done?.() } }),
    askMoveFolder: folder => setChoosing({ title: t`Move “${folder.split('/').at(-1)!}”`, folders: otherFolders(folder), run: to => fileActions.moveFolder(folder, to) }),
    duplicate, askMerge: (paths, done) => { askMerge(paths); done?.() },
    askBook,
    askRename, askTag, remove: removeAll, removeFolder, shareFolder,
    askRenameFolder: folder => setAsk({
      title: t`Rename folder`, label: t`New name. Links are updated.`, value: folder, submit: t`Rename`, run: to => moveFolder(folder, to),
    }),
    newNote: folder => askNew(folder + '/'), newFolder,
    add: (upload, folder) => void addFiles(upload, folder).catch(e => setNotice({ text: errorText(e) })),
    upload: (what, folder) => void pick(what).then(u => addFiles(u, folder)).catch(e => setNotice({ text: errorText(e) })),
    togglePin, isPinned: path => prefs.pins.includes(path),
    toggleOffline: folder => void offlineFiles.toggle(folder, vault),
    isOffline: folder => (OfflineFiles.possible() ? offlineFiles.folders.some(f => f === folder || isInside(folder, f)) : null),
  }
  const askRenameTag = (tag: string) => setAsk({
    title: t`Rename tag #${tag}`, label: t`New name. It changes in all notes, also for the tags below it.`, value: tag, submit: t`Rename`,
    run: value => {
      const to = cleanTag(value)
      if (!to) throw new Error(t`Tags can have letters, numbers, _, - and /, but not only numbers`)
      if (to === tag) return
      const s = cardSettings.settings
      if (!s) throw new Error(t`The settings of your vault are still loading. Try again in a moment`)
      const marks = [...s.flashcardTags, ...s.flashcardTagsToIgnore]
      if (marks.some(m => tagMatches([m], '#' + tag) !== tagMatches([m], '#' + to) || m.startsWith(`#${tag}/`))) throw new Error(t`This would change which notes have flashcards. Change the tag for flashcards in Obsidian first, in the settings of Spaced Repetition`)
      const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
      if (!same(tag, to) && [...vault.notes.values()].some(n => metaOf(n).tags.some(t => same(t, to)))
        && !confirm(t`#${to} exists already. Put both tags together?`)) return
      const before = new Map<string, { old: string; now: string }>()
      for (const n of [...vault.notes.values()]) {
        const now = renameTag(n.text, tag, to)
        if (now === n.text) continue
        before.set(n.path, { old: n.text, now })
        changeNote(n.path, () => now)
      }
      setQuery('tag:' + to)
      setNotice({ text: t`Renamed #${tag} to #${to} in ${notesText(before.size)}.`, action: { label: t`Undo`, run: () => {
        let kept = 0
        for (const [path, { old, now }] of before) {
          if (vault.notes.get(path)?.text === now) changeNote(path, () => old)
          else kept++
        }
        setQuery('tag:' + tag)
        if (kept) setNotice({ text: t`${notesText(kept)} changed in the meantime and kept the new tag.` })
      } } })
    },
  })
  const makeLink = (m: Mention) => {
    const before = vault.notes.get(m.path)?.text
    if (before === undefined || !openPath) return
    const now = linkMention(before, m, before.slice(m.from, m.to), vault.links.linkText(openPath, m.path))
    vault.update(m.path, t => (t === before ? now : t))
    setNotice({ text: t`Linked in “${nameOf(m.path)}”.`, action: { label: t`Undo`, run: () => vault.update(m.path, t => (t === now ? before : t)) } })
  }

  return { restoreZip, follow, newFolder, askRename, rename, removeAll, otherFolders, fileActions, askRenameTag, replaceAll, makeLink }
}
