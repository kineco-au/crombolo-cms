/**
 * Stories 289, 385 and 419: the menu under Content offers each place a user holds,
 * each a grant of its own at an address under Content, what a workspace holds, and
 * knows which place a page belongs to. In a workspace it takes the workspace's colour.
 */
import { describe, expect, test } from 'bun:test'
import {
  activeItem,
  CHANGES,
  movedPath,
  stripItems,
} from '../packages/backoffice-host/plugin/content-strip-items.js'

const CONTENT = 'Umb.Section.Content'
const PAGES = 'Crombolo.Section.Pages'
const MEDIA = 'Umb.Section.Media'
const SETTINGS = 'Umb.Section.Settings'
const APPROVALS = 'Crombolo.Section.Approvals'
const STRUCTURE = 'Crombolo.Section.Types'
const CODE = 'Crombolo.Section.Code'
const LIBRARY = 'Umb.Section.Library'
const TRANSLATION = 'Umb.Section.Translation'
const EVERY = [CONTENT, PAGES, MEDIA, LIBRARY, TRANSLATION, APPROVALS, STRUCTURE, CODE]
const labels = (user: Parameters<typeof stripItems>[0]) => stripItems(user).map((i) => i.label)

describe('what the menu offers', () => {
  test('every place a workspace holds, to an administrator, editing first; no Approvals', () => {
    const items = stripItems({ allowedSections: [...EVERY, SETTINGS], isAdmin: true })
    expect(items.map((i) => [i.label, i.path])).toEqual([
      ['Content', 'section/content'],
      ['Media', 'section/content/media'],
      ['Library', 'section/content/library'],
      ['Components', 'section/content/structure'],
      ['Translation', 'section/content/translation'],
    ])
  })

  test('only the places someone holds; Settings opens none of them', () => {
    expect(labels({ allowedSections: [CONTENT, PAGES, MEDIA], isAdmin: false })).toEqual([
      'Content',
      'Media',
    ])
    expect(labels({ allowedSections: [CONTENT, MEDIA, CODE], isAdmin: false })).toEqual([
      'Media',
      'Components',
    ])
    expect(labels({ allowedSections: [CONTENT, PAGES, SETTINGS], isAdmin: false })).toEqual([])
  })

  test('no place opens on Forms: designing them is Components’ (story 542)', () => {
    const user = {
      allowedSections: [CONTENT, PAGES, 'Crombolo.Section.Forms'],
      fallbackPermissions: ['Crombolo.FormEntry.Read'],
      isAdmin: false,
    }
    expect(labels(user)).toEqual([])
  })

  test('Components is for whoever has Code (854)', () => {
    const user = { allowedSections: [CONTENT, PAGES, CODE], isAdmin: false }
    expect(stripItems(user).map((item) => [item.label, item.path])).toEqual([
      ['Content', 'section/content'],
      ['Components', 'section/content/structure'],
    ])
    expect(labels({ allowedSections: [CONTENT, PAGES, MEDIA, STRUCTURE], isAdmin: false })).toEqual(
      ['Content', 'Media'],
    )
  })

  test('nothing, to someone with one place to open', () => {
    expect(labels({ allowedSections: [CONTENT, PAGES], isAdmin: false })).toEqual([])
    expect(labels({ allowedSections: [], isAdmin: false })).toEqual([])
    expect(labels(undefined)).toEqual([])
  })

  test('with workspaces on, that one place is offered, as the way back from Workspaces', () => {
    const one = { allowedSections: [CONTENT, PAGES], isAdmin: false }
    expect(stripItems(one, true).map((item) => item.label)).toEqual(['Content'])
    expect(stripItems({ allowedSections: [], isAdmin: false }, true)).toEqual([])
  })

  test('Changes is a place of its own beside Workspaces (story 1149)', () => {
    expect(CHANGES).toEqual({ label: 'Changes', path: 'section/content/changes' })
    expect(activeItem(CHANGES.path)).toBe('Changes')
    expect(activeItem('section/content/workspaces')).toBe('Workspaces')
  })
})

describe('where a page belongs', () => {
  test.each([
    ['section/content', 'Content'],
    ['section/content/workspace/document/edit/1', 'Content'],
    ['section/content/media', 'Media'],
    ['section/content/media/workspace/media/edit/1', 'Media'],
    ['section/content/library', 'Library'],
    ['section/content/library/workspace/element/edit/1', 'Library'],
    ['section/content/translation', 'Translation'],
    ['section/content/translation/workspace/language/edit/en', 'Translation'],
    ['section/content/structure', 'Components'],
    ['section/content/structure/workspace/document-type/edit/1', 'Components'],
    ['section/content/structure/forms/entries', 'Components'],
    ['section/content/structure/workflows', 'Components'],
    ['section/content/code', 'Components'],
    ['section/content/code/workspace/stylesheet/edit/1', 'Components'],
    ['section/content/workspaces', 'Workspaces'],
    ['section/content/dashboard/home', 'Content'],
  ])('%s is %s', (path, item) => {
    expect(activeItem(path)).toBe(item)
  })

  test.each(['home', 'section/settings', 'section/settings/dashboard/logs', 'section/inbox'])(
    '%s is none of them',
    (path) => {
      expect(activeItem(path)).toBeUndefined()
    },
  )
})

describe('addresses that moved (stories 542, 855)', () => {
  test.each([
    ['section/content/forms/view/entries', 'section/inbox/view/entries'],
    ['section/content/structure/forms/entries', 'section/inbox/view/entries'],
    ['section/content/forms/view/workflows', 'section/settings/dashboard/workflows'],
    // Story 674: workflows are a Settings card.
    ['section/content/structure/workflows', 'section/settings/dashboard/workflows'],
    ['section/content/forms', 'section/content/structure/forms'],
    ['section/content/forms/view/forms', 'section/content/structure/forms'],
    ['section/content/forms/workspace/form/edit/1', 'section/content/structure/forms'],
    // Story 855: Data is Custom tables.
    ['section/data', 'section/tables'],
    ['section/data/table/site/orders', 'section/tables/table/site/orders'],
    ['live/section/data', 'live/section/tables'],
    ['live/section/data/table/acme.tasks/a%20b', 'live/section/tables/table/acme.tasks/a%20b'],
  ])('%s goes to %s', (path, moved) => {
    expect(movedPath(path)).toBe(moved)
  })

  test.each([
    'section/content',
    'section/content/structure/forms',
    'section/content/structure/forms/edit/1',
    'section/content/formsets',
    'section/inbox',
    'section/tables',
    'section/database',
  ])('%s stays where it is', (path) => {
    expect(movedPath(path)).toBeUndefined()
  })
})
