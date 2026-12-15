/**
 * The History tab's workings (story 592): its list, changes by language, the compare's
 * marked words, and what a restore sends and warns of.
 */
import { describe, expect, test } from 'bun:test'
import {
  asText,
  blockDiff,
  changeLines,
  compareGroups,
  pendingChanges,
  restoreBody,
  restoreNotes,
  timeline,
  wordDiff,
} from '../packages/backoffice-host/plugin/history-model.js'

const languages = [
  { culture: 'en-US', name: 'English' },
  { culture: 'fr-FR', name: 'French' },
]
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
  changes: [] as Array<{ property: string; name: string; culture: string | null }>,
  cultures: [] as string[],
  ...extra,
})

describe('the list', () => {
  test('changes are grouped by language, shared ones as all languages', () => {
    const lines = changeLines(
      [
        { property: 'title', name: 'Title', culture: 'fr-FR' },
        { property: 'body', name: 'Body', culture: 'fr-FR' },
        { property: 'hero', name: 'Hero image', culture: null },
      ],
      languages,
      true,
    )
    expect(lines).toEqual([
      { language: 'French', names: 'Title, Body' },
      { language: 'All languages', names: 'Hero image' },
    ])
  })

  test('a page that does not vary lists its changes ungrouped', () => {
    expect(
      changeLines([{ property: 't', name: 'Title', culture: null }], languages, false),
    ).toEqual([{ language: '', names: 'Title' }])
  })

  test('versions, removed saves and events come newest first, live named by language', () => {
    const entries = timeline({
      varies: true,
      languages,
      versions: [
        v('3', '2026-12-14T10:00:00Z', { draft: true }),
        v('1', '2026-12-10T10:00:00Z', { kind: 'publish', liveIn: ['en-US', 'fr-FR'] }),
      ],
      removed: [{ date: '2026-12-12T10:00:00Z', kind: 'save', by, changes: [], restorable: false }],
      events: [{ date: '2026-12-13T10:00:00Z', text: 'Unpublished', detail: null, by }],
      total: 4,
    })
    expect(entries.map((e) => e.type)).toEqual(['version', 'event', 'record', 'version'])
    expect(entries[3]).toMatchObject({ kind: 'Published', live: 'Live in English, French' })
    expect(entries[0]).toMatchObject({ draft: true, live: '' })
  })

  test('following one language, live says only that it is', () => {
    const [entry] = timeline(
      {
        varies: true,
        languages,
        versions: [v('1', '2026-12-10T10:00:00Z', { liveIn: ['fr-FR'] })],
        removed: [],
        events: [],
        total: 1,
      },
      'fr-FR',
    )
    expect(entry.live).toBe('Live')
  })
})

describe('the compare', () => {
  test('marks the words that differ on each side', () => {
    const { from, to } = wordDiff('Open Tuesday to Sunday, 9 to 5.', 'Open every day, 9 to 6.')
    const words = (side: Array<{ t: string; k: string }>, k: string) =>
      side
        .filter((s) => s.k === k)
        .flatMap((s) => s.t.split(/\s+/))
        .filter(Boolean)
    expect(words(from, 'del')).toEqual(['Tuesday', 'to', 'Sunday,', '5.'])
    expect(words(to, 'add')).toEqual(['every', 'day,', '6.'])
    expect(from.map((s) => s.t).join('')).toBe('Open Tuesday to Sunday, 9 to 5.')
    expect(to.map((s) => s.t).join('')).toBe('Open every day, 9 to 6.')
  })

  test('text is read without its markup, and a list one item a line', () => {
    expect(asText('<p>Hello <b>there</b></p>')).toBe('Hello there')
    expect(asText(['a', 'b'])).toBe('a\nb')
    expect(asText({ markup: '<p>Hi</p>' })).toBe('Hi')
  })

  test('rows are grouped by language, shared last, and what is the same is left out', () => {
    const groups = compareGroups(
      {
        rows: [
          {
            property: 'hero',
            name: 'Hero',
            culture: null,
            from: 'a.jpg',
            to: 'b.jpg',
            same: false,
          },
          {
            property: 'title',
            name: 'Title',
            culture: 'fr-FR',
            from: 'Un',
            to: 'Deux',
            same: false,
          },
          { property: 'body', name: 'Body', culture: 'fr-FR', from: 'x', to: 'x', same: true },
        ],
      },
      languages,
    )
    expect(groups.map((g) => [g.name, g.rows.map((r: { id: string }) => r.id)])).toEqual([
      ['French', ['title|fr-FR']],
      ['All languages', ['hero|']],
    ])
  })
})

