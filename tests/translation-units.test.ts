/**
 * Story 585: the texts of a page a translator works on, and the way back: plain fields, rich
 * text, links, blocks a language has to itself and blocks every language shares; and two
 * languages of shared blocks merged.
 */
import { describe, expect, test } from 'bun:test'
import {
  applyTranslation,
  sourceHash,
  type TranslatablePage,
  type TranslatableProperty,
  translationUnits,
  unitsBehind,
} from '@crombolo/content'
import { mergeBlockLanguages } from '@crombolo/data'

const PAGE = 'a0000000-0000-4000-8000-000000000001'
const CARD = 'a0000000-0000-4000-8000-000000000002'
const ONE = 'b0000000-0000-4000-8000-000000000001'
const TWO = 'b0000000-0000-4000-8000-000000000002'

const property = (alias: string, editor: string, variesByCulture = true): TranslatableProperty => ({
  alias,
  name: alias.toUpperCase(),
  editorAlias: `Umbraco.${editor}`,
  variesByCulture,
})
const types = (key: string): TranslatableProperty[] =>
  key === CARD
    ? [
        property('heading', 'TextBox'),
        property('image', 'MediaPicker3'),
        property('code', 'TextBox', false),
      ]
    : [
        property('title', 'TextBox'),
        property('body', 'RichText'),
        property('links', 'MultiUrlPicker'),
        property('lines', 'MultipleTextstring'),
        property('photo', 'MediaPicker3'),
        property('sku', 'TextBox', false),
        property('own', 'BlockList'),
        property('shared', 'BlockList', false),
      ]

const value = (alias: string, culture: string | null, v: unknown) => ({
  alias,
  culture,
  segment: null,
  value: v,
})
const list = (data: unknown[], expose?: unknown[]) => ({
  layout: { 'Umbraco.BlockList': data.map((d) => ({ contentKey: (d as { key: string }).key })) },
  contentData: data,
  settingsData: [],
  ...(expose ? { expose } : {}),
})
const card = (key: string, values: unknown[]) => ({ key, contentTypeKey: CARD, values })

const page = (): TranslatablePage => ({
  contentTypeKey: PAGE,
  variants: [{ culture: 'en', segment: null, name: 'Ferries' }],
  values: [
    value('title', 'en', 'Harbour ferries'),
    value('body', 'en', { markup: '<p>Daily <b>sailings</b></p>', blocks: null }),
    value('links', 'en', [{ name: 'Times', url: '/times' }]),
    value('lines', 'en', ['One', 'Two']),
    value('photo', 'en', [{ mediaKey: 'x' }]),
    value('sku', null, 'F-1'),
    value(
      'own',
      'en',
      list([card(ONE, [value('heading', null, 'Own card'), value('image', null, 'pic')])]),
    ),
    value(
      'shared',
      null,
      list(
        [card(TWO, [value('heading', 'en', 'Shared card'), value('code', null, 'C1')])],
        [{ contentKey: TWO, culture: 'en', segment: null }],
      ),
    ),
  ],
})
const given = (texts: Record<string, string>) =>
  new Map(
    Object.entries(texts).map(([id, text]) => [
      id,
      { kind: id === 'body' ? ('html' as const) : ('text' as const), text },
    ]),
  )
const LANGUAGES = { source: 'en', target: 'fr' }
const at = (
  values: ReadonlyArray<{ alias: string; culture: string | null; value: unknown }>,
  alias: string,
  culture: string | null,
) => values.find((v) => v.alias === alias && v.culture === culture)?.value as never

