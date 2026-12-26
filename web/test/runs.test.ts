import { describe, expect, it } from 'vitest'
import { durationText, finishRun, isRunbook, markStep, runOf, runPath, startRun, stepsOf } from '../src/runs/runs.ts'
import { openTasks } from '../src/tasks/tasks.ts'

const formats = { folder: 'Templates', dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' }
const at = (h: number, m: number, day = 25) => new Date(2026, 11, day, h, m)
const note = (text: string, path = 'Runs/Update.md') => ({ path, text })
const book = '---\ntags: [server, runbook]\naliases: [upd]\nhost: web1\n---\n# {{title}}\n\nStart: {{date}}\n\n- [x] Backup ✅ 2026-11-01\n- [ ] Update {{host}}\n```\n- [x] not a step\n```\n- [ ] Restart | check\n'
const started = () => startRun(note(book, 'Runbooks/Update.md'), 'Update', 'Runs/Update 2026-12-25 14.30.md', formats, at(14, 30))!

describe('starting a runbook', () => {
  it('makes a note with all steps open, which knows where it comes from', () => {
    expect(started()).toBe('---\ntags: [server]\nhost: web1\nrun_of: "[[Update]]"\nstarted: 2026-12-25 14:30\nstatus: running\n---\n# Update 2026-12-25 14.30\n\nStart: 2026-12-25\n\n- [ ] Backup\n- [ ] Update {{host}}\n```\n- [x] not a step\n```\n- [ ] Restart | check\n')
    expect(runOf(note(started()))).toEqual({ of: 'Update', started: at(14, 30), running: true })
  })
  it('takes numbered steps if there are no tasks, and says no without any', () => {
    const start = (text: string) => startRun(note(text), 'x', 'y.md', formats, at(9, 0))
    expect(start('1. a\n2. b\n\n```\n1. c\n```')).toMatch(/\n1\. \[ \] a\n2\. \[ \] b\n\n```\n1\. c\n```$/)
    expect(start('just text\n- a point')).toBeNull()
  })
  it('keeps the line ends of the file', () => {
    const text = startRun(note('---\r\ntags: runbook\r\n---\r\n- [ ] a\r\n'), 'x', 'y.md', formats, at(9, 0))!
    expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/)
    expect(markStep(text, stepsOf(text)[0]!, 'done', '', at(9, 1))!.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/)
  })
  it('tells runbooks from runs and other notes', () => {
    expect(isRunbook(note(book))).toBe(true)
    expect(isRunbook(note(started()))).toBe(false)
    expect(isRunbook(note('#runbooks are nice'))).toBe(false)
    expect(isRunbook(note('text #runbook/web'))).toBe(true)
    expect(runOf(note('---\nstatus: running\n---\n'))).toBeNull()
  })
  it('names runs by their time', () => {
    expect(runPath('/Runs/', 'A/Update.md', at(9, 5))).toBe('Runs/Update 2026-12-25 09.05.md')
    expect(runPath('', 'Update.md', at(9, 5))).toBe('Update 2026-12-25 09.05.md')
  })
})

describe('the log of a run', () => {
  const step = (text: string, n: number) => stepsOf(text)[n]!
  it('gets a row for each step, with the time and what was said about it', () => {
    let text = started()
    text = markStep(text, step(text, 0), 'done', '', at(14, 32))!
    text = markStep(text, step(text, 1), 'failed', 'disk | full', at(14, 40))!
    text = markStep(text, step(text, 2), 'skipped', '', at(0, 5, 26))!
    expect(stepsOf(text).map(s => s.state)).toEqual(['done', 'failed', 'skipped'])
    expect(text.slice(text.indexOf('## Log'))).toBe('## Log\n\n| Time | Step | Result |\n| --- | --- | --- |\n| 14:32 | Backup | done |\n| 14:40 | Update {{host}} | problem: disk \\| full |\n| 2026-12-26 00:05 | Restart \\| check | skipped |\n')
  })
  it('forgets a step that was ticked by mistake', () => {
    const text = started()
    const ticked = markStep(text, step(text, 0), 'done', '', at(14, 32))!
    const back = markStep(ticked, step(ticked, 0), 'open', '', at(14, 33))!
    expect(stepsOf(back)[0]!.state).toBe('open')
    expect(back).not.toContain('14:32')
  })
  it('says no if the step was changed in the meantime', () => {
    const text = started()
    expect(markStep(text.replace('Backup', 'Backup first'), step(text, 0), 'done')).toBeNull()
  })
  it('leaves what comes after the log alone', () => {
    const text = '---\nrun_of: "[[x]]"\nstarted: 2026-12-25 14:30\n---\n- [ ] a\n\n## Log\n\n| Time | Step | Result |\n| --- | --- | --- |\n\nnote below\n\n## More\n\n| x |\n'
    expect(markStep(text, step(text, 0), 'done', '', at(14, 31))).toBe(text.replace('- [ ] a', '- [x] a').replace('| --- | --- | --- |\n', '| --- | --- | --- |\n| 14:31 | a | done |\n'))
  })
  it('ends with a summary', () => {
    let text = started()
    text = markStep(text, step(text, 0), 'done', '', at(14, 32))!
    text = markStep(text, step(text, 1), 'failed', '', at(14, 40))!
    const done = finishRun(text, at(15, 42))
    expect(done).toContain('## Log\n\n**1 of 3 steps done, 1 with a problem, 1 not done.** Took 1 h 12 min.\n\n| Time |')
    expect(done).toContain('status: incomplete\nfinished: 2026-12-25 15:42\n')
    expect(runOf(note(done))!.running).toBe(false)
    expect(finishRun(markStep('---\nrun_of: "[[x]]"\nstatus: running\n---\n- [ ] a', stepsOf('---\nrun_of: "[[x]]"\nstatus: running\n---\n- [ ] a')[0]!, 'done')!)).toContain('status: done')
  })
  it('writes how long it took', () => expect([durationText(at(9, 0), at(9, 0)), durationText(at(9, 0), at(10, 0)), durationText(at(9, 0), at(11, 5))]).toEqual(['0 min', '1 h', '2 h 5 min']))
})

it('keeps the steps out of the list of tasks', () => {
  const g = openTasks([note(book, 'a.md'), note(started(), 'b.md'), note('- [ ] real', 'c.md')], '2026-12-25')
  expect(g.none.map(x => x.text)).toEqual(['real'])
})
