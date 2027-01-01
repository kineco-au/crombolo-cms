/** Story 1302: what an undo leaves in the recycle bin, and what is said where one was undone since: cases, no site. */
import { describe, expect, test } from 'bun:test'
import { type Difference, differencesOf, type SinceLeft, stateSince } from '@crombolo/data'
import {
  binnedApart,
  goneAgain,
  onlyWithinBin,
  outermost,
  stayingIn,
  type Touched,
} from '../packages/server/src/undo-to-bin.ts'
import { cannotBeReverted, type Later, undoneSince } from '../packages/server/src/undone-since.ts'

/** An item by its path of ids below the top (`1,2`) or in the bin (`bin,1,2`). */
const item = (path: string, action: string, more: Partial<Touched> = {}): Touched => {
  const ids = path.split(',')
  return {
    key: path,
    row: { action },
    node: {
      id: Number(ids.at(-1)),
      path: ids.map((id) => (id === 'bin' ? '-20' : id)).join(','),
      trashed: ids[0] === 'bin',
    },
    wasInBin: false,
    ...more,
  }
}
/** Binned by the change: it comes out of the bin. */
const binned = (path: string) => item(path, 'recycle', { backTo: { parentKey: null } })

describe('what an undo bins by itself, as what it is in comes out of the bin', () => {
  for (const [says, items, expected] of [
    ['made in what was then binned', [binned('bin,1'), item('bin,1,2', 'create')], ['bin,1,2']],
    [
      'taken out of the bin into what was then binned',
      [binned('bin,1'), item('bin,1,2', 'update', { wasInBin: true })],
      ['bin,1,2'],
    ],
    [
      'made two deep in what was then binned',
      [binned('bin,1'), item('bin,1,5,2', 'create')],
      ['bin,1,5,2'],
    ],
    ['made, and not in the bin', [binned('bin,1'), item('3,2', 'create')], []],
    ['made in something that stays in the bin', [item('bin,1,2', 'create')], []],
    ['changed, and then binned with it', [binned('bin,1'), item('bin,1,2', 'update')], []],
    [
      'made of a type that goes too',
      [binned('bin,1'), item('bin,1,2', 'create', { forGood: true })],
      [],
    ],
    [
      'in what was in the bin before, which stays there',
      [
        item('bin,1', 'recycle', { backTo: {}, wasInBin: true }),
        item('bin,1,2', 'update', { wasInBin: true }),
      ],
      [],
    ],
  ] as const)
    test(says, () => expect([...binnedApart(items)]).toEqual([...expected]))

  test('only the outermost of them is named', () => {
    const made = [item('bin,1,2', 'create'), item('bin,1,2,3', 'create'), item('bin,1,4', 'create')]
    expect(outermost(made).map(({ key }) => key)).toEqual(['bin,1,2', 'bin,1,4'])
  })
})

describe('what stays in the bin below what is binned by itself', () => {
  const below = [
    { id: 2, parentId: 1 },
    { id: 3, parentId: 2 },
    { id: 4, parentId: 3 },
    { id: 5, parentId: 1 },
  ]
  const stays = (...movedIn: number[]) => [
    ...stayingIn(below, new Set([2]), (id) => movedIn.includes(id)),
  ]
  test('all that is in it', () => expect(stays()).toEqual([2, 3, 4]))
  test('but what was put in it, which comes out with what is in that', () =>
    expect(stays(3)).toEqual([2]))
  test('and what was put in something in it', () => expect(stays(4)).toEqual([2, 3]))
})

describe('an undo that only puts things back within the recycle bin', () => {
  const gone = (key: string): Touched => ({
    ...item(key, 'recycle', { wasInBin: true, remake: {} }),
    node: undefined,
  })
  const moved = (path: string) => item(path, 'update', { wasInBin: true })
  for (const [says, items, expected] of [
    ['deleted from it', [gone('1')], true],
    ['binned by itself, out of what was in it', [moved('bin,1')], true],
    ['both', [gone('1'), moved('bin,2')], true],
    ['nothing at all', [], false],
    ['taken out of it, and out of it still', [moved('1')], false],
    ['one of them binned from the site', [moved('bin,2'), binned('bin,1')], false],
    ['one that what it is in takes out of it', [binned('bin,1'), moved('bin,1,2')], false],
    ['made, and binned with what it was in', [item('bin,1', 'create')], false],
  ] as const)
    test(`${says}: ${expected}`, () => expect(onlyWithinBin(items)).toBe(expected))
})

