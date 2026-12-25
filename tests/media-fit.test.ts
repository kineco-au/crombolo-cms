/** Story 581: a media item from elsewhere as the media type here holds it. */
import { describe, expect, test } from 'bun:test'
import { fitMedia, type MediaTypeHere } from '@crombolo/core'

const EN = 'en-US'
const DE = 'de-DE'
const value = (alias: string, culture: string | null, held: unknown) => ({
  alias,
  culture,
  segment: null,
  value: held,
})
const varies: MediaTypeHere = {
  varies: true,
  varying: new Set(['file', 'alt']),
  default: EN,
  languages: [EN, DE],
}
const plain: MediaTypeHere = { ...varies, varies: false, varying: new Set() }
const fit = (
  type: MediaTypeHere,
  names: Record<string, string> | string,
  values: ReturnType<typeof value>[],
) =>
  fitMedia<{ culture: string | null; name: string }, ReturnType<typeof value>>(
    type,
    {
      variants:
        typeof names === 'string'
          ? [{ culture: null as string | null, name: names }]
          : Object.entries(names).map(([culture, name]) => ({ culture, name })),
      values,
    },
    (v) => v.alias,
  )

describe('a media item as the type here holds it', () => {
  test('alike in both, it is as it was', () => {
    const own = [value('file', EN, 1), value('file', DE, 2), value('credit', null, 3)]
    expect(fit(varies, { [EN]: 'A', [DE]: 'B' }, own)).toMatchObject({ values: own })
    const shared = [value('file', null, 1)]
    expect(fit(plain, 'A', shared)).toEqual({
      variants: [{ culture: null, name: 'A' }],
      values: shared,
    })
  })

  test('one in no language is the default language’s where the type varies', () => {
    expect(fit(varies, 'A', [value('file', null, 1), value('credit', null, 3)])).toEqual({
      variants: [{ culture: EN, name: 'A' }],
      values: [value('file', EN, 1), value('credit', null, 3)],
    })
  })

  test('a word shared there and in each language here is each language’s that has none', () => {
    const fitted = fit(varies, { [EN]: 'A', [DE]: 'B' }, [
      value('alt', null, 'both'),
      value('alt', DE, 'own'),
    ])
    expect(fitted).toMatchObject({ values: [value('alt', EN, 'both'), value('alt', DE, 'own')] })
  })

  test('one language alone is the shared item where the type does not vary', () => {
    expect(fit(plain, { [DE]: 'B' }, [value('file', DE, 2), value('credit', null, 3)])).toEqual({
      variants: [{ culture: null, name: 'B' }],
      values: [value('file', null, 2), value('credit', null, 3)],
    })
  })

  test('what would lose a language is refused, naming what', () => {
    expect(fit(plain, { [EN]: 'A', [DE]: 'B' }, [])).toEqual({
      refused: 'is in en-US, de-DE, and its media type does not vary by language here',
    })
    expect(fit(varies, { 'fr-FR': 'C' }, [])).toEqual({
      refused: 'is in fr-FR, a language this site does not have',
    })
    const each = [value('credit', EN, 1), value('credit', DE, 2)]
    expect(fit(varies, { [EN]: 'A', [DE]: 'B' }, each)).toEqual({
      refused:
        'has its own "credit" in each language, which its media type here has once for all of them',
    })
    const alike = [value('credit', EN, 1), value('credit', DE, 1)]
    expect(fit(varies, { [EN]: 'A', [DE]: 'B' }, alike)).toMatchObject({
      values: [value('credit', null, 1)],
    })
  })
})
