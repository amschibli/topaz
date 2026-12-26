import { expect, it } from 'vitest'
import { beside, close, existing, moved, NO_TABS, renamed, unsplit, visit, type Tabs } from '../src/tabs.ts'

const open = (...paths: string[]) => paths.reduce((o, p) => visit(o, p, true), NO_TABS)
/** "a [b] | c" for the tabs a, b and c, with b in the left half and used last. */
const show = (o: Tabs) => {
  const [left, right] = o.side === 'left' ? [o.other, o.active] : [o.active, o.other]
  return `${o.tabs.join(' ')}: ${o.other === null ? `[${o.active}]` : `${left === o.active ? `[${left}]` : left} | ${right === o.active ? `[${right}]` : right}`}`
}

it('shows a note in place of the one before, or in a new tab', () => {
  expect(show(visit(open('a', 'b'), 'c'))).toBe('a c: [c]')
  expect(show(visit(visit(open('a', 'b', 'c'), 'a'), 'd', true))).toBe('a d b c: [d]')
})
it('never opens the same note twice', () => {
  expect(show(visit(open('a', 'b'), 'a'))).toBe('a b: [a]')
  expect(show(visit(open('a', 'b'), 'a', true))).toBe('a b: [a]')
  expect(show(beside(open('a'), 'a'))).toBe('a: [a]')
})
it('puts a second note to the right, and keeps both where they are when the other one is used', () => {
  const two = beside(open('a'), 'b')
  expect(show(two)).toBe('a b: a | [b]')
  expect(show(visit(two, 'a'))).toBe('a b: [a] | b')
  expect(show(visit(visit(two, 'a'), 'c'))).toBe('c b: [c] | b')
  expect(show(visit(two, 'c'))).toBe('a c: a | [c]')
})
it('replaces the other half if there are two already', () => {
  const two = beside(open('a'), 'b')
  expect(show(beside(two, 'c'))).toBe('a b c: [c] | b')
  expect(show(beside(visit(two, 'a'), 'c'))).toBe('a c b: a | [c]')
})
it('closes a half and keeps its tab', () => {
  const two = beside(open('a'), 'b')
  expect(show(unsplit(two, 'b'))).toBe('a b: [a]')
  expect(show(unsplit(two, 'a'))).toBe('a b: [b]')
  expect(show(beside(unsplit(two, 'a'), 'c'))).toBe('a b c: b | [c]')
})
it('goes to the neighbour when a tab is closed', () => {
  expect(show(close(visit(open('a', 'b', 'c'), 'b'), 'b'))).toBe('a c: [c]')
  expect(show(close(open('a', 'b'), 'b'))).toBe('a: [a]')
  expect(show(close(open('a', 'b'), 'a'))).toBe('b: [b]')
  expect(close(open('a'), 'a')).toEqual({ ...NO_TABS })
  expect(show(close(beside(open('a'), 'b'), 'b'))).toBe('a: [a]')
  expect(show(close(beside(open('a'), 'b'), 'a'))).toBe('b: [b]')
})
it('follows renamed notes and drops deleted ones', () => {
  expect(show(renamed(beside(open('a'), 'b'), 'a', 'x'))).toBe('x b: x | [b]')
  expect(show(existing(beside(open('a', 'c'), 'b'), p => p !== 'c'))).toBe('a b: [b]')
  const o = open('a', 'b')
  expect(existing(o, () => true)).toBe(o)
})
it('moves a tab', () => {
  expect(moved(open('a', 'b', 'c'), 'a', 'c').tabs).toEqual(['b', 'c', 'a'])
  expect(moved(open('a', 'b', 'c'), 'c', 'a').tabs).toEqual(['c', 'a', 'b'])
})