describe('blocks', () => {
  const block = (key: string, title: string) => ({ type: 'card', key, values: { title } })

  test('are compared one at a time: changed, added, removed; those the same are left out', () => {
    const found = blockDiff(
      [block('a', 'One'), block('b', 'Two'), block('c', 'Three')],
      [block('d', 'New'), block('a', 'One'), block('b', 'Two now')],
    )
    expect(found?.map((b) => [b.key, b.state])).toEqual([
      ['d', 'Added'],
      ['b', 'Changed'],
      ['c', 'Removed'],
    ])
    expect(found?.[1]?.to).toEqual([
      { t: 'title: Two', k: '' },
      { t: ' now', k: 'add' },
    ])
  })

  test('a reorder says which moved, not that their words changed', () => {
    const found = blockDiff(
      [block('a', 'One'), block('b', 'Two')],
      [block('b', 'Two'), block('a', 'One')],
    )
    expect(found?.map((b) => b.state)).toEqual(['Moved', 'Moved'])
    expect(found?.flatMap((b) => [...b.from, ...b.to]).every((s) => s.k === '')).toBe(true)
  })

  test('a value that is not blocks is not compared as them', () => {
    expect(blockDiff('a', 'b')).toBeUndefined()
    expect(blockDiff(['a'], null)).toBeUndefined()
  })
})

describe('restoring', () => {
  test('ticked properties, one language, or everything', () => {
    expect(restoreBody({ ticked: ['title|fr-FR', 'hero|'] })).toEqual({
      properties: [
        { alias: 'title', culture: 'fr-FR' },
        { alias: 'hero', culture: null },
      ],
    })
    expect(restoreBody({ show: 'fr-FR' })).toEqual({ cultures: ['fr-FR'] })
    expect(restoreBody({ show: 'all' })).toEqual({})
  })

  test('names the unpublished changes it would replace, in the languages it writes', () => {
    const history = {
      versions: [
        v('3', '2026-12-14T10:00:00Z', {
          draft: true,
          changes: [{ property: 'body', name: 'Body', culture: 'fr-FR' }],
        }),
        v('2', '2026-12-13T10:00:00Z', {
          changes: [{ property: 'title', name: 'Title', culture: 'en-US' }],
        }),
        v('1', '2026-12-10T10:00:00Z', { kind: 'publish', liveIn: ['en-US', 'fr-FR'] }),
        v('0', '2026-12-09T10:00:00Z', {
          changes: [{ property: 'body', name: 'Body', culture: 'fr-FR' }],
        }),
      ],
    }
    expect(
      pendingChanges(history, { cultures: ['fr-FR'] }).map((p: { names: string }) => p.names),
    ).toEqual(['Body'])
    expect(pendingChanges(history, {}).map((p: { names: string }) => p.names)).toEqual([
      'Body',
      'Title',
    ])
    expect(pendingChanges(history, { properties: [{ alias: 'hero', culture: null }] })).toEqual([])
  })
})

describe('what a restore would do (story 599)', () => {
  const nothing = { kept: [], emptied: [], replaced: [], notRestored: [], refused: [] }
  const value = (name: string, culture: string | null = null) => ({
    alias: name.toLowerCase(),
    name,
    culture,
  })

  test('says nothing where values only come back', () => {
    expect(restoreNotes(nothing, languages)).toEqual([])
  })

  test('names each property, and its language, by what becomes of it', () => {
    expect(
      restoreNotes(
        {
          kept: [value('Summary')],
          emptied: [value('Intro'), value('Body', 'fr-FR')],
          replaced: [value('Title', 'fr-FR')],
          notRestored: [
            { ...value('Count'), reason: 'stored-differently' },
            { ...value('Phone', 'fr-FR'), reason: 'shared-now' },
          ],
          refused: [{ ...value('Blocks'), problems: ['Text is required.'] }],
        },
        languages,
      ),
    ).toEqual([
      'Emptied, as it was then: Intro, Body (French)',
      'Replaced with the text all languages shared then: Title (French)',
      'Kept, as it was added later: Summary',
      "Kept, as the old value can't be used now: Count",
      'Not brought back, as all languages now share one value: Phone (French)',
      'Needs fixing before the next save: Blocks',
    ])
  })

  test('a property no longer on the page is marked in the comparison', () => {
    const row = { property: 'gone', name: 'Gone', culture: null, from: 'x', to: null, same: false }
    const groups = compareGroups({ rows: [{ ...row, removed: true }] }, languages)
    expect(groups[0]?.rows[0]?.removed).toBe(true)
  })
})
