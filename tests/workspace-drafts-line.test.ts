/**
 * Story 784: what the top of an item's screen says of the workspaces changing it, by its model:
 * how long ago, the person's own latest first with the rest, who else, and the workspace the tab
 * is in left out.
 */
import { describe, expect, test } from 'bun:test'
import {
  agoTitle,
  agoWords,
  DRAFT_ENTITY_TYPES,
  DRAFT_WORDS,
  draftLines,
} from '../packages/backoffice-host/plugin/workspace-drafts-model.js'

const NOW = Date.parse('2026-12-24T12:00:00Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

describe('how long ago (story 784)', () => {
  test('is said as a sentence says it, and starting a row', () => {
    const said = [
      [10_000, 'just now'],
      [MIN, 'a minute ago'],
      [5 * MIN, '5 minutes ago'],
      [HOUR, 'an hour ago'],
      [3 * HOUR, '3 hours ago'],
      [DAY + HOUR, 'yesterday'],
      [2 * DAY, '2 days ago'],
      [4 * DAY, '4 days ago'],
      [8 * DAY, 'last week'],
      [21 * DAY, '3 weeks ago'],
      [40 * DAY, 'last month'],
      [100 * DAY, '3 months ago'],
      [400 * DAY, 'last year'],
      [800 * DAY, '2 years ago'],
    ] as const
    for (const [since, words] of said)
      expect([since, agoWords(ago(since), NOW)]).toEqual([since, words])
    expect(agoTitle(ago(8 * DAY), NOW)).toBe('Last week')
    expect(agoTitle(ago(DAY + HOUR), NOW)).toBe('Yesterday')
    // A clock a little ahead is not in the future.
    expect(agoWords(new Date(NOW + MIN).toISOString(), NOW)).toBe('just now')
  })
})

describe('the lines an item’s screen shows (story 784)', () => {
  const own = (key: string, name: string, at: string, owned = true) => ({
    workspace: { key, name },
    owned,
    at,
  })
  const answer = {
    mine: [
      own('a', 'Spring sale', ago(2 * DAY)),
      own('b', 'Price review', ago(8 * DAY)),
      own('c', 'New ticket types', ago(21 * DAY), false),
    ],
    items: [
      { owner: 'Tom Reed', at: ago(3 * HOUR) },
      { owner: 'Ben Carter', workspace: { key: 'd', name: 'Summer campaign' }, at: ago(DAY) },
    ],
  }

  test('the person’s own, the first with the rest, and who else', () => {
    const lines = draftLines(answer)
    expect(lines.own?.first.workspace.name).toBe('Spring sale')
    expect(lines.own?.rest.map((d) => d.workspace.name)).toEqual([
      'Price review',
      'New ticket types',
    ])
    expect(lines.others?.map((d) => d.owner)).toEqual(['Tom Reed', 'Ben Carter'])
  })

  test('leaves out the workspace the tab is in', () => {
    expect(draftLines(answer, 'a').own?.first.workspace.name).toBe('Price review')
    expect(draftLines(answer, 'd').others?.map((d) => d.owner)).toEqual(['Tom Reed'])
    expect(draftLines({ mine: [own('a', 'Spring sale', ago(DAY))], items: [] }, 'a')).toEqual({
      own: undefined,
      others: undefined,
    })
  })

  test('says nothing of nothing, or of an answer not read', () => {
    expect(draftLines({ mine: [], items: [] })).toEqual({ own: undefined, others: undefined })
    expect(draftLines(null)).toEqual({ own: undefined, others: undefined })
  })

  test('in the design’s words, naming a workspace only where it is given', () => {
    expect(DRAFT_WORDS.open).toBe('Open it there')
    expect(DRAFT_WORDS.more(2)).toBe('2 more')
    expect(DRAFT_WORDS.others(3)).toBe('3 others changed this in workspaces')
    expect(DRAFT_WORDS.hidden('Tom Reed', '3 hours ago')).toBe(
      'Tom Reed changed this in a workspace, 3 hours ago',
    )
    expect(DRAFT_WORDS.row('Tom Reed', undefined)).toBe('Tom Reed')
    expect(DRAFT_WORDS.row('Ben Carter', 'Summer campaign')).toBe('Ben Carter, in Summer campaign')
    expect(DRAFT_ENTITY_TYPES).toEqual(['document', 'media', 'element'])
  })
})
