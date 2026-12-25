/**
 * Story 582: what a click on the preview opens in *Edit*, as the preview changes page and language
 * and is drawn again, and what *Data* and *Head* say to someone who edits pages. No browser.
 */
import { beforeEach, describe, expect, test } from 'bun:test'
import type { DeveloperReport, PageTools, PageToolsTarget } from '@crombolo/common'

const PLUGIN = '../packages/backoffice-host/plugin'
// biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
type Loose = any
const { PageToolsEdit } = (await import(`${PLUGIN}/page-tools-edit.js`)) as Loose
const { DeveloperToolsState } = (await import(`${PLUGIN}/developer-tools-state.js`)) as Loose
const { headShown, valuesShown } = (await import(`${PLUGIN}/page-tools-model.js`)) as Loose

const SHOP = 'AAAA0000-0000-4000-8000-000000000001'
const SETTINGS = 'aaaa0000-0000-4000-8000-000000000002'
const target = (more: Partial<PageToolsTarget> = {}): PageToolsTarget => ({
  kind: 'page',
  key: SHOP,
  culture: 'en-US',
  page: 'Shop',
  blocks: [],
  field: 'heading',
  name: 'Heading',
  ...more,
})
const HEADING = target()
const WORDS = target({
  blocks: [{ field: 'rows', key: 'b1', name: 'Card' }],
  field: 'words',
  name: 'Words',
})
const CARD = target({ blocks: WORDS.blocks, field: undefined, name: 'Card' })
const ADDRESS = target({ key: SETTINGS, page: 'Site settings', field: 'address', name: 'Address' })
const DRAWN: PageTools = {
  targets: [HEADING, WORDS, CARD, ADDRESS],
  marks: { 1: 0, 2: 2, 3: 1, 4: 3, 5: 0 },
  values: [],
  language: 'en-US',
  head: { missing: [], entries: [] },
}
const report = (page: object = {}, tools: Partial<PageTools> = {}) =>
  ({
    id: crypto.randomUUID(),
    page: { key: SHOP, name: 'Shop', culture: 'en-US', ...page },
    tools: { ...DRAWN, ...tools },
  }) as unknown as DeveloperReport

describe('Edit', () => {
  let edit: Loose
  let asked: Loose[]
  let outlined: Loose[]
  let reloaded: string[]
  let moved: Loose[]
  beforeEach(() => {
    asked = []
    outlined = []
    reloaded = []
    moved = []
    edit = new PageToolsEdit({
      page: { outline: (shown: Loose, more: Loose) => outlined.push([shown, more]) },
      ask: (does: string, more: Loose) => asked.push([does, more?.target]),
      changed: () => {},
      reload: (key: string) => reloaded.push(key),
      move: (workspace: Loose) => moved.push(workspace),
      restart: () => moved.push('restarted'),
    })
    edit.follow(report())
  })
  const wanted = () => asked.at(-1)[1]
  const open = (more = {}) =>
    edit.heard({
      does: 'open',
      unique: SHOP.toLowerCase(),
      type: 'document',
      name: 'Shop',
      ...more,
    })

  test('starts on the page, again for an editor that loads later', () => {
    const page = { type: 'document', unique: SHOP, culture: 'en-US', blocks: [] }
    expect(asked).toEqual([['show', page]])
    edit.heard({ does: 'ready' })
    expect(asked).toEqual([
      ['show', page],
      ['show', page],
    ])
  })

  test('opens the field, the block, or the page, by what is clicked', () => {
    edit.pick(1)
    expect(wanted()).toMatchObject({ unique: SHOP, field: 'heading', blocks: [] })
    edit.pick(3)
    expect(wanted()).toMatchObject({ field: 'words', blocks: [{ field: 'rows', key: 'b1' }] })
    edit.pick(2)
    expect(wanted()).toMatchObject({ blocks: [{ field: 'rows', key: 'b1' }] })
    expect(wanted().field).toBeUndefined()
    edit.pick(null)
    expect(wanted()).toMatchObject({ unique: SHOP, blocks: [] })
    expect(wanted().field).toBeUndefined()
  })

  test('outlines every part the field wrote', () => {
    edit.pick(1)
    expect(outlined.at(-1)[0].map(({ id, label }: Loose) => [id, label])).toEqual([
      [1, 'Heading'],
      [5, 'Heading'],
    ])
  })

  test('offers what another page holds, and opens it once asked to', () => {
    const before = asked.length
    edit.pick(4)
    expect(edit.elsewhere).toEqual(ADDRESS)
    expect(asked).toHaveLength(before)
    edit.show(edit.elsewhere)
    expect(edit.elsewhere).toBeUndefined()
    expect(wanted()).toMatchObject({ unique: SETTINGS, field: 'address' })
    open({ unique: SETTINGS, name: 'Site settings' })
    edit.pick(4)
    expect(edit.elsewhere).toBeUndefined()
  })

  test('takes no mark the report has not', () => {
    const before = asked.length
    edit.pick(99)
    edit.over(99)
    expect(asked).toHaveLength(before)
  })

  test('off, picks nothing', () => {
    edit.picking = false
    const before = asked.length
    edit.pick(1)
    expect(asked).toHaveLength(before)
  })

  test('stays where it is when the page is drawn again, its marks numbered anew', () => {
    edit.pick(3)
    const before = asked.length
    edit.follow(report({}, { targets: [ADDRESS, WORDS], marks: { 7: 1 } }))
    expect(asked).toHaveLength(before)
    edit.outline()
    expect(outlined.at(-1)[0]).toMatchObject([{ id: 7, label: 'Words' }])
  })

  test('goes with the preview to another page, and to another language of this one', () => {
    edit.pick(3)
    edit.follow(report({ culture: 'fr-FR' }))
    expect(wanted()).toMatchObject({ unique: SHOP, culture: 'fr-FR', blocks: [] })
    expect(edit.picked).toBeUndefined()
    edit.follow(report({ key: SETTINGS, culture: 'fr-FR' }))
    expect(wanted()).toMatchObject({ unique: SETTINGS, culture: 'fr-FR' })
  })

  test('draws the page again once what was typed is saved', () => {
    open({ changed: true })
    expect(reloaded).toEqual([])
    open({ changed: false })
    expect(reloaded).toEqual([SHOP.toLowerCase()])
    // Discarded, and another opened: nothing was saved.
    open({ changed: true })
    open({ unique: SETTINGS, changed: false })
    expect(reloaded).toHaveLength(1)
  })

  test('and the preview are in one workspace: each goes where the other does', async () => {
    const spring = { key: 'w1', name: 'Spring' }
    edit.heard({ does: 'moved', workspace: spring })
    expect(moved).toEqual([spring])
    edit.follow({ ...report(), workspace: spring })
    await Promise.resolve()
    expect(moved).toEqual([spring, 'restarted'])
    edit.follow({ ...report(), workspace: spring })
    await Promise.resolve()
    expect(moved).toHaveLength(2)

    // Moved from elsewhere with something unsaved, it asks first.
    open({ changed: true })
    edit.follow(report())
    edit.heard({ does: 'left', may: false })
    await Promise.resolve()
    expect(moved).toHaveLength(2)
  })

  test('may be left at once with nothing unsaved, else as the person answers', async () => {
    expect(await edit.mayLeave()).toBe(true)
    open({ changed: true })
    const stays = edit.mayLeave()
    expect(asked.at(-1)[0]).toBe('leave')
    edit.heard({ does: 'left', may: false })
    expect(await stays).toBe(false)
    const goes = edit.mayLeave()
    edit.heard({ does: 'left', may: true })
    expect(await goes).toBe(true)
  })

  test('says where it is, each step one that opens', () => {
    open({ blocks: [{ key: 'b1', name: 'Sourdough', field: 'rows', fieldName: 'Products' }] })
    expect(edit.path.map(({ name }: Loose) => name)).toEqual(['Shop', 'Products', 'Sourdough'])
    edit.show(edit.path[1].target)
    expect(wanted()).toMatchObject({ field: 'rows', blocks: [] })
    edit.show(edit.path[2].target)
    expect(wanted()).toMatchObject({ blocks: [{ field: 'rows', key: 'b1' }] })
  })
})