describe('an undo of what put something back in the recycle bin', () => {
  test('deletes it from there, with what went with it', () => {
    const items = [item('bin,1', 'create'), item('bin,1,2', 'create'), item('bin,3', 'create')]
    expect([...goneAgain(items, new Set(['bin,1']))]).toEqual(['bin,1', 'bin,1,2'])
  })
  test('leaves what was made on the site and is in the bin since', () => {
    expect([...goneAgain([item('bin,1', 'create')], new Set())]).toEqual([])
    expect([...goneAgain([item('1', 'create')], new Set(['1']))]).toEqual([])
  })
})

describe('later changes in the way of an undo', () => {
  const later = (change: string, name = 'First'): Later => ({ key: name, name, change })
  const undos = new Map([['Work', { id: 'undo' }]])
  test('one undone already is found, each item once', () => {
    const more = later('Work', 'Second')
    expect(undoneSince([later('Work'), later('undo'), later('Work'), more], undos)).toEqual({
      standing: [],
      undone: [later('Work'), more],
    })
  })
  test('beside one that stands, only that is to be undone first', () => {
    const more = later('More', 'Second')
    expect(undoneSince([later('Work'), later('undo'), more], undos)).toEqual({
      standing: [more],
      undone: [],
    })
  })
  test('with none in the way, nothing is said', () =>
    expect(undoneSince([], undos)).toEqual({ standing: [], undone: [] }))
})

describe('what is different where a change can’t be reverted', () => {
  const same: SinceLeft = { version: undefined, served: 'same', access: true, place: true }
  test.each([
    ['nothing', {}, []],
    ['who may see it', { access: false }, ['access']],
    ['its name', { version: { name: true, text: false } }, ['name']],
    [
      'its name, and so what is served',
      { version: { name: true, text: false }, served: 'another' },
      ['name'],
    ],
    ['where it is', { place: false }, ['place']],
    ['its text', { version: { name: false, text: true } }, ['text']],
    ['its name and its text', { version: { name: true, text: true } }, ['name', 'text']],
    [
      'a version of its own that says the same',
      { version: { name: false, text: false } },
      ['text'],
    ],
    [
      'one that says the same, in the recycle bin',
      { version: { name: false, text: false }, place: false },
      ['place'],
    ],
    ['only which version is served', { served: 'another' }, ['text']],
    ['only unpublished', { served: 'unpublished' }, ['unpublished']],
    ['only published', { served: 'published' }, ['published']],
    [
      'its name, and unpublished',
      { version: { name: true, text: false }, served: 'unpublished' },
      ['name', 'unpublished'],
    ],
    [
      'all of them, in this order',
      { version: { name: true, text: true }, served: 'unpublished', access: false, place: false },
      ['access', 'name', 'place', 'unpublished', 'text'],
    ],
  ] as Array<[string, Partial<SinceLeft>, Difference[]]>)('%s', (_, since, expected) => {
    expect(differencesOf({ ...same, ...since })).toEqual(expected)
  })
  test('is its being published only where no language was, or none is now', () => {
    const served = (...events: Array<number | null>) =>
      events.map((eventId, languageId) => ({ languageId, culture: `${languageId}`, eventId }))
    for (const [was, now, expected] of [
      [[1], [1], undefined],
      [[1], [2], undefined],
      [[1], [null], 'unpublished'],
      [[null], [1], 'published'],
      [[1, 1], [1, null], undefined],
      [[1, null], [null, null], 'unpublished'],
      [[null, null], [1, null], 'published'],
    ] as const)
      expect(stateSince(served(...was), served(...now))).toBe(expected)
  })
  test('has a sentence for each', () => {
    const all = ['access', 'name', 'place', 'unpublished', 'published', 'text'] as const
    expect(cannotBeReverted('Offers', all)).toEqual([
      'Can\'t be reverted: who can see "Offers" has changed since. Put that back first, then revert.',
      'Can\'t be reverted: the name of "Offers" has changed since. Put it back first, then revert.',
      'Can\'t be reverted: "Offers" has been moved since. Move it back first, then revert.',
      'Can\'t be reverted: "Offers" has been unpublished since. Publish it again first, then revert.',
      'Can\'t be reverted: "Offers" has been published since. Unpublish it first, then revert.',
      'Can\'t be reverted: "Offers" has changed since. Put it back first, then revert.',
    ])
    expect(cannotBeReverted('Offers', [])).toEqual([])
  })
})
