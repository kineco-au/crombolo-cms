/** Story 675: what the Changes list on a page's Info tab says of each change. */
import { expect, test } from 'bun:test'
import {
  changeCounts,
  changeGroups,
  changeLine,
  changeRows,
  changeTitle,
  pageNumbers,
  tabLabel,
} from '../packages/backoffice-host/plugin/page-changes-model.js'

const when = (at: string) => at.slice(0, 10)
const merge = {
  id: 'merge-1',
  kind: 'merge',
  name: 'Spring campaign',
  at: '2026-12-21T09:12:00Z',
  by: { key: 'p', name: 'Priya Nair' },
  changes: 3,
  comments: 1,
}
const saved = { ...merge, id: 'version-9', kind: 'saved', name: null, changes: 1, comments: 0 }

test('a merge and a save in Main, each headed and counted', () => {
  expect(changeTitle(merge)).toBe('Spring campaign')
  expect(changeTitle(saved)).toBe('Saved in Main')
  expect(changeTitle({ ...saved, kind: 'published' })).toBe('Published in Main')
  expect(changeLine(merge, when)).toBe('Merged 2026-12-21 · sent by Priya Nair')
  expect(changeLine(saved, when)).toBe('2026-12-21 · Priya Nair')
  expect(changeCounts(merge)).toBe('3 changes · 1 comment')
  expect(changeCounts(saved)).toBe('1 change')
  expect(tabLabel('Comments', 2)).toBe('Comments (2)')
})

test('each field it changed before and after, and its publish last', () => {
  const full = {
    compared: {
      rows: [
        {
          property: 'hours',
          name: 'Hours',
          culture: null,
          from: '9 to 5',
          to: '7 to 9',
          same: false,
        },
        { property: 'intro', name: 'Intro', culture: 'en-US', from: null, to: 'New', same: false },
        { property: 'phone', name: 'Phone', culture: null, from: '1', to: '1', same: true },
      ],
    },
    live: { at: '2026-12-22T06:00:00Z' },
  }
  expect(changeRows(full, when)).toEqual([
    { id: 'hours|', what: 'Hours', was: '9 to 5', now: '7 to 9' },
    { id: 'intro|en-US', what: 'Intro (en-US)', was: '', now: 'New' },
    { id: '@published', what: 'Published', was: '', now: 'Goes live 2026-12-22' },
  ])
  expect(changeRows({ ...full, live: { at: null } }, when).at(-1)?.now).toBe('Yes')
  expect(changeGroups(full).map((g: { name: string }) => g.name)).toEqual([
    'en-US',
    'All languages',
  ])
})

test('five a page, numbered', () => {
  expect(pageNumbers(0)).toEqual([1])
  expect(pageNumbers(5)).toEqual([1])
  expect(pageNumbers(13)).toEqual([1, 2, 3])
})
