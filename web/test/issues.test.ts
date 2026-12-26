import { expect, it } from 'vitest'
import { byUrgency, taskFor, taskOf, type Issue } from '../src/tasks/issues.ts'

const issue = (i: Partial<Issue> = {}): Issue => ({ id: 'x', title: 'Login fails', repo: 'ana/shop', number: 12, url: 'https://git.example/ana/shop/issues/12', due: null, updated: '2026-12-01', labels: [], pull: false, account: 'Work', ...i })
it('makes a task that leads to the issue', () => {
  expect(taskOf(issue({ due: '2026-12-31' }))).toBe('- [ ] Login fails [ana/shop#12](https://git.example/ana/shop/issues/12) 📅 2026-12-31')
  // Nothing in a title can become a link, a tag, a flashcard or a date.
  expect(taskOf(issue({ title: 'Fix [[x]] #now a::b **c**\n📅 2020-01-01' }))).toBe('- [ ] Fix \\[\\[x\\]\\] \\#now a:b \\*\\*c\\*\\* 2020-01-01 [ana/shop#12](https://git.example/ana/shop/issues/12)')
})
it('knows which issue has a task already', () => {
  const tasks = [{ path: 'a.md', raw: taskOf(issue({ url: 'https://git.example/ana/shop/issues/123' })) }, { path: 'b.md', raw: taskOf(issue()) }]
  expect([taskFor(issue(), tasks), taskFor(issue({ url: 'https://git.example/ana/shop/issues/9' }), tasks)]).toEqual(['b.md', null])
})
it('puts what is due first', () => {
  const list = [issue({ id: 'a' }), issue({ id: 'b', updated: '2026-12-09' }), issue({ id: 'c', due: '2027-01-02' }), issue({ id: 'd', due: '2026-12-02' })]
  expect(byUrgency(list).map(i => i.id)).toEqual(['d', 'c', 'b', 'a'])
})