test('the page is in the mode of the tool shown', () => {
  const modes: string[] = []
  const state = new DeveloperToolsState({
    page: { mode: (mode: string) => modes.push(mode), outline: () => {} },
    read: async () => undefined,
    changed: () => {},
  })
  state.edit = { picking: true, outline: () => {} }
  state.shows('edit')
  state.pickFields()
  state.pickFields()
  state.shows('data')
  expect(modes).toEqual(['fields', 'off', 'fields', 'off'])
})

describe('Data', () => {
  const value = (more: object) => ({ name: 'A', text: 'a', from: 'own', target: 0, ...more })
  const shown = (values: object[], language: string | null = 'en-US') =>
    valuesShown(report({}, { values: values as PageTools['values'], language }))

  test('says where each value came from', () => {
    const { own } = shown([
      value({ culture: 'en-US' }),
      value({ culture: null }),
      value({ from: 'language', culture: 'fr-FR' }),
      value({ from: 'ancestor', page: 'Home' }),
      value({ from: 'default' }),
      value({ from: 'nothing', text: null }),
      value({ from: 'withheld', text: null }),
    ])
    expect(own.map(({ text, source }: Loose) => [text, source])).toEqual([
      ['a', 'This page'],
      ['a', 'All languages'],
      ['a', 'Fallback from French'],
      ['a', 'Fallback from Home'],
      ['a', 'Default'],
      ['Empty', undefined],
      ['Withheld', undefined],
    ])
  })

  test('names no language where there is none', () => {
    expect(shown([value({ culture: null })], null).own[0].source).toBe('This page')
  })

  test('lists what other pages hold apart, by the page', () => {
    const { own, others } = shown([value({}), value({ name: 'Address', target: 3 })])
    expect(own).toHaveLength(1)
    expect(others).toMatchObject([{ name: 'Address', page: 'Site settings', target: 3 }])
  })
})

test('Head says each thing in words, with the field that sets it', () => {
  const { missing, said } = headShown(
    report(
      {},
      {
        head: {
          missing: [{ kind: 'description', target: 1 }, { kind: 'sharing' }],
          entries: [
            { kind: 'title', text: 'Bread', target: 0 },
            { kind: 'language', name: 'en', text: '/en' },
            { kind: 'language', name: 'x-default', text: '/' },
            { kind: 'sharing', name: 'og:title', text: 'Bread', target: 0 },
            { kind: 'sharing', name: 'og:type', text: 'website' },
          ],
        },
      },
    ),
  )
  expect(missing).toEqual([
    { label: 'Description', target: 1 },
    { label: 'Sharing picture', target: undefined },
  ])
  expect(said).toEqual([
    { label: 'Title', text: 'Bread', target: 0, name: 'Heading' },
    { label: 'Languages', text: 'English' },
    { label: 'Sharing title', text: 'Bread', target: 0, name: 'Heading' },
  ])
})
