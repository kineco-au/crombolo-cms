/**
 * The History tab's workings (story 592): its list, changes by language, the compare's
 * marked words, and what a restore sends and warns of.
 */
import { describe, expect, test } from 'bun:test'
import { barOf, hideBar, onBar, showBar } from '../packages/backoffice-host/plugin/history-bar.js'
import {
  asText,
  blockDiff,
  changeLines,
  comparedWith,
  compareGroups,
  firstPick,
  historyWords,
  inOrder,
  pageNumbers,
  pendingChanges,
  restoreActions,
  restoreBody,
  restoreNotes,
  timeline,
  wordDiff,
} from '../packages/backoffice-host/plugin/history-model.js'
import { SAVING_ACTIONS } from '../packages/backoffice-host/plugin/history-views.js'
import { editInWorkspaceManifests } from '../packages/backoffice-host/plugin/main-read-only-model.js'
import { workspaceBarManifests } from '../packages/backoffice-host/plugin/workspace-bar-model.js'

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
  before: null as { id: string; date: string } | null,
  ...extra,
})
const merge = (id: string, date: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: 'Spring campaign',
  date,
  by,
  sentBy: null as typeof by | null,
  goesLiveAt: null as string | null,
  versions: [] as string[],
  cleaned: false,
  before: null as { id: string; date: string } | null,
  draft: false,
  live: false,
  liveIn: [] as string[],
  changes: [] as Array<{ property: string; name: string; culture: string | null }>,
  cultures: [] as string[],
  ...extra,
})
type Side = { version: string; name: string }
const plain = { varies: false, languages, removed: [], events: [], total: 0 }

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
    expect(entries[3]).toMatchObject({
      kind: 'Published',
      title: 'Published',
      by,
      live: 'Live in English, French',
    })
    expect(entries[0]).toMatchObject({ draft: true, live: '' })
    expect(entries[0]?.change).toBeUndefined()
  })

  test('one a publish made names its change (story 1149)', () => {
    const history = { varies: false, languages, removed: [], events: [], total: 2 }
    const merge = { id: 'c1', name: 'Winter', date: '2026-12-10T10:00:00Z', by, versions: ['1'] }
    const [merged] = timeline({
      ...history,
      versions: [v('1', '2026-12-10T10:00:00Z', { workspace: 'c1' })],
      workspaces: [{ ...merge, changes: [], liveIn: [], live: true, draft: false }],
    })
    expect(merged.change).toBe('c1')
    const [alone] = timeline({
      ...history,
      versions: [v('1', '2026-12-10T10:00:00Z', { change: 'c2' })],
    })
    expect(alone.change).toBe('c2')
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

describe('merges in the list (story 714)', () => {
  const first = { id: '1', date: '2026-12-10T10:00:00Z' }
  const history = {
    ...plain,
    versions: [
      v('5', '2026-12-16T10:00:00Z', { draft: true, before: { id: '4', date: '' } }),
      v('4', '2026-12-15T10:00:01Z', { workspace: 'm', kind: 'publish' }),
      v('3', '2026-12-15T10:00:00Z', { workspace: 'm' }),
      v('1', first.date),
    ],
    removed: [
      {
        date: '2026-12-15T09:59:59Z',
        kind: 'save',
        by,
        changes: [],
        restorable: false,
        workspace: 'm',
      },
    ],
    workspaces: [
      merge('m', '2026-12-15T10:00:02Z', {
        sentBy: { key: 'p', name: 'Priya' },
        goesLiveAt: '2026-12-20T06:00:00Z',
        versions: ['4', '3'],
        before: first,
        changes: [{ property: 'hours', name: 'Hours', culture: null }],
      }),
      merge('n', '2026-12-12T10:00:00Z', { name: 'Moved' }),
    ],
  }

  test('a merge is one entry in place of its versions, one that wrote none listed too', () => {
    const entries = timeline(history)
    expect(entries.map((e) => e.id)).toEqual(['5', 'workspace-m', 'workspace-n', '1'])
    expect(entries[1]).toMatchObject({
      title: 'Spring campaign',
      version: '4',
      changes: [{ language: '', names: 'Hours' }],
    })
    expect(entries[1]?.line).toMatch(/^Published .+ by Ada · sent by Priya$/)
    expect(entries[1]?.goesLive).not.toBe('')
    expect(entries[2]?.line).toMatch(/^Published .+ by Ada$/)
    expect(entries[2]?.version).toBeUndefined()
  })

  test('the newest that is not only the draft is chosen at first', () => {
    const entries = timeline(history)
    expect(firstPick(entries)?.id).toBe('workspace-m')
    expect(firstPick(entries.slice(0, 1))?.id).toBe('5')
    expect(firstPick(entries.slice(2, 3))?.id).toBe('workspace-n')
  })

  test('it is compared with the version before it, the draft and others offered', () => {
    const entries = timeline(history)
    const picked = entries[1]
    const { sides, first: before } = comparedWith(entries, picked)
    expect(before).toBe('1')
    expect(sides.map((s: Side) => s.version)).toEqual(['5', '1'])
    expect(sides[0].name).toBe('The draft')
    const inWorkspace = historyWords(true)
    expect(comparedWith(entries, picked, inWorkspace).sides[0].name).toBe('Current')
    expect(inOrder(entries[0], sides[1], inWorkspace).newer.name).toBe('Current')
    const older = inOrder(picked, sides[1])
    expect([older.older.version, older.newer.version, older.to]).toEqual(['1', '4', '4'])
    const draft = inOrder(picked, sides[0])
    expect([draft.older.version, draft.newer.version, draft.to]).toEqual(['4', '5', undefined])
  })

  test('a version before it that the language leaves out is offered, and the first has nothing', () => {
    const entries = timeline(history).filter((e) => e.id !== '1')
    expect(comparedWith(entries, entries[1]).sides.map((s: Side) => s.version)).toEqual(['5', '1'])
    const oldest = timeline(history)[3]
    const alone = comparedWith(timeline(history), oldest)
    expect(alone.first).toBe('none')
    expect(alone.sides.map((s: Side) => s.name).at(-1)).toBe('Nothing')
    expect(inOrder(oldest, alone.sides.at(-1)).older.version).toBe('none')
  })
})

describe('the pages under the list (story 714)', () => {
  test('five entries each, some left out of a long list', () => {
    expect(pageNumbers(0)).toEqual([1])
    expect(pageNumbers(5)).toEqual([1])
    expect(pageNumbers(13)).toEqual([1, 2, 3])
    expect(pageNumbers(60, 0)).toEqual([1, 2, null, 12])
    expect(pageNumbers(60, 5)).toEqual([1, null, 5, 6, 7, null, 12])
    expect(pageNumbers(60, 11)).toEqual([1, null, 11, 12])
  })
})

describe('the bar at the foot (story 714)', () => {
  const entry = { id: '1', type: 'version', version: '1', draft: false }
  const asked = { show: 'all', varies: false, languages, ticked: [] as string[], busy: false }
  const labels = (picked: unknown, extra = {}) =>
    restoreActions(picked, { ...asked, ...extra }).map((a) => [a.label, a.disabled])

  test('restores the ticked properties, once one is, or the whole version', () => {
    expect(labels(entry)).toEqual([
      ['Restore selected properties as draft', true],
      ['Restore as draft', false],
    ])
    expect(labels(entry, { ticked: ['hours|'] })[0]).toEqual([
      'Restore selected properties as draft',
      false,
    ])
    expect(labels(entry, { varies: true })[1]?.[0]).toBe('Restore all languages as draft')
    expect(labels(entry, { varies: true, show: 'fr-FR' })[1]?.[0]).toBe('Restore French as draft')
    expect(labels(entry, { varies: true, show: 'shared' })).toHaveLength(1)
    expect(labels(entry, { ticked: ['hours|'], busy: true }).every(([, off]) => off)).toBe(true)
  })

  test('in a workspace, which holds no drafts, says none (story 851)', () => {
    const words = historyWords(true)
    const said = (extra = {}) => labels(entry, { words, ...extra }).map(([label]) => label)
    expect(said()).toEqual(['Restore selected properties', 'Restore'])
    expect(said({ varies: true })[1]).toBe('Restore all languages')
    expect(said({ varies: true, show: 'fr-FR' })[1]).toBe('Restore French')
    expect([words.tag, words.newest]).toEqual(['Current', 'Current'])
    const asked = [words.asks('French', '3 May'), words.replaces('Title, saved 4 May by Ada')]
    expect(asked[0]).toBe('Restore French from 3 May?')
    expect(asked[1]).toContain('Title, saved 4 May by Ada')
    for (const line of [...asked, words.chosen, words.replace, ...said({ varies: true })])
      expect(line).not.toMatch(/draft|published/i)
    // Main's are as they were.
    const main = historyWords(false)
    expect([main.tag, main.newest, main.chosen, main.replace]).toEqual([
      'Draft',
      'The draft',
      'This is the draft.',
      'Replace draft and restore',
    ])
    expect(main.asks('French', '3 May')).toBe('Restore French from 3 May as draft?')
  })

  test('offers nothing for the draft, nor for a merge with no version kept', () => {
    expect(labels({ ...entry, draft: true })).toEqual([])
    expect(labels({ ...entry, type: 'workspace', version: undefined })).toEqual([])
    expect(labels(undefined)).toEqual([])
  })

  test('is the History tab’s only while it is open on that item', () => {
    let told = 0
    const stop = onBar(() => told++)
    const [one, two] = [{}, {}]
    expect(barOf('a')).toBeUndefined()
    showBar(one, 'a', [])
    expect(barOf('a')).toEqual([])
    expect(barOf('b')).toBeUndefined()
    showBar(two, 'a', [{ label: 'Two' }])
    expect(barOf('a')).toEqual([{ label: 'Two' }])
    hideBar(two)
    hideBar(one)
    hideBar(one)
    expect(barOf('a')).toBeUndefined()
    expect(told).toBe(4)
    stop()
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

describe('the bar while the History tab is open (story 867)', () => {
  test('no saving button stays, in Main or in a workspace', () => {
    const withHistory = ['Document', 'Element', 'Media'].map((name) => `Umb.Workspace.${name}`)
    const manifests = [
      ...editInWorkspaceManifests({ element: undefined, api: undefined }),
      ...workspaceBarManifests({}),
    ] as Array<{
      type: string
      alias: string
      overwrites?: string[]
      conditions?: Array<{ alias: string; match?: unknown }>
    }>
    const buttons = manifests.filter(
      (m) =>
        m.type === 'workspaceAction' &&
        m.conditions?.some(
          (c) =>
            c.alias === 'Umb.Condition.WorkspaceAlias' && withHistory.includes(String(c.match)),
        ),
    )
    expect(buttons.length).toBe(7)
    const named = buttons.flatMap((m) => [m.alias, ...(m.overwrites ?? [])])
    expect(named.filter((alias) => !SAVING_ACTIONS.includes(alias))).toEqual([])
    expect(new Set(SAVING_ACTIONS).size).toBe(SAVING_ACTIONS.length)
  })
})
