/** Story 1149: the list of changes as the back office shows it: each row's words, tag, time and address. */
import { describe, expect, test } from 'bun:test'
import {
  changeName,
  changeRow,
  listSections,
  moreToShow,
} from '../packages/backoffice-host/plugin/changes-list-model.js'
import { undoWords } from '../packages/cli/src/support/change-states.ts'

const NOW = Date.parse('2026-12-30T12:00:00Z')
const tom = { key: 'tom', name: 'Tom Reyes' }
const at = { me: 'me', timeZone: 'UTC', now: NOW }
const row = (more: object) =>
  changeRow({ id: 'c1', key: 'c1', name: 'Winter', does: '1 page edited', owner: tom, ...more }, at)
const waits = (more: object) => row({ state: 'open', stands: 'open', changeOnly: true, ...more })

describe('a change in the list', () => {
  test('says what it does and whose it is, and opens its page', () => {
    expect(waits({})).toEqual({
      name: 'Winter',
      about: '1 page edited · Tom Reyes',
      opens: { change: 'c1' },
    })
    expect(waits({ owner: { key: 'ME', name: 'Priya' } }).about).toBe('1 page edited · You')
  })

  test('names the change it undoes, and the one that undid it', () => {
    expect(row({ stands: 'published', undoes: { id: 'c0', name: 'Autumn' } }).about).toBe(
      '1 page edited · Tom Reyes · Reverts “Autumn”',
    )
    expect(row({ stands: 'published', undoneBy: { id: 'c2', name: null } }).about).toBe(
      '1 page edited · Tom Reyes · Reverted by “A change”',
    )
    expect(
      undoWords({ undoes: { id: 'c0', name: 'Autumn' }, undoneBy: { id: 'c2', name: null } }),
    ).toEqual(['reverts "Autumn"  c0', 'reverted by "a change"  c2'])
    expect(undoWords({})).toEqual([])
  })

  test('that is a workspace’s says so, in its colour, and opens the workspace', () => {
    expect(
      waits({
        changeOnly: undefined,
        workspaceKey: 'w1',
        workspace: { key: 'w1', name: 'Winter' },
      }),
    ).toEqual({
      name: 'Winter',
      about: 'Workspace · 1 page edited · Tom Reyes',
      opens: { workspace: 'w1' },
      colourOf: 'w1',
    })
  })

  test('is tagged by how it stands, with its time', () => {
    const goLive = { at: '2027-01-31T18:00:00Z' }
    const said = (one: { tag?: { says: string }; time?: { says: string } }) => [
      one.tag?.says,
      one.time?.says,
    ]
    expect(said(waits({ stands: 'waiting' }))).toEqual(['Waiting for approval', undefined])
    expect(said(waits({ stands: 'waiting', asked: { at: goLive.at } }))).toEqual([
      'Waiting for approval',
      '31 Jan, 18:00',
    ])
    expect(said(waits({ stands: 'approved' }))).toEqual(['Approved', undefined])
    expect(said(waits({ stands: 'staged' }))).toEqual(['From another site', undefined])
    expect(said(waits({ stands: 'scheduled', goLive }))).toEqual(['Scheduled', '31 Jan, 18:00'])
    expect(said(waits({ stands: 'not-published', goLive }))[0]).toBe('Not published')
    expect(said(waits({ stands: 'cannot-publish', goLive }))[0]).toBe('Can’t be published')
    const published = { startedAt: '2026-12-30T09:20:00Z', finishedAt: '2026-12-30T09:20:00Z' }
    expect(said(row({ stands: 'published', ...published }))).toEqual(['Published', 'Today, 09:20'])
    expect(
      said(row({ stands: 'undone', startedAt: '2026-12-19T16:30:00Z', finishedAt: null })),
    ).toEqual(['Reverted', '19 Dec, 16:30'])
  })

  test('from another site names that site, where it is known', () => {
    expect(waits({ stands: 'staged', from: 'Harbour staging' }).about).toBe(
      '1 page edited · Harbour staging',
    )
  })

  test('its reader may not open is whose it is, what it does and its time', () => {
    const hidden = {
      state: 'scheduled',
      stands: 'scheduled',
      does: '1 page unpublished',
      owner: tom,
    }
    const goLive = { at: '2027-02-14T23:59:00Z' }
    const { opens, ...said } = changeRow({ ...hidden, goLive, changeOnly: true }, at)
    expect(opens).toBeUndefined()
    expect(said).toMatchObject({
      name: 'Tom Reyes’s change',
      about: '1 page unpublished',
      time: { says: '14 Feb, 23:59' },
    })
    expect(changeRow({ ...hidden, goLive }, at)).toMatchObject({
      name: 'Tom Reyes’s workspace',
      about: 'Workspace · 1 page unpublished',
    })
  })

  test('is named as its workspace was, or by what kind it is', () => {
    expect(changeName({ name: 'Published "Winter prices"' })).toBe('Winter prices')
    expect(changeName({ name: 'Merged Winter' })).toBe('Winter')
    expect(changeName({ name: null, kind: 'edit' })).toBe('Edits in Main')
    expect(changeName({ name: null, kind: 'bundle' })).toBe('Import')
  })
})

describe('the sections', () => {
  const open = (name: string, does = '1 page edited') => ({
    state: 'open',
    stands: 'open',
    name,
    does,
  })
  test('are waiting, scheduled and published, those with nothing left out', () => {
    const shown = listSections({
      waiting: [open('A'), open('Empty', '')],
      scheduled: [],
      published: [{ stands: 'published', name: 'B', status: 'applied' }, { status: 'expected' }],
    })
    expect(shown.map(({ title, rows }) => [title, rows.length])).toEqual([
      ['Waiting', 1],
      ['Published', 1],
    ])
    expect(listSections({ waiting: [], scheduled: [], published: [] })).toEqual([])
  })

  test('have more published to show until the first is there', () => {
    expect(moreToShow({ items: Array(20), total: 21 })).toBe(true)
    expect(moreToShow({ items: Array(21), total: 21 })).toBe(false)
  })
})
