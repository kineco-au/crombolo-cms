/**
 * Story 582: the page's own editor in the preview's Page tools, opened at a field, its tab and the
 * blocks it is in, step by step, and who its frame and the panel listen to. No browser.
 */
import { describe, expect, test } from 'bun:test'

const PLUGIN = '../packages/backoffice-host/plugin'
// biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
type Loose = any
const { askedIn, blockPath, placeOfBlock, placeOfField, tabPath } = (await import(
  `${PLUGIN}/page-editor-model.js`
)) as Loose
const { PageEditorOpening } = (await import(`${PLUGIN}/page-editor-opening.js`)) as Loose
const { editorIn, panelOf } = (await import(`${PLUGIN}/page-editor-told.js`)) as Loose

const PAGE = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const SECTION = '/crombolo/section/page-editor'

const TYPES = [
  {
    containers: [
      { id: 't1', type: 'Tab', name: 'House Style', parent: null },
      { id: 'g1', type: 'Group', name: 'Words', parent: { id: 't1' } },
      { id: 'g2', type: 'Group', name: 'Loose', parent: null },
    ],
    properties: [
      { unique: 'id-heading', alias: 'heading', container: { id: 'g1' } },
      { alias: 'sections', container: { id: 't1' } },
      { alias: 'notes', container: { id: 'g2' } },
      { alias: 'bare', container: null },
    ],
  },
]

describe('where a field is', () => {
  test('in the tab its group is in, or in none', () => {
    expect(placeOfField(TYPES, 'heading')).toBe('tab/house-style')
    expect(placeOfField(TYPES, 'sections')).toBe('tab/house-style')
    expect(placeOfField(TYPES, 'notes')).toBe('root')
    expect(placeOfField(TYPES, 'bare')).toBe('root')
    expect(placeOfField(TYPES, 'gone')).toBeUndefined()
  })

  test("a tab's address is the one its editor gives it", () => {
    expect(tabPath("Baker's  notes (new)")).toBe('tab/bakers-notes--new-')
    expect(tabPath('Été')).toBe('tab/%C3%A9t%C3%A9')
  })
})

describe('where a block is', () => {
  test('in a list, by the place it has there', () => {
    const value = {
      layout: { 'Umbraco.BlockList': [{ contentKey: 'a', key: 'place-a' }, { contentKey: 'b' }] },
    }
    expect(placeOfBlock(value, 'a')).toEqual({ above: [], key: 'place-a' })
    expect(placeOfBlock(value, 'b')).toEqual({ above: [], key: 'b' })
    expect(placeOfBlock(value, 'c')).toBeUndefined()
    expect(placeOfBlock(undefined, 'a')).toBeUndefined()
  })

  test("in a grid's area, below the block that has it", () => {
    const value = {
      layout: {
        'Umbraco.BlockGrid': [
          { contentKey: 'row', areas: [{ key: 'left', items: [{ contentKey: 'card' }] }] },
        ],
      },
    }
    const place = placeOfBlock(value, 'card')
    expect(place).toEqual({ above: ['row', 'left'], key: 'card' })
    expect(blockPath(['en', 'grid'], place)).toBe(
      'modal/umb-modal-workspace/en/grid/row/left/block/edit/card',
    )
  })

  test('in rich text', () => {
    const value = { markup: '', blocks: { layout: { 'Umbraco.RichText': [{ contentKey: 'a' }] } } }
    expect(placeOfBlock(value, 'a')).toEqual({ above: [], key: 'a' })
  })
})

