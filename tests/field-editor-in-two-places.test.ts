/**
 * Stories 1130 and 1131: a field a workspace and Main keep by different editors loses nothing when
 * Main's becomes the workspace's, nor when a workspace that left it alone is published.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

const served: OperationsSite[] = []
afterEach(async () => {
  while (served.length > 0) await served.pop()?.close()
})

const TEXT = 'Umbraco.TextBox'
const LONG_TEXT = 'Umbraco.TextArea'
const NUMBER = 'Umbraco.Integer'
const LINES = 'Umbraco.MultipleTextstring'
const ONE_OF = 'Umbraco.RadioButtonList'
const TAGS = 'Umbraco.Tags'
const BLOCKS = 'Umbraco.BlockList'

interface Value {
  alias: string
  culture: string | null
  segment: string | null
  value: unknown
}
type Type = Record<string, unknown> & { properties: Array<ReturnType<typeof property>> }
type Item = Record<string, unknown> & { values: Value[] }

const dataType = (editorAlias: string, name: string, values: unknown[] = []) => ({
  name,
  editorAlias,
  editorUiAlias: `Umb.PropertyEditorUi.${editorAlias.replace('Umbraco.', '')}`,
  values,
})

/** An item with `words`, and `held` of a data type of its own: itself, or in a block. */
const PLACES = {
  'a page': { item: 'document', type: 'document-type', ref: 'documentType' },
  'a media item': { item: 'media', type: 'media-type', ref: 'mediaType' },
  'a Library item': { item: 'element', type: 'document-type', ref: 'documentType' },
  'a block': { item: 'document', type: 'document-type', ref: 'documentType' },
} as const
type Place = keyof typeof PLACES

