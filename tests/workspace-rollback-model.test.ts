/**
 * Story 691: the rollback screen in a workspace, its versions tagged as Main's or the
 * workspace's own and what rolling back to one changes; and the History tab's tags.
 */
import { describe, expect, test } from 'bun:test'
import { timeline } from '../packages/backoffice-host/plugin/history-model.js'
import {
  fieldRows,
  ROLLBACK_WORDS,
  versionOf,
  versionRows,
} from '../packages/backoffice-host/plugin/workspace-rollback-model.js'

const by = { key: 'u', name: 'Ada' }
const v = (id: string, date: string, extra: Record<string, unknown> = {}) => ({
  id,
  date,
  kind: 'save',
  by,
  draft: false,
  live: false,
  liveIn: [] as string[],
  kept: false,
  changes: [],
  cultures: [] as string[],
  ...extra,
})
const when = (iso: string) => `at ${iso.slice(11, 16)}`

describe('the rollback screen in a workspace (story 691)', () => {
  const history = {
    versions: [
      v('9', '2026-12-15T16:40:00Z', {
        where: 'workspace',
        draft: true,
        kind: 'rollback',
        rolledBackTo: '2026-12-10T09:15:00Z',
      }),
      v('7', '2026-12-14T11:05:00Z', {
        where: 'main',
        kind: 'publish',
        by: { key: 'b', name: 'Ben' },
      }),
      v('5', '2026-12-12T10:00:00Z', { where: 'workspace' }),
      v('2', '2026-12-10T09:15:00Z', { where: 'main', by: null }),
    ],
  }

  test('each version says when, who and whose, the draft listed and not picked', () => {
    expect(versionRows(history, when)).toEqual([
      {
        id: '9',
        when: 'at 16:40',
        who: 'Ada · rolled back to at 09:15',
        tag: 'This workspace',
        ours: true,
        pickable: false,
      },
      {
        id: '7',
        when: 'at 11:05',
        who: 'Ben',
        tag: 'Main',
        ours: false,
        pickable: true,
      },
      { id: '5', when: 'at 10:00', who: 'Ada', tag: 'This workspace', ours: true, pickable: true },
      { id: '2', when: 'at 09:15', who: '', tag: 'Main', ours: false, pickable: true },
    ])
    expect(versionOf(history, '5')?.date).toBe('2026-12-12T10:00:00Z')
    expect(versionOf(history, 'nope')).toBeUndefined()
  })

  test('what rolls back is a row a field, the language named, Main’s changes since marked', () => {
    expect(
      fieldRows([
        {
          property: 'title',
          name: 'Title',
          culture: null,
          now: 'Now',
          atVersion: 'Then',
          changedInMain: true,
        },
        {
          property: 'tags',
          name: 'Tags',
          culture: 'fr-FR',
          now: null,
          atVersion: ['a'],
          changedInMain: false,
        },
      ]),
    ).toEqual([
      { field: 'Title', now: 'Now', atVersion: 'Then', main: true },
      { field: 'Tags (fr-FR)', now: '', atVersion: '["a"]', main: false },
    ])
  })

  test('the words are the approved ones', () => {
    expect(ROLLBACK_WORDS.title('Terms')).toBe('Roll back Terms')
    expect(ROLLBACK_WORDS.rolledBackTo('15 Dec, 16:40')).toBe('Rolled back to 15 Dec, 16:40')
    expect([
      ROLLBACK_WORDS.rollsBack,
      ROLLBACK_WORDS.rollBack,
      ROLLBACK_WORDS.changedInMain,
    ]).toEqual(['Rolls back', 'Roll back', 'Changed in Main since'])
  })

  test('the History tab tags each version in a workspace, and none in Main', () => {
    const tagged = timeline({
      varies: false,
      languages: [],
      ...history,
      removed: [],
      events: [],
      total: 4,
    })
    expect(tagged.map((e) => e.where)).toEqual(['This workspace', 'Main', 'This workspace', 'Main'])
    const main = timeline({
      varies: false,
      languages: [],
      versions: [v('1', '2026-12-10T09:15:00Z')],
      removed: [],
      events: [],
      total: 1,
    })
    expect(main[0]?.where).toBe('')
  })
})
