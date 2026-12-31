/** Story 1149: a change's page: how it stands, its items, and what its reader may do. */
import { describe, expect, test } from 'bun:test'
import {
  changeButtons,
  changeHead,
  itemRow,
  placeOf,
  publishedTimes,
  savedForApproval,
} from '../packages/backoffice-host/plugin/change-page-model.js'
import { aboutChange } from '../packages/backoffice-host/plugin/screen-words.js'
import {
  SCHEDULING_WORDS,
  schedulingLines,
} from '../packages/backoffice-host/plugin/workspace-scheduling-model.js'

const NOW = Date.parse('2026-12-30T12:00:00Z')
const at = { me: 'me', timeZone: 'UTC', now: NOW }
const change = (more: object) => ({
  id: 'c1',
  name: 'Winter',
  state: 'open',
  stands: 'open',
  owner: { key: 'me', name: 'Priya' },
  startedAt: '2026-12-30T11:40:00Z',
  ...more,
})
const labels = (one: object, view?: object) =>
  changeButtons(change(one), view).map((b: { label: string }) => b.label)
const mine = { member: true, changeOnly: true }

describe('a change’s head', () => {
  test('says whose it is and when it was made, with how it stands', () => {
    expect(changeHead(change({}), at)).toEqual({ name: 'Winter', line: 'You · Today, 11:40' })
    expect(changeHead(change({ stands: 'staged', from: 'Harbour staging' }), at)).toMatchObject({
      line: 'Harbour staging · Today, 11:40',
      tag: { says: 'From another site' },
    })
    expect(changeHead(change({ stands: 'staged' }), { ...at, conflicts: 2 }).tag?.says).toBe(
      '2 conflicts',
    )
    expect(changeHead(change({ stands: 'scheduled' }), at).tag?.says).toBe('Scheduled')
  })

  test('says when it was published and by whom, and who undid it', () => {
    const published = change({
      state: 'published',
      stands: 'published',
      finishedAt: '2026-12-28T09:00:00Z',
      publishedBy: { key: 'tom', name: 'Tom Reyes' },
    })
    expect(changeHead(published, at)).toMatchObject({
      line: 'Published 28 Dec, 09:00',
      by: { name: 'Tom Reyes' },
      tag: { says: 'Published' },
    })
    const undone = {
      ...published,
      state: 'undone',
      stands: 'undone',
      undone: { at: '2026-12-29T10:15:00Z', by: { key: 'p', name: 'Priya Nair' } },
    }
    expect(changeHead(undone, at)).toMatchObject({
      line: 'Undone by Priya Nair, 29 Dec, 10:15',
      tag: { says: 'Undone' },
      was: { line: 'Published 28 Dec, 09:00', by: { name: 'Tom Reyes' } },
    })
  })
})

describe('what may be done', () => {
  test('is offered to whoever may do it, as the change stands', () => {
    expect(labels({}, mine)).toEqual(['Edit in workspace', 'Discard'])
    expect(labels({ state: 'not-published', stands: 'not-published' }, mine)).toEqual([
      'Edit in workspace',
      'Discard',
    ])
    expect(labels({ state: 'scheduled', stands: 'scheduled' }, mine)).toEqual(['Discard'])
    expect(labels({ stands: 'staged' }, { ...mine, staged: true, mayPublish: true })).toEqual([
      'Edit in workspace',
    ])
    expect(labels({ stands: 'staged' }, { ...mine, staged: true, mayPublish: false })).toEqual([])
    const covered = { ...mine, staged: true, mayPublish: false, covered: true }
    expect(labels({ stands: 'staged' }, covered)).toEqual(['Edit in workspace'])
    expect(labels({ stands: 'waiting' }, { ...mine, sent: true })).toEqual(['View request'])
    expect(labels({}, { ...mine, member: false })).toEqual([])
    expect(labels({}, undefined)).toEqual([])
  })

  test('is Undo once it is published, for whoever may', () => {
    const published = { state: 'published', stands: 'published' }
    expect(labels({ ...published, mayUndo: true })).toEqual(['Undo'])
    expect(labels({ ...published, mayUndo: false })).toEqual([])
    expect(labels({ state: 'undone', stands: 'undone', mayUndo: true })).toEqual([])
  })

  test('the button that was “Open to work in” says what the page’s does', () => {
    expect(SCHEDULING_WORDS.workIn).toBe('Edit in workspace')
  })
})

