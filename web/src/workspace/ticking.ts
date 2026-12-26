import { t } from '../i18n.ts'
import { addTag, rateNote } from '../learn/notes.ts'
import { nameOf } from '../links.ts'
import { isRunbook, markStep, runOf, runPath, startRun, stepsOf, type Step, type StepState } from '../runs/runs.ts'
import { NEW_BOARD } from '../tasks/board.ts'
import { nextTask } from '../tasks/repeat.ts'
import { replaceLine, ticked, tasksOf, type Task } from '../tasks/tasks.ts'
import { errorText, type Desk } from './desk.ts'

/** Tasks, the steps of runbooks, and notes that are read again after some time. */
export function ticking({ vault, prefs, vaultSettings, settingsMissing, cardSettings, localDay, day, setNotice, setAsk, setPicking, setViewMode, open, changeNote }: Desk, addStarters: () => void) {
  const rate = (path: string, rating: 'hard' | 'good' | 'easy') => {
    const before = vault.notes.get(path)!.text
    const next = rateNote(before, rating, day, cardSettings.settings!)
    if (!next) return setNotice({ text: t`The properties at the top of this note are not simple YAML. Edit them in the text.` })
    changeNote(path, () => next.text)
    setNotice({ text: t`Read it again on ${next.due}.`, action: { label: t`Undo`, run: () => changeNote(path, text => (text === next.text ? before : text)) } })
  }
  const readAgain = (path: string) => {
    const next = addTag(vault.notes.get(path)!.text, (cardSettings.settings!.tagsToReview[0] ?? '#review').replace(/^#/, ''))
    if (next === null) return setNotice({ text: t`The properties at the top of this note are not simple YAML. Edit them in the text.` })
    changeNote(path, () => next)
    setNotice({ text: t`You will find this note under Learn when it is time to read it again.` })
  }
  const swapLine = (path: string, line: number, from: string, to: string) => {
    const text = vault.notes.get(path)?.text ?? ''
    const next = replaceLine(text, line, from, to.replaceAll('\n', /\r\n/.test(text) ? '\r\n' : '\n'))
    if (next === null) setNotice({ text: t`This task was changed in the meantime. Open its note to tick it.` })
    else changeNote(path, () => next)
    return next !== null
  }
  const tick = (task: Task) => {
    const done = ticked(task.raw, localDay, prefs.doneDate)
    if (task.repeats) {
      const next = nextTask(task.raw, localDay)
      if (next === null) return setNotice({ text: t`Topaz does not know how this task repeats. Tick it in Obsidian.` })
      // As the plugin does it: the next one goes above the one that is done.
      const both = `${next}\n${done}`
      if (!swapLine(task.path, task.line, task.raw, both)) return
      const due = tasksOf({ path: task.path, text: next })[0]?.due
      const undo = () => {
        const text = vault.notes.get(task.path)?.text ?? ''
        const lines = both.replaceAll('\n', /\r\n/.test(text) ? '\r\n' : '\n')
        const at = text.indexOf(lines)
        if (at < 0 || text.indexOf(lines, at + 1) >= 0) return setNotice({ text: t`This task was changed in the meantime, so ticking it cannot be undone.` })
        changeNote(task.path, x => x.slice(0, at) + task.raw + x.slice(at + lines.length))
      }
      return setNotice({ text: due ? t`Done: ${task.text}. Next on ${due}.` : t`Done: ${task.text}`, action: { label: t`Undo`, run: undo } })
    }
    if (swapLine(task.path, task.line, task.raw, done)) setNotice({ text: t`Done: ${task.text}`, action: { label: t`Undo`, run: () => { swapLine(task.path, task.line, done, task.raw) } } })
  }
  const openTask = (t: Task) => {
    const at = (vault.notes.get(t.path)?.text ?? '').indexOf(t.raw)
    open(t.path, at < 0 ? {} : { at: { from: at, to: at + t.raw.length } })
  }
  // ---- Runbooks ----
  const beginRun = (path: string) => {
    if (!vaultSettings) return settingsMissing()
    const now = new Date()
    let to = runPath(prefs.runFolder, path, now)
    for (let n = 2; vault.notes.has(to); n++) to = runPath(prefs.runFolder, path, now).replace(/\.md$/, ` ${n}.md`)
    const text = startRun(vault.notes.get(path)!, vault.links.linkText(path, to), to, vaultSettings.templates, now)
    if (text === null) return setNotice({ text: t`“${nameOf(path)}” has no steps. Write them as tasks or as a numbered list.` })
    try { vault.create(to, text) } catch (e) { return setNotice({ text: errorText(e) }) }
    setViewMode({ path: to, reading: false })
    open(to)
  }
  const chooseRunbook = () => {
    const list = [...vault.notes.values()].filter(isRunbook).map(n => n.path).sort((a, b) => a.localeCompare(b))
    if (list.length) setPicking({ title: t`Start a runbook`, paths: list, run: beginRun })
    else setNotice({ text: t`There are no runbooks yet. Give a note with steps the tag #runbook.`, action: { label: t`Add ready-made ones`, run: addStarters } })
  }
  const mark = (path: string, step: Step, state: StepState) => {
    const write = (remark = '') => {
      const next = markStep(vault.notes.get(path)?.text ?? '', step, state, remark)
      if (next === null) setNotice({ text: t`This step was changed in the meantime. Tick it in the text.` })
      else changeNote(path, () => next)
    }
    if (state !== 'failed' && state !== 'skipped') return write()
    setAsk({
      title: state === 'failed' ? t`What was the problem?` : t`Why is it skipped?`, label: t`Goes into the log. It can stay empty.`, value: '', free: true,
      submit: state === 'failed' ? t`Note the problem` : t`Skip this step`, run: write,
    })
  }
  const newBoard = () => setAsk({
    title: t`New Kanban board`, label: t`Name, with folder if you like`, value: '', submit: t`Create`,
    run: v => { const path = v.replace(/\.md$/i, '') + '.md'; vault.create(path, NEW_BOARD); open(path) },
  })
  /** A box that was ticked in the text of a run. */
  const tickStep = (path: string, raw: string, line: number) => {
    const n = vault.notes.get(path)
    const step = n && runOf(n) ? stepsOf(n.text).find(s => s.line === line && s.raw === raw) : undefined
    if (step) mark(path, step, step.state === 'open' ? 'done' : 'open')
    return !!step
  }

  return { rate, readAgain, swapLine, tick, openTask, beginRun, chooseRunbook, mark, newBoard, tickStep }
}