/** The back office's part: what is open follows from the address, as its routes do. */
function office({ value = {} as Loose, late = false } = {}) {
  let path = SECTION
  const visited: string[] = []
  const pageLevel = (unique: string) => ({
    at: () => `${SECTION}/document/edit/${unique}`,
    types: () => TYPES,
    value: (alias: string) => value[alias],
    isFor: (target: Loose) => target.unique === unique,
    variant: (culture: string | null) => culture ?? 'invariant',
  })
  const opening = new PageEditorOpening({
    here: () => path,
    go: (to: string) => {
      visited.push(to)
      path = to
      if (late) setTimeout(follow, 20)
      else follow()
    },
  })
  const follow = () => {
    const unique = /edit\/([^/]+)/.exec(path)?.[1] as string
    if (!opening.levels[0]?.isFor({ unique })) opening.opened(0, pageLevel(unique))
    const keys = [...path.matchAll(/block\/edit\/([^/]+)/g)].map((match) => match[1])
    for (const [index, key] of keys.entries())
      if (opening.levels[index + 1]?.key !== key)
        opening.opened(index + 1, {
          key,
          content: () => key,
          name: () => key,
          types: () => TYPES,
          value: (alias: string) => value[key as string]?.[alias],
        })
    if (opening.levels.length > keys.length + 1) opening.closed(opening.levels[keys.length + 1])
  }
  return { opening, visited, at: () => path }
}

const list = (...keys: string[]) => ({
  layout: { 'Umbraco.BlockList': keys.map((contentKey) => ({ contentKey })) },
})

describe('opening what a click names', () => {
  test("a page's field, in its tab and language", async () => {
    const { opening, at } = office()
    await opening.show({ unique: PAGE, culture: 'fr', field: 'heading' })
    expect(at()).toBe(`${SECTION}/document/edit/${PAGE}/fr/view/content/tab/house-style`)
    expect(opening.chosen).toMatchObject({ depth: 0, alias: 'heading' })
  })

  test('a field of a block in a block, once each is open', async () => {
    const { opening, at } = office({
      value: { sections: list('one', 'two'), two: { sections: list('deep') } },
      late: true,
    })
    await opening.show({
      unique: PAGE,
      culture: null,
      blocks: [
        { field: 'sections', key: 'two' },
        { field: 'sections', key: 'deep' },
      ],
      field: 'notes',
    })
    expect(at()).toBe(
      `${SECTION}/document/edit/${PAGE}/invariant/view/content/tab/house-style` +
        '/modal/umb-modal-workspace/invariant/sections/block/edit/two/view/content/tab/house-style' +
        '/modal/umb-modal-workspace/sections/block/edit/deep/view/content/root',
    )
    expect(opening.chosen).toMatchObject({ depth: 2, alias: 'notes' })
    expect(opening.state.blocks.map((block: Loose) => block.key)).toEqual(['two', 'deep'])
  })

  test('another block of the list closes the first', async () => {
    const { opening, visited } = office({ value: { sections: list('one', 'two') } })
    const blockOf = (key: string) => ({
      unique: PAGE,
      culture: null,
      blocks: [{ field: 'sections', key }],
    })
    await opening.show(blockOf('one'))
    const before = visited.length
    await opening.show(blockOf('two'))
    expect(visited[before]).toEndWith('/view/content/tab/house-style')
    expect(opening.levels.map((level: Loose) => level.key)).toEqual([undefined, 'two'])
    expect(opening.chosen).toBeUndefined()
  })

  test("the page's own editor closes the block open in it", async () => {
    const { opening, at } = office({ value: { sections: list('one') } })
    await opening.show({
      unique: PAGE,
      culture: null,
      blocks: [{ field: 'sections', key: 'one' }],
    })
    await opening.show({ unique: PAGE, culture: null })
    // On the tab the block was opened from.
    expect(at()).toBe(`${SECTION}/document/edit/${PAGE}/invariant/view/content/tab/house-style`)
    expect(opening.levels).toHaveLength(1)
  })

  test('a field is known by its id, as the panel names it', async () => {
    const { opening } = office({ value: {} })
    await opening.show({ unique: PAGE, culture: null, field: 'id-heading' })
    expect(opening.chosen).toMatchObject({ depth: 0, alias: 'heading' })
  })

  test('a block since deleted leaves the field it was in', async () => {
    const { opening } = office({ value: { sections: list('one') } })
    await opening.show({
      unique: PAGE,
      culture: null,
      blocks: [{ field: 'sections', key: 'gone' }],
      field: 'heading',
    })
    expect(opening.chosen).toMatchObject({ depth: 0, alias: 'sections' })
  })

  test('a second click before the first is open is the one shown', async () => {
    const { opening } = office({ late: true })
    const first = opening.show({ unique: PAGE, culture: null, field: 'heading' })
    await opening.show({ unique: OTHER, culture: null, field: 'notes' })
    await first
    expect(opening.levels[0].isFor({ unique: OTHER })).toBe(true)
    expect(opening.chosen).toMatchObject({ alias: 'notes' })
  })
})