describe('the texts of a page', () => {
  test('are its words, by where they are, and nothing else', () => {
    expect(translationUnits(page(), 'en', types).map((u) => [u.id, u.text])).toEqual([
      ['@name', 'Ferries'],
      ['title', 'Harbour ferries'],
      ['body', '<p>Daily <b>sailings</b></p>'],
      ['links/link-1', 'Times'],
      ['lines', 'One\nTwo'],
      [`own/${ONE}/heading`, 'Own card'],
      [`shared/${TWO}/heading`, 'Shared card'],
    ])
    expect(translationUnits(page(), 'fr', types)).toEqual([])
  })

  test('go back into a language new to the page, with what is not text from the source', () => {
    const done = applyTranslation(
      page(),
      LANGUAGES,
      given({
        '@name': 'Les ferries',
        title: 'Ferries du port',
        body: '<p>Départs <b>quotidiens</b></p>',
        'links/link-1': 'Horaires',
        lines: 'Un\nDeux',
        [`own/${ONE}/heading`]: 'Carte',
        [`shared/${TWO}/heading`]: 'Carte partagée',
        gone: 'Rien',
      }),
      types,
    )
    expect(done.placed.has('gone')).toBe(false)
    expect(done.placed.size).toBe(7)
    expect(done.missing).toEqual([])
    expect(done.variants).toContainEqual({ culture: 'fr', segment: null, name: 'Les ferries' })
    expect(at(done.values, 'links', 'fr')).toEqual([{ name: 'Horaires', url: '/times' }] as never)
    expect(at(done.values, 'lines', 'fr')).toEqual(['Un', 'Deux'] as never)
    expect(at(done.values, 'photo', 'fr')).toEqual([{ mediaKey: 'x' }] as never)
    expect(at(done.values, 'own', 'fr')).toMatchObject({
      contentData: [{ key: ONE, values: [{ value: 'Carte' }, { value: 'pic' }] }],
    } as never)
    const shared = at(done.values, 'shared', null) as {
      contentData: Array<{ values: unknown[] }>
      expose: Array<{ culture: string }>
    }
    expect(shared.contentData[0]?.values).toEqual([
      value('heading', 'en', 'Shared card'),
      value('code', null, 'C1'),
      value('heading', 'fr', 'Carte partagée'),
    ])
    expect(shared.expose.map((e) => e.culture)).toEqual(['en', 'fr'])
    // The source is as it was.
    for (const v of page().values.filter((v) => v.culture === 'en'))
      expect(done.values).toContainEqual(v)
  })

  test('leave what was not sent as the language has it', () => {
    const first = applyTranslation(
      page(),
      LANGUAGES,
      given({ title: 'Ferries du port', [`own/${ONE}/heading`]: 'Carte' }),
      types,
    )
    const now = { ...page(), values: first.values, variants: first.variants }
    const next = applyTranslation(now, LANGUAGES, given({ title: 'Les ferries' }), types)
    expect(at(next.values, 'title', 'fr')).toBe('Les ferries' as never)
    expect(at(next.values, 'own', 'fr')).toEqual(at(first.values, 'own', 'fr'))
    // A link and the page itself can't go without a name, so take the source's until translated.
    expect(first.missing.map((u) => u.id)).toEqual([
      '@name',
      'body',
      'links/link-1',
      'lines',
      `shared/${TWO}/heading`,
    ])
  })

  test('are behind when the source changed or is new since', () => {
    const units = translationUnits(page(), 'en', types)
    const from = Object.fromEntries(units.map((u) => [u.id, sourceHash(u.text)]))
    expect(unitsBehind(units, from)).toEqual([])
    const { title: _title, ...rest } = from
    const behind = unitsBehind(units, { ...rest, lines: 'other' })
    expect(behind.map((u) => [u.id, u.change])).toEqual([
      ['title', 'new'],
      ['lines', 'changed'],
    ])
  })
})

describe('two languages of blocks every language shares', () => {
  const blocks = (texts: Record<string, string>, keys = [ONE]) =>
    list(
      keys.map((key) =>
        card(
          key,
          Object.entries(texts).map(([culture, text]) => value('heading', culture, text)),
        ),
      ),
      keys.flatMap((contentKey) =>
        Object.keys(texts).map((culture) => ({ contentKey, culture, segment: null })),
      ),
    )
  const heading = (merged: unknown) =>
    Object.fromEntries(
      (
        merged as { contentData: Array<{ values: Array<{ culture: string; value: string }> }> }
      ).contentData[0]?.values.map((v) => [v.culture, v.value]) ?? [],
    )

  test('merge where each side changed its own', () => {
    const merged = mergeBlockLanguages(
      blocks({ en: 'Hi' }),
      blocks({ en: 'Hi', fr: 'Salut' }),
      blocks({ en: 'Hello', de: 'Hallo' }),
    )
    expect(heading(merged)).toEqual({ en: 'Hello', de: 'Hallo', fr: 'Salut' })
  })

  test('are left to a person where both changed one, or the blocks themselves', () => {
    const base = blocks({ en: 'Hi', fr: 'Salut' })
    expect(
      mergeBlockLanguages(base, blocks({ en: 'Hi', fr: 'A' }), blocks({ en: 'Hi', fr: 'B' })),
    ).toBeUndefined()
    expect(
      mergeBlockLanguages(base, blocks({ en: 'Hi', fr: 'A' }, [ONE]), blocks({ en: 'Hi' }, [TWO])),
    ).toBeUndefined()
    expect(mergeBlockLanguages('a', 'b', 'c')).toBeUndefined()
  })
})
