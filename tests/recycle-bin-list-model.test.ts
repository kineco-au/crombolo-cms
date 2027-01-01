/** Story 1154: the recycle bin's list, an item of it and what is asked, as the back office words them. */
import { describe, expect, test } from 'bun:test'
import {
  BINS,
  binFacts,
  binOfType,
  binPath,
  binRow,
  deleteAsk,
  emptyAsk,
  hiddenSays,
  itemPath,
  leftSays,
  nothingSays,
  placeSays,
  restoreAsk,
  restoredSays,
  seesSays,
  typeOf,
  wentRows,
} from '../packages/backoffice-host/plugin/recycle-bin-list-model.js'

const NOW = Date.parse('2026-12-30T12:00:00Z')
const at = { me: 'me', timeZone: 'UTC', now: NOW }
const maya = { key: 'maya', name: 'Maya Chen' }
const item = (more: object = {}) => ({
  key: 'k1',
  name: 'Rigging',
  kind: 'content',
  trashedAt: '2026-12-22T14:05:00Z',
  by: maya,
  place: { names: ['Home', 'Services'], gone: false },
  below: 2,
  goesAt: '2027-01-21T11:00:00Z',
  went: [],
  wentHidden: 0,
  may: { restore: true, delete: true },
  ...more,
})
const row = (more?: object) => binRow(item(more), at)

describe('a row of the recycle bin', () => {
  test('says what it is, where it was, how many went with it, who and when, and when it goes', () => {
    expect(row()).toEqual({
      name: 'Rigging',
      path: 'section/content/workspace/document/edit/k1',
      about: 'Page · Home / Services · with 2 below',
      by: maya,
      when: { iso: '2026-12-22T14:05:00Z', says: '22 Dec, 14:05' },
      left: '22 days left',
      tags: [],
    })
  })

  test('leaves out what isn’t so', () => {
    expect(row({ below: 0 }).about).toBe('Page · Home / Services')
    expect(row({ below: 0, place: { names: [], gone: false } }).about).toBe('Page · Top level')
    expect(row({ below: 0, place: { names: [], gone: true } }).about).toBe('Page')
    expect(row({ goesAt: null }).left).toBe('')
    expect(row({ trashedAt: null, by: null })).toMatchObject({ when: null, by: null })
  })

  test('names oneself You', () => {
    expect(row({ by: { key: 'ME', name: 'Priya' } }).by).toEqual({ key: 'ME', name: 'You' })
  })

  test('is tagged by what stands in its way', () => {
    const tags = (more: object) => row(more).tags.map(({ says }: { says: string }) => says)
    expect(tags({ restoring: true })).toEqual(['Being restored'])
    expect(tags({ edited: true })).toEqual(['Edited in a workspace'])
    expect(tags({ place: { names: [], gone: true } })).toEqual(['Its place is gone'])
    expect(tags({ typeGone: ['Article'] })).toEqual(['Its type is gone'])
  })

  test('names a place only as far as its reader may open it', () => {
    expect(placeSays(['Home', null, 'Services'])).toBe('Home / … / Services')
    expect(placeSays(['Home', null])).toBe('A place you can’t open')
  })

  test('counts the days left, none of them past', () => {
    const left = (iso: string) => leftSays(iso, NOW)
    expect(left('2026-12-31T12:00:00Z')).toBe('1 day left')
    expect(left('2026-12-30T12:00:00Z')).toBe('Goes today')
    expect(left('2026-12-01T12:00:00Z')).toBe('Goes today')
    expect(leftSays(null, NOW)).toBe('')
  })
})

describe('where it leads', () => {
  test('each kind to its own screen, and its bin to its section’s', () => {
    expect(itemPath({ kind: 'media', key: 'k' })).toBe(
      'section/content/media/workspace/media/edit/k',
    )
    expect(itemPath({ kind: 'library', key: 'k', folder: true })).toBe(
      'section/content/library/workspace/element-folder/edit/k',
    )
    expect(typeOf({ kind: 'library', folder: true })).toBe('element-folder')
    expect(binPath('library')).toBe('section/content/library/workspace/element-recycle-bin-root')
  })

  test('a type of item, its folder and its bin are of one bin', () => {
    for (const { kind, entityType } of BINS)
      for (const type of [entityType, `${entityType}-folder`, `${entityType}-recycle-bin-root`])
        expect(binOfType(type)?.kind).toBe(kind)
    expect(binOfType('member')).toBeUndefined()
  })
})

describe('the list', () => {
  const one = { items: [item()], hidden: 0 }
  test('says when it is empty, or nothing was found', () => {
    expect(nothingSays({ items: [], hidden: 0 }, '')).toBe('Your recycle bin is empty')
    expect(nothingSays({ items: [], hidden: 0 }, 'rig')).toBe('Nothing found')
    expect(nothingSays(one, 'rig')).toBe('')
    expect(nothingSays({ items: [], hidden: 2 }, '')).toBe('')
  })

  test('says how many its reader can’t open', () => {
    expect(hiddenSays({ ...one, hidden: 2 })).toBe('2 more you can’t open')
    expect(hiddenSays({ items: [], hidden: 2 })).toBe('2 you can’t open')
    expect(hiddenSays(one)).toBe('')
  })
})

