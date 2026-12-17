/**
 * Story 597: where a block shows, read from what its value says or leaves unsaid.
 */
import { describe, expect, test } from 'bun:test'
import { type BlockData, blockShownIn, sameBlocks, withBlocksExposed } from '@crombolo/core'
import { restoreBlockLanguage } from '@crombolo/data'

const shared = (key: string, value: unknown = key): BlockData => ({
  key,
  contentTypeKey: 'plain',
  values: [{ alias: 'text', value, culture: null }],
})
const own = (key: string, ...cultures: string[]): BlockData => ({
  key,
  contentTypeKey: 'varying',
  values: cultures.map((culture) => ({ alias: 'text', value: `${key} ${culture}`, culture })),
})
const list = (blocks: BlockData[], expose?: Array<[string, string | null]>) => ({
  layout: { 'Umbraco.BlockList': blocks.map((b) => ({ contentKey: b.key })) },
  contentData: blocks,
  settingsData: [],
  ...(expose
    ? { expose: expose.map(([contentKey, culture]) => ({ contentKey, culture, segment: null })) }
    : {}),
})
const BOTH = ['en-US', 'es-ES']
const varies = (key: string) => key === 'varying'

describe('a block', () => {
  test('shows everywhere where its value does not say', () => {
    const block = own('a', 'en-US')
    expect(blockShownIn(list([block]), block, 'es-ES')).toBe(true)
  })

  test('that nothing names shows everywhere, unless it has a language of its own', () => {
    const [a, b, c] = [shared('a'), shared('b'), own('c', 'en-US')]
    const value = list([a, b, c], [['b', null]])
    expect([a, b, c].map((block) => blockShownIn(value, block, 'en-US'))).toEqual([
      true,
      true,
      false,
    ])
  })

  test('shows only in the languages named, whatever their case', () => {
    const block = own('a', 'en-US')
    const value = list([block], [['A', 'en-us']])
    expect(BOTH.map((culture) => blockShownIn(value, block, culture))).toEqual([true, false])
  })
})

describe('a value for the editor', () => {
  const shown = (value: unknown) =>
    (value as ReturnType<typeof list>).expose?.map((e) => [e.contentKey, e.culture])

  test('names each block, in every language where its type varies', () => {
    const value = list([shared('a'), own('b', 'en-US')])
    expect(shown(withBlocksExposed(value, BOTH, varies))).toEqual([
      ['a', null],
      ['b', 'en-US'],
      ['b', 'es-ES'],
    ])
  })

  test('keeps what it says already', () => {
    const value = list([own('b', 'en-US')], [['b', 'en-US']])
    const given = withBlocksExposed(value, BOTH, varies) as typeof value
    expect(given.expose).toEqual(value.expose)
    expect(given.contentData).toEqual(value.contentData)
    expect(withBlocksExposed(given, BOTH, varies)).toEqual(given)
  })

  test('has a key for each layout entry, a grid’s areas included, and keeps one it has', () => {
    const value = {
      ...list([shared('a'), shared('b'), shared('c')]),
      layout: {
        'Umbraco.BlockGrid': [
          { contentKey: 'a', areas: [{ key: 'left', items: [{ contentKey: 'b' }] }] },
          { key: 'mine', contentKey: 'c' },
        ],
      },
    }
    expect((withBlocksExposed(value, BOTH, varies) as typeof value).layout).toEqual({
      'Umbraco.BlockGrid': [
        {
          key: 'a',
          contentKey: 'a',
          areas: [{ key: 'left', items: [{ key: 'b', contentKey: 'b' }] }],
        },
        { key: 'mine', contentKey: 'c' },
      ],
    } as unknown as typeof value.layout)
  })

  test('names its blocks in the editor’s order: no language first, then by language and block', () => {
    const value = list(
      [own('b', ...BOTH), own('a', ...BOTH), shared('c')],
      [
        ['b', 'es-ES'],
        ['b', 'en-US'],
        ['c', null],
        ['a', 'es-ES'],
        ['a', 'en-US'],
      ],
    )
    expect(shown(withBlocksExposed(value, BOTH, varies))).toEqual([
      ['c', null],
      ['a', 'en-US'],
      ['b', 'en-US'],
      ['a', 'es-ES'],
      ['b', 'es-ES'],
    ])
  })

  test('reaches rich text’s blocks, and blocks within blocks', () => {
    const rich = { markup: '<p/>', blocks: list([shared('a', list([shared('inner')]))]) }
    const out = withBlocksExposed(rich, BOTH, varies) as typeof rich
    expect(shown(out.blocks)).toEqual([['a', null]])
    expect(shown(out.blocks.contentData[0]?.values?.[0]?.value)).toEqual([['inner', null]])
  })

  test('anything else is left as it is', () => {
    for (const value of ['text', null, 3, { src: '/a.jpg' }])
      expect(withBlocksExposed(value, BOTH, varies)).toBe(value)
  })
})

describe('the same blocks', () => {
  const value = list([shared('a'), own('b', 'en-US')])

  test('are those the editor was given, unedited', () => {
    expect(sameBlocks(JSON.stringify(value), withBlocksExposed(value, BOTH, varies), BOTH)).toBe(
      true,
    )
  })

  test('are not those with other words, or hidden from a language', () => {
    const given = withBlocksExposed(value, BOTH, varies) as ReturnType<typeof list>
    expect(sameBlocks(value, { ...given, contentData: [shared('a', 'new')] }, BOTH)).toBe(false)
    const english = { ...given, expose: given.expose?.filter((e) => e.culture !== 'es-ES') }
    expect(sameBlocks(value, english, BOTH)).toBe(false)
    expect(sameBlocks('text', 'text', BOTH)).toBe(false)
  })
})

describe('one language restored, where a version does not say', () => {
  const shownIn = (value: unknown, culture: string) => {
    const v = value as ReturnType<typeof list>
    return v.contentData.filter((b) => blockShownIn(v, b, culture)).map((b) => b.key)
  }

  test('the other languages keep their blocks', () => {
    const now = list([own('a', ...BOTH), own('b', ...BOTH)])
    const then = list(
      [own('a', ...BOTH), own('b', ...BOTH)],
      [
        ['a', 'en-US'],
        ['a', 'es-ES'],
        ['b', 'en-US'],
      ],
    )
    expect(shownIn(restoreBlockLanguage(now, then, 'es-ES'), 'en-US')).toEqual(['a', 'b'])
  })

  test('it gets back the blocks it showed', () => {
    const now = list([own('a', ...BOTH)], [['a', 'en-US']])
    const back = restoreBlockLanguage(now, list([own('a', ...BOTH)]), 'es-ES')
    expect(BOTH.map((culture) => shownIn(back, culture))).toEqual([['a'], ['a']])
  })
})