describe('an item', () => {
  const item = (more: object) => ({
    key: 'k1',
    kind: 'document',
    name: 'Prices',
    did: 'edited',
    path: ['Home', 'Services'],
    ...more,
  })
  const user = { allowedSections: ['Crombolo.Section.Pages'], hasDocumentRootAccess: true }
  const shown = (more: object, waits = false) => itemRow(item(more), { user, waits })

  test('says where it is', () => {
    expect(placeOf(item({}))).toBe('Home / Services')
    expect(placeOf(item({ path: [] }))).toBe('')
    expect(placeOf(item({ kind: 'media', path: ['Documents'] }))).toBe('Media / Documents')
    expect(placeOf(item({ kind: 'element', path: [] }))).toBe('Library')
    expect(placeOf(item({ below: 3 }))).toBe('Home / Services · with 3 below')
  })

  test('is tagged by what was done to it, and opens where it is', () => {
    const tag = (did: string, more = {}) => shown({ did, ...more }).tag.says
    expect(tag('edited')).toBe('Edited')
    expect(tag('new')).toBe('New')
    expect(tag('unpublished')).toBe('Unpublished')
    expect(tag('brought back')).toBe('Brought back')
    expect(tag('moved')).toBe('Moved')
    expect(tag('deleted')).toBe('Deleted')
    expect(tag('deleted', { forGood: true })).toBe('Deleted permanently')
    expect(shown({}).link).toEqual({
      label: 'Open',
      path: 'section/content/workspace/document/edit/k1',
    })
    expect(shown({ kind: 'media' }).link?.path).toBe('section/media/workspace/media/edit/k1')
    expect(shown({ kind: 'element' }).link?.path).toBe('section/library/workspace/element/edit/k1')
  })

  test('that is not on the site yet, or no longer, has no link; one in the recycle bin has that', () => {
    expect(shown({ did: 'new' }, true).link).toBeUndefined()
    expect(shown({ did: 'new' }).link?.label).toBe('Open')
    expect(shown({ did: 'deleted' }).link).toBeUndefined()
    expect(shown({ did: 'deleted', forGood: true }).link).toBeUndefined()
    expect(shown({ did: 'deleted', trashed: true }).link).toEqual({
      label: 'Recycle bin',
      path: 'section/content/workspace/document-recycle-bin-root',
    })
    // One edited then, and in the recycle bin since.
    expect(shown({ trashed: true }).link?.label).toBe('Recycle bin')
    expect(itemRow(item({ did: 'deleted', trashed: true }), { user: {} }).link).toBeUndefined()
    // Not deleted yet, it is where it was.
    expect(shown({ did: 'deleted' }, true).link?.label).toBe('Open')
  })

  test('a file opens where it is edited', () => {
    const row = itemRow({ path: 'css/site.css', kind: 'file', before: 'a', after: 'b' }, { user })
    expect(row).toMatchObject({
      name: 'css/site.css',
      tag: { says: 'Edited' },
      link: { label: 'Open', path: 'section/content/code' },
    })
    expect(
      itemRow({ path: 'a.css', kind: 'file', before: null, after: 'b' }, { user }).tag.says,
    ).toBe('New')
    const gone = itemRow({ path: 'a.css', kind: 'file', before: 'a', after: null }, { user })
    expect([gone.tag.says, gone.link]).toEqual(['Deleted', undefined])
  })

  test('that went for approval as it was published says so', () => {
    const row = itemRow(item({}), { user, forApproval: savedForApproval('["K1"]') })
    expect(row).toMatchObject({
      tag: { says: 'Sent for approval' },
      link: { path: 'section/inbox' },
    })
    expect(savedForApproval('not json')).toEqual(new Set())
  })
})

describe('what the server says of a workspace', () => {
  test('is said of a change on its page', () => {
    expect(aboutChange('This workspace is already approved.')).toBe(
      'This change is already approved.',
    )
    expect(aboutChange('No workflow covers this workspace: publish it instead.')).toBe(
      'No workflow covers this change: publish it instead.',
    )
    expect(aboutChange(undefined)).toBeUndefined()
  })
})

describe('when it was published, in Scheduling (stories 1117 and 1149)', () => {
  const by = { key: 'tom', name: 'Tom Reyes' }
  const published = change({
    state: 'published',
    stands: 'published',
    finishedAt: '2026-12-28T09:00:00Z',
    publishedBy: by,
  })
  const until = '2027-01-31T18:00:00Z'
  const lines = (view: object) =>
    schedulingLines({ published: publishedTimes(published, view) }, { now: NOW, timeZone: 'UTC' })

  test('says until when it is up, published at a time or not', () => {
    expect(lines({ until })).toEqual({
      says: 'Published 28 Dec, 09:00',
      until: '31 Jan, 18:00',
      by,
    })
    const wentLive = { at: '2026-12-28T09:00:00Z', by: { key: 'p', name: 'Priya Nair' } }
    expect(lines({ until, wentLive })).toMatchObject({
      until: '31 Jan, 18:00',
      by: { name: 'Priya Nair' },
    })
  })

  test('has the pages it passed over', () => {
    expect(publishedTimes(published, { passedOver: ['Winter'] })).toMatchObject({
      at: '2026-12-28T09:00:00Z',
      passedOver: ['Winter'],
    })
  })

  test('is left out of any other, and once undone', () => {
    expect(publishedTimes(published, {})).toBeUndefined()
    expect(publishedTimes(published, undefined)).toBeUndefined()
    expect(publishedTimes({ ...published, stands: 'undone' }, { until })).toBeUndefined()
  })
})