describe('an item of it', () => {
  const facts = (more?: object) => {
    const said = binFacts(item(more), at)
    return {
      tags: said.tags.map(({ says }: { says: string }) => says),
      facts: said.facts.map(({ label, says }: { label: string; says: string }) => [label, says]),
    }
  }
  test('says when it was deleted, what it was in and when it goes', () => {
    expect(facts()).toEqual({
      tags: ['In the recycle bin'],
      facts: [
        ['Deleted', '22 Dec, 14:05'],
        ['Was in', 'Home / Services'],
        ['Goes', '21 Jan, in 22 days'],
      ],
    })
    expect(binFacts(item({ change: 'c1' }), at).change).toBe('c1')
    expect(facts({ goesAt: null, place: { names: [], gone: true } })).toEqual({
      tags: ['In the recycle bin', 'Its place is gone'],
      facts: [['Deleted', '22 Dec, 14:05']],
    })
  })

  test('that went with another says which, and leads to it', () => {
    const said = binFacts(item({ with: { key: 'top', name: 'Home' } }), at).facts[0]
    expect(said).toEqual({
      label: 'Deleted with',
      says: 'Home',
      path: 'section/content/workspace/document/edit/top',
    })
    expect(binFacts(item({ with: { key: 'top', name: null } }), at).facts[0]).toEqual({
      label: 'Deleted with',
      says: 'Something you can’t open',
    })
  })

  test('lists what went with it, and how many more', () => {
    const went = [{ key: 'b', name: 'Shelf', folder: true }]
    expect(wentRows(item({ kind: 'library', went, wentHidden: 3 }))).toEqual({
      rows: [
        {
          name: 'Shelf',
          noun: 'Folder',
          path: 'section/content/library/workspace/element-folder/edit/b',
        },
      ],
      more: '3 more',
    })
  })
})

describe('what is asked', () => {
  const plan = {
    back: { key: 'p', names: ['Home', 'Services'], gone: false, may: true },
    below: 2,
    sees: { everyone: true },
  }
  test('restoring: where it was, unpublished, and who will see it', () => {
    expect(restoreAsk('Rigging', plan)).toEqual({
      title: 'Restore Rigging?',
      back: 'Home / Services, where it was',
      gone: undefined,
      rows: [
        { label: 'Comes back', says: 'Unpublished, with 2 below' },
        { label: 'Who will see it', says: 'Everyone' },
      ],
    })
  })

  test('restoring: another place where its own is gone, or isn’t theirs to restore to', () => {
    const gone = { ...plan, back: { key: null, names: [], gone: true, may: false }, sees: null }
    expect(restoreAsk('Rigging', gone)).toMatchObject({
      back: undefined,
      gone: 'What it was in is gone. Name another place.',
      rows: [{ label: 'Comes back' }],
    })
    const shut = { ...plan, back: { ...plan.back, may: false } }
    expect(restoreAsk('Rigging', shut)).toMatchObject({ back: undefined, gone: undefined })
  })

  test('restoring media, which has no draft: it is live at once', () => {
    expect(restoreAsk('Crane', { ...plan, below: 0, live: true }).rows[0]?.says).toBe('Live')
  })

  test('who will see it, by its groups and members', () => {
    expect(seesSays({ groups: ['Friends'], members: 0 })).toBe('Friends')
    expect(seesSays({ groups: ['Friends', 'Staff'], members: 2 })).toBe(
      'Friends, Staff and 2 members',
    )
    expect(seesSays({ groups: [], members: 1 })).toBe('1 member')
    expect(seesSays({ signedIn: true })).toBe('All members')
    expect(seesSays({ nobody: true })).toBe('Nobody')
    expect(seesSays(null)).toBe('')
  })

  test('what was restored says where', () => {
    expect(restoredSays(['Home', 'Services'])).toBe('Restored to Home / Services')
    expect(restoredSays([])).toBe('Restored to the top level')
  })

  test('deleting and emptying say what goes', () => {
    const went = [{ key: 'b', name: 'Ropes' }]
    expect(deleteAsk(item({ went }))).toMatchObject({
      title: 'Delete Rigging?',
      rows: [{ name: 'Ropes', noun: 'Page' }],
      more: '',
    })
    expect(deleteAsk(item()).note).toBeUndefined()
    expect(deleteAsk(item({ edited: true })).note).toBe('Edited in a workspace')
    const title = 'Empty the recycle bin?'
    expect(emptyAsk('content', { total: 22, hidden: 0 })).toEqual({
      title,
      rows: [{ label: 'Pages', says: '22' }],
    })
    expect(emptyAsk('content', { total: 22, hidden: 2 })).toEqual({
      title,
      rows: [
        { label: 'Pages', says: '22' },
        { label: '2 you can’t open', says: 'Stay' },
      ],
    })
    expect(emptyAsk('content', { total: 22, hidden: 2, held: 1 })).toEqual({
      title,
      rows: [
        { label: 'Pages', says: '21' },
        { label: '3 you can’t open or delete', says: 'Stay' },
      ],
    })
  })
})