async function site(editor: string, value: unknown, place: Place = 'a page', danish?: unknown) {
  const s = await operationsSite()
  served.push(s)
  const { item, type: types, ref } = PLACES[place]
  const inBlock = place === 'a block'
  const cultures: Array<string | null> = [null]
  if (danish !== undefined) {
    const { items } = await s.read<{ items: Array<{ isoCode: string }> }>('/language?skip=0&take=9')
    cultures.splice(0, 1, items[0]?.isoCode as string, 'da-DK')
    await s.ok('POST', '/language', {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
  }
  const varies = cultures.length > 1
  const makeData = async (alias: string, name: string, values?: unknown[]) =>
    s.keyOf(await s.ok('POST', '/data-type', { ...dataType(alias, name, values), parent: null }))
  const kept = await makeData(editor, 'Kept')
  const fields = [
    { ...property('words', 'Words'), variesByCulture: varies },
    { ...property('held', 'Held', kept), sortOrder: 1, variesByCulture: varies },
  ]
  const of = {
    ...PAGE,
    element: inBlock || place === 'a Library item',
    ...(place === 'a media item'
      ? ({ path: 'media-type', ref: 'mediaType', allowed: 'allowedMediaTypes' } as const)
      : {}),
  }
  const type = await makeType(s, of, undefined, { variesByCulture: varies, properties: fields })
  let itemType = type
  let list = ''
  if (inBlock) {
    list = await makeData(BLOCKS, 'List', [
      { alias: 'blocks', value: [{ contentElementTypeKey: type }] },
    ])
    itemType = await makeType(s, PAGE, undefined, {
      properties: [property('title', 'Title'), { ...property('list', 'List', list), sortOrder: 1 }],
    })
  }
  const block = crypto.randomUUID()
  const listOf = (values: Array<Record<string, unknown>>) => ({
    contentData: [{ key: block, contentTypeKey: type, values }],
    settingsData: [],
    expose: [{ contentKey: block, culture: null, segment: null }],
    layout: { [BLOCKS]: [{ contentKey: block }] },
  })
  const words = (value: string): Value[] =>
    cultures.map((culture) => ({
      alias: inBlock ? 'title' : 'words',
      culture,
      segment: null,
      value,
    }))
  const held = (value: unknown, by: string): Value[] =>
    inBlock
      ? [
          {
            alias: 'list',
            culture: null,
            segment: null,
            value: listOf([
              { alias: 'held', culture: null, segment: null, editorAlias: by, value },
            ]),
          },
        ]
      : cultures.map((culture) => ({
          alias: 'held',
          culture,
          segment: null,
          value: culture === 'da-DK' ? danish : value,
        }))
  const make = async (
    values: Value[],
    name: string,
    id: string = crypto.randomUUID(),
    here?: string,
  ) =>
    s.keyOf(
      await s.ok(
        'POST',
        `/${item}`,
        {
          id,
          [ref]: { id: itemType },
          parent: null,
          ...(item === 'document' ? { template: null } : {}),
          values,
          variants: cultures.map((culture) => ({ culture, segment: null, name })),
        },
        here,
      ),
    )
  const key = await make([...words('Some'), ...held(value, editor)], 'One')
  const path = `/${item}/${key}`
  const put = async (next: (now: Value[]) => Value[], here?: string) => {
    const now = await s.read<Item>(path, here)
    await s.ok('PUT', path, { ...now, values: next(now.values) }, here)
  }
  const publish = async (...workspaces: string[]) =>
    s.send('POST', `${WORKSPACES}/publish`, {
      workspaces,
      accept: [...ACCEPT, 'publishes-shared-draft', 'property-editor-changed'],
    })
  return {
    s,
    kept,
    makeData,
    /** An item under a key of its own, with `held` alone: there, or in Main. */
    twin: (id: string, value: unknown, by: string, here?: string) =>
      make(held(value, by), 'Twin', id, here),
    heldBy: async (id: string, here?: string) =>
      (await s.read<Item>(`/${item}/${id}`, here)).values.find((v) => v.alias === 'held')?.value,
    /** The page's type is given a list of blocks there, called `own`, with one that holds `value`. */
    ownBlocks: async (value: unknown, by: string, here: string) => {
      const now = await s.read<Type>(`/document-type/${itemType}`, here)
      const properties = [...now.properties, { ...property('own', 'Own', list), sortOrder: 2 }]
      await s.ok('PUT', `/document-type/${itemType}`, { ...now, properties }, here)
      await put(
        (values) => [...values, ...held(value, by).map((v) => ({ ...v, alias: 'own' }))],
        here,
      )
    },
    ownHeld: async (here?: string) => {
      const { values } = await s.read<Item>(path, here)
      const own = values.find((v) => v.alias === 'own')?.value as
        | { contentData: Array<{ values: Array<{ value: unknown }> }> }
        | undefined
      return own?.contentData[0]?.values[0]?.value
    },
    /** What `held` is; of the second language too where it has one. */
    held: async (here?: string) => {
      const { values } = await s.read<Item>(path, here)
      if (inBlock) {
        const list = values.find((v) => v.alias === 'list')?.value as
          | { contentData: Array<{ values: Array<{ value: unknown }> }> }
          | undefined
        return list?.contentData[0]?.values[0]?.value
      }
      const found = values.filter((v) => v.alias === 'held')
      return varies
        ? cultures.map((culture) => found.find((v) => v.culture === culture)?.value)
        : found[0]?.value
    },
    words: async () =>
      (await s.read<Item>(path)).values.find((v) => ['words', 'title'].includes(v.alias))?.value,
    write: (value: unknown, by: string, here?: string) =>
      put(
        (now) => [
          ...now.filter((v) => !['held', 'list'].includes(v.alias)),
          ...held(value, by).filter((v) => v.culture !== 'da-DK'),
          ...now.filter((v) => v.alias === 'held' && v.culture === 'da-DK'),
        ],
        here,
      ),
    /** Changes the text beside it alone. */
    besides: (here?: string) =>
      put(
        (now) => [...now.filter((v) => !['words', 'title'].includes(v.alias)), ...words('Other')],
        here,
      ),
    /** Gives the field's data type another editor. */
    editor: (alias: string, here?: string) =>
      s.ok('PUT', `/data-type/${kept}`, dataType(alias, 'Kept'), here),
    /** Gives the field another data type. */
    given: async (by: string, here?: string) => {
      const now = await s.read<Type>(`/${types}/${type}`, here)
      const properties = now.properties.map((p) =>
        p.alias === 'held' ? { ...p, dataType: { id: by } } : p,
      )
      await s.ok('PUT', `/${types}/${type}`, { ...now, properties }, here)
    },
    /** The workspace adds a field to the type, so it has its own copy of it. */
    more: async (here: string) => {
      const now = await s.read<Type>(`/${types}/${type}`, here)
      const added = { ...property('more', 'More'), sortOrder: 2 }
      await s.ok(
        'PUT',
        `/${types}/${type}`,
        { ...now, properties: [...now.properties, added] },
        here,
      )
    },
    publish,
    published: async (...workspaces: string[]) => {
      const answer = await publish(...workspaces)
      expect(answer.status, await answer.clone().text()).toBe(200)
    },
  }
}

describe(`what a workspace typed in a field it gave another editor, once Main’s has it too (${dialectUnderTest}, story 1130)`, () => {
  const PLACED = Object.keys(PLACES) as Place[]

  for (const place of PLACED)
    test(`${place}: published after another workspace, in one go`, async () => {
      const t = await site(TEXT, '5', place)
      const [first, second] = [await t.s.opened('First'), await t.s.opened('Second')]
      await t.s.make('document', 'Another', null, first)
      await t.editor(NUMBER, second)
      await t.write(9, NUMBER, second)
      await t.published(first, second)
      expect(await t.held()).toBe(9)
    })

  for (const place of PLACED)
    test(`${place}: another workspace made the same change and is published first`, async () => {
      const t = await site(TEXT, '5', place)
      const [first, second] = [await t.s.opened('First'), await t.s.opened('Second')]
      await t.editor(NUMBER, first)
      await t.editor(NUMBER, second)
      await t.write(9, NUMBER, second)
      await t.published(first)
      expect([await t.held(), await t.held(second)]).toEqual([5, 9])
      await t.besides(second)
      await t.published(second)
      expect([await t.held(), await t.words()]).toEqual([9, 'Other'])
    })

  for (const [from, to, was, typed] of [
    [TEXT, NUMBER, '5', 9],
    [LONG_TEXT, LINES, 'a\nb', ['c', 'd']],
  ] as const)
    test(`Main’s is given it, ${from} to ${to}, and changed back`, async () => {
      const t = await site(from, was)
      const here = await t.s.opened('Here')
      await t.editor(to, here)
      await t.write(typed, to, here)
      await t.editor(to)
      expect(await t.held(here)).toEqual(typed as never)
      await t.editor(from)
      expect([await t.held(), await t.held(here)]).toEqual([was, typed] as never)
      await t.published(here)
      expect(await t.held()).toEqual(typed as never)
    })

  test('Main’s is given it by another data type', async () => {
    const t = await site(TEXT, '5')
    const number = await t.makeData(NUMBER, 'Number')
    const here = await t.s.opened('Here')
    await t.given(number, here)
    await t.write(9, NUMBER, here)
    await t.given(number)
    expect([await t.held(), await t.held(here)]).toEqual([5, 9])
    await t.published(here)
    expect(await t.held()).toBe(9)
  })

  test('in the languages it was typed in, and Main’s in the others', async () => {
    const t = await site(TEXT, '5', 'a page', '6')
    const here = await t.s.opened('Here')
    await t.editor(NUMBER, here)
    await t.write(9, NUMBER, here)
    await t.editor(NUMBER)
    expect([await t.held(), await t.held(here)]).toEqual([
      [5, 6],
      [9, 6],
    ])
    await t.published(here)
    expect(await t.held()).toEqual([9, 6])
  })

  test('emptied there, it stays empty', async () => {
    const t = await site(TEXT, '5')
    const here = await t.s.opened('Here')
    await t.editor(NUMBER, here)
    await t.write(9, NUMBER, here)
    await t.write(null, NUMBER, here)
    await t.editor(NUMBER)
    expect(await t.held(here)).toBeUndefined()
    await t.published(here)
    expect(await t.held()).toBeUndefined()
  })
})

describe(`a field Main gave another editor, published from a workspace that has the old one (${dialectUnderTest}, story 1131)`, () => {
  /** A workspace with its own copy of the type; then Main’s field is given `to`, and holds `now`. */
  const behind = async (from: string, was: unknown, to: string, now: unknown, place?: Place) => {
    const t = await site(from, was, place)
    const other = await t.makeData(to, 'Given')
    const here = await t.s.opened('Here')
    await t.more(here)
    await t.besides(here)
    await t.given(other)
    await t.write(now, to)
    return { ...t, here }
  }

  for (const place of Object.keys(PLACES) as Place[]) {
    test(`${place}: what can’t be the old one’s is left as Main has it`, async () => {
      const t = await behind(ONE_OF, 'a', TAGS, ['a', 'b'], place)
      await t.published(t.here)
      expect([await t.held(), await t.words()]).toEqual([['a', 'b'], 'Other'])
    })

    test(`${place}: what can be is left in the new one’s form`, async () => {
      const t = await behind(LONG_TEXT, 'a', LINES, ['a', 'b'], place)
      await t.published(t.here)
      expect([await t.held(), await t.words()]).toEqual([['a', 'b'], 'Other'])
    })
  }

  test('published after another workspace that gave it, in one go', async () => {
    const t = await site(LONG_TEXT, 'a\nb')
    const lines = await t.makeData(LINES, 'Given')
    const [first, second] = [await t.s.opened('First'), await t.s.opened('Second')]
    await t.given(lines, first)
    await t.more(second)
    await t.besides(second)
    await t.published(first, second)
    expect([await t.held(), await t.words()]).toEqual([['a', 'b'], 'Other'])
  })

  for (const place of Object.keys(PLACES) as Place[])
    test(`${place}: what the workspace typed by the old one is published as the new one’s`, async () => {
      const t = await site(LONG_TEXT, 'a', place)
      const lines = await t.makeData(LINES, 'Given')
      const here = await t.s.opened('Here')
      await t.more(here)
      await t.given(lines)
      await t.write('c\nd', LONG_TEXT, here)
      expect(await t.held(here)).toBe('c\nd')
      await t.published(here)
      expect(await t.held()).toEqual(['c', 'd'])
    })

  test('what it typed that can’t be the new one’s stops the publish, and says why', async () => {
    const t = await site(TEXT, '5')
    const number = await t.makeData(NUMBER, 'Given')
    const here = await t.s.opened('Here')
    await t.more(here)
    await t.given(number)
    await t.write('five', TEXT, here)
    const answer = await t.publish(here)
    const said = await answer.text()
    expect(answer.status, said).toBe(409)
    expect(said).toContain('One')
    expect(said).toContain('not a number')
    expect([await t.held(), await t.held(here)]).toEqual([5, 'five'])
  })

  test('one it can’t read, from before it began, is left as Main has it', async () => {
    const t = await site(ONE_OF, 'a')
    const tags = await t.makeData(TAGS, 'Given')
    const here = await t.s.opened('Here')
    await t.more(here)
    await t.given(tags)
    await t.write(['a', 'b'], TAGS)
    await t.besides(here)
    expect(await t.held(here)).toBeUndefined()
    await t.published(here)
    expect([await t.held(), await t.words()]).toEqual([['a', 'b'], 'Other'])
  })

  test('one it can’t read, changed in Main since it began, is asked about once it types there', async () => {
    const t = await site(ONE_OF, 'a')
    const tags = await t.makeData(TAGS, 'Given')
    const here = await t.s.opened('Here')
    await t.more(here)
    await t.given(tags)
    await t.write(['a', 'b'], TAGS)
    await t.write('c', ONE_OF, here)
    await t.write(['d', 'e'], TAGS)
    const answer = await t.publish(here)
    expect(answer.status, await answer.clone().text()).toBe(409)
    expect(await t.held()).toEqual(['d', 'e'])
  })

  test('changed in Main and there, it is still asked about', async () => {
    const t = await behind(ONE_OF, 'a', TAGS, ['a', 'b'])
    await t.write('c', ONE_OF, t.here)
    const answer = await t.publish(t.here)
    expect(answer.status, await answer.clone().text()).toBe(409)
    expect(await t.held()).toEqual(['a', 'b'])
  })
})

describe(`converted once, wherever a workspace keeps it (${dialectUnderTest}, story 1142)`, () => {
  for (const place of ['a page', 'a media item', 'a Library item'] as const)
    for (const [from, was, typed] of [
      [LINES, ['a', 'b'], ['c', 'd']],
      [ONE_OF, 'a', ['c']],
    ] as const)
      test(`${place} made there and then in Main under one key, ${from} given ${TAGS}`, async () => {
        const t = await site(from, was, place)
        const here = await t.s.opened('Here')
        await t.editor(TAGS, here)
        const id = crypto.randomUUID()
        await t.twin(id, typed, TAGS, here)
        await t.twin(id, was, from)
        expect(await t.heldBy(id)).toEqual(was as never)
        expect(await t.heldBy(id, here)).toEqual(typed as never)
        await t.editor(TAGS)
        expect(await t.heldBy(id, here)).toEqual(typed as never)
      })

  test('a block in a field only the workspace has, whose own field Main gives another editor', async () => {
    const t = await site(ONE_OF, 'a', 'a block')
    const here = await t.s.opened('Here')
    await t.ownBlocks('b', ONE_OF, here)
    await t.editor(TAGS)
    expect([await t.held(here), await t.ownHeld(here)]).toEqual([['a'], ['b']])
    await t.published(here)
    expect([await t.held(), await t.ownHeld()]).toEqual([['a'], ['b']])
  })

  test('and one that nobody reads there before it is published', async () => {
    const t = await site(ONE_OF, 'a', 'a block')
    const here = await t.s.opened('Here')
    await t.ownBlocks('b', ONE_OF, here)
    await t.editor(TAGS)
    await t.published(here)
    expect([await t.held(), await t.ownHeld()]).toEqual([['a'], ['b']])
  })

  test('one there that can’t be converted refuses Main’s change, naming the page', async () => {
    const t = await site(TEXT, '5', 'a block')
    const here = await t.s.opened('Here')
    await t.ownBlocks('seven', TEXT, here)
    const answer = await t.s.send('PUT', `/data-type/${t.kept}`, dataType(NUMBER, 'Kept'))
    const said = await answer.text()
    expect(answer.status, said).toBe(409)
    expect(said).toContain('One')
    expect([await t.held(), await t.ownHeld(here)]).toEqual(['5', 'seven'])
  })

  test('one there whose type the workspace has its own copy of is converted by the publish', async () => {
    const t = await site(ONE_OF, 'a', 'a block')
    const tags = await t.makeData(TAGS, 'Tags')
    const here = await t.s.opened('Here')
    await t.more(here)
    await t.ownBlocks('b', ONE_OF, here)
    await t.given(tags)
    expect([await t.held(here), await t.ownHeld(here)]).toEqual(['a', 'b'])
    await t.published(here)
    expect([await t.held(), await t.ownHeld()]).toEqual([['a'], ['b']])
  })
})
