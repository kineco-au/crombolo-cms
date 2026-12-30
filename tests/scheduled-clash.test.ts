/** Story 789: what is in a scheduled workspace's way, with no database. */
import { describe, expect, test } from 'bun:test'
import type { MainStamp } from '@crombolo/data'
import {
  clashesBetween,
  clashesWithMain,
  type MainChange,
  sameAddress,
  type Touch,
  type Touches,
  valueHash,
} from '../packages/content/src/scheduled-clash.ts'

const BODY = 'body||'
const touch = (held: Partial<Touch> & { body?: string } = {}): Touch => ({
  kind: 'document',
  key: 'home',
  nodeId: 1,
  name: 'Home',
  fields: new Map(held.body === undefined ? [] : [[BODY, { base: 'first', value: held.body }]]),
  live: new Map(),
  ...held,
})
const touches = (own: Touch, names: Touches['names'] = []): Touches => ({
  items: new Map([[own.nodeId, own]]),
  names,
  beneath: new Map(),
})
const stamp = (held: object = {}) =>
  ({
    kind: 'document',
    name: 'Home',
    parentId: -1,
    trashed: false,
    live: true,
    cultures: {},
    access: null,
    schedule: null,
    ...held,
  }) as unknown as MainStamp
const change = (after: object | undefined, body = 'first', before: object = {}): MainChange => ({
  before: stamp(before),
  after: after && stamp(after),
  served: { before: new Map([[BODY, 'first']]), after: new Map([[BODY, body]]) },
})

describe('a change to Main against a scheduled workspace', () => {
  const own = touch({ body: 'sale' })
  test('the same field is in its way; the same value, another field or a draft is not', () => {
    expect(clashesWithMain(own, change({}, 'fix'))).toEqual([BODY])
    expect(clashesWithMain(own, change({}, 'sale'))).toEqual([])
    expect(clashesWithMain(touch({ live: new Map([['', true]]) }), change({}, 'fix'))).toEqual([])
    expect(clashesWithMain(own, change({}))).toEqual([])
  })

  test('deleted, moved elsewhere or taken down is; the same done by both is not', () => {
    expect(clashesWithMain(own, change(undefined))).toEqual(['@deleted'])
    expect(clashesWithMain(own, change({ trashed: true }))).toEqual(['@deleted'])
    expect(clashesWithMain(touch({ going: true }), change(undefined))).toEqual([])
    expect(clashesWithMain(own, change({ parentId: 7 }))).toEqual(['@place'])
    expect(clashesWithMain(touch({ moves: 7 }), change({ parentId: 7 }))).toEqual([])
    expect(clashesWithMain(own, change({ live: false }))).toEqual(['@published'])
    const down = touch({ live: new Map([['', false]]) })
    expect(clashesWithMain(down, change({ live: false }))).toEqual([])
  })

  test('a page it deletes, changed in Main, is', () => {
    expect(clashesWithMain(touch({ going: true }), change({}, 'fix'))).toEqual(['@deleted'])
  })
})

describe('two scheduled workspaces', () => {
  test('blocks changed in different languages clash, but not in one publish (story 1027)', () => {
    const blocks = (words: Record<string, string>) => ({
      layout: { 'Umbraco.BlockList': [{ contentKey: 'a' }] },
      contentData: [
        {
          key: 'a',
          contentTypeKey: 'quote',
          values: Object.entries(words).map(([culture, value]) => ({
            ...{ alias: 'words', culture, segment: null },
            value,
          })),
        },
      ],
      settingsData: [],
    })
    const own = (words: Record<string, string>) =>
      touches(
        touch({
          fields: new Map([
            ['all||', { base: blocks({ en: 'One', de: 'Eins' }), value: blocks(words) }],
          ]),
        }),
      )
    const [english, german] = [own({ en: 'Two', de: 'Eins' }), own({ en: 'One', de: 'Zwei' })]
    const again = own({ en: 'Three', de: 'Eins' })
    expect(clashesBetween(english, german)).toHaveLength(1)
    expect(clashesBetween(english, german, true)).toEqual([])
    expect(clashesBetween(english, again, true)).toHaveLength(1)
  })
  const between = (first: Touch, later: Touch) =>
    clashesBetween(touches(first), touches(later)).map(({ field, mine, theirs }) => ({
      field,
      mine,
      theirs,
    }))
  test('clash by the field both take differently, a delete, a place, and live or not', () => {
    expect(between(touch({ body: 'one' }), touch({ body: 'two' }))).toEqual([
      { field: BODY, mine: 'two', theirs: 'one' },
    ])
    expect(between(touch({ body: 'one' }), touch({ body: 'one' }))).toEqual([])
    expect(between(touch({ going: true }), touch({ body: 'two' }))).toEqual([
      { field: '@deleted', mine: false, theirs: true },
    ])
    expect(between(touch({ going: true }), touch({ going: true }))).toEqual([])
    expect(between(touch({ moves: 3 }), touch({ moves: 4 }))).toEqual([
      { field: '@place', mine: 4, theirs: 3 },
    ])
    const live = (on: boolean) => touch({ live: new Map([['', on]]) })
    expect(between(live(true), live(false))).toEqual([
      { field: '@published', mine: false, theirs: true },
    ])
  })

  test('a page of each at one address is named, and one renamed by both is not', () => {
    const at = (key: string, name: string) => touches(touch(), [{ key, name, parentId: 5 }])
    expect(sameAddress(at('a', 'Offers'), at('b', 'offers')).map((n) => n.key)).toEqual(['b'])
    expect(sameAddress(at('a', 'Offers'), at('a', 'Offers'))).toEqual([])
    expect(sameAddress(at('a', 'Offers'), at('b', 'Prices'))).toEqual([])
  })

  test('nothing, null and empty text have one fingerprint', () => {
    expect(new Set([null, undefined, ''].map(valueHash)).size).toBe(1)
    expect(valueHash('a')).not.toBe(valueHash('b'))
  })
})