describe('who is heard', () => {
  const windowOf = (origin: string) => {
    const heard: Array<(event: Loose) => void> = []
    const sent: Loose[] = []
    return {
      location: { origin },
      sent,
      addEventListener: (_: string, listener: Loose) => heard.push(listener),
      removeEventListener: () => {},
      postMessage: (data: Loose, to: string) => sent.push({ data, to }),
      say: (event: Loose) => {
        for (const listener of heard) listener(event)
      },
      parent: undefined as Loose,
    }
  }
  const target = { unique: PAGE, culture: null }
  const show = { crombolo: 'page-editor', does: 'show', target }

  test('the editor hears the panel alone, on its own origin', () => {
    const on = windowOf('https://cms.test')
    on.parent = windowOf('https://cms.test')
    const shown: Loose[] = []
    let left = 0
    panelOf({ show: (asked: Loose) => shown.push(asked), leave: () => left++ }, on)
    on.say({ source: {}, origin: 'https://cms.test', data: show })
    on.say({ source: on.parent, origin: 'https://evil.test', data: show })
    expect(shown).toEqual([])
    on.say({ source: on.parent, origin: 'https://cms.test', data: show })
    expect(shown).toEqual([target])
    on.say({ source: {}, origin: 'https://cms.test', data: { ...show, does: 'leave' } })
    expect(left).toBe(0)
    on.say({ source: on.parent, origin: 'https://cms.test', data: { ...show, does: 'leave' } })
    expect(left).toBe(1)
    // The panel in a window of its own is spoken for by the preview that opened it.
    on.parent.opener = windowOf('https://cms.test')
    on.say({ source: on.parent.opener, origin: 'https://cms.test', data: show })
    expect(shown).toHaveLength(2)
  })

  test('the panel hears its own frame alone', () => {
    const on = windowOf('https://cms.test')
    const contentWindow = windowOf('https://cms.test')
    const heard: Loose[] = []
    const editor = editorIn(
      { frame: () => ({ contentWindow }), heard: (said: Loose) => heard.push(said) },
      on,
    )
    const data = { crombolo: 'page-editor', does: 'open' }
    on.say({ source: {}, origin: 'https://cms.test', data })
    on.say({ source: contentWindow, origin: 'https://evil.test', data })
    on.say({ source: contentWindow, origin: 'https://cms.test', data: { does: 'open' } })
    expect(heard).toEqual([])
    on.say({ source: contentWindow, origin: 'https://cms.test', data })
    expect(heard).toEqual([data])
    editor.ask('show', { target })
    expect(contentWindow.sent).toEqual([{ data: show, to: 'https://cms.test' }])
  })

  test('nothing but a page and its blocks can be asked for', () => {
    expect(askedIn(show)).toEqual(target)
    expect(askedIn({ ...show, target: { unique: '../user' } })).toBeUndefined()
    expect(
      askedIn({ ...show, target: { unique: PAGE, blocks: [{ field: 'a', key: '../x' }] } }),
    ).toBeUndefined()
    expect(askedIn({ ...show, crombolo: 'developer-tools' })).toBeUndefined()
  })
})
