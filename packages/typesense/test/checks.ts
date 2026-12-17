/**
 * What `@crombolo/typesense` is held to, against the stand-in and the real server alike: the
 * provider conformance checks, then what only this provider does. Answers what failed.
 */
import {
  type SearchItem,
  type SiteSearchEntry,
  type SiteSearchProvider,
  type SynonymGroup,
  searchProviderConformance,
} from '@crombolo/core'
import { typesenseSiteSearch } from '../src/index.ts'

export interface Connection {
  fetch?: typeof fetch
  url: string
  key: string
}

export function pagesMade() {
  let id = 100
  return (contentTypeAlias = 'article', parent?: SearchItem): SearchItem => {
    id += 1
    return {
      id,
      key: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
      kind: 'document',
      contentTypeAlias,
      path: [...(parent?.path ?? []), id],
      trashed: false,
    }
  }
}

const entry = (
  culture: string,
  name: string,
  normal = '',
  more: Partial<SiteSearchEntry> = {},
): SiteSearchEntry => ({
  culture,
  searchedIn: culture ? [culture] : ['en-us', 'fr', 'cy'],
  text: { name, high: [], normal: normal ? [normal] : [], low: [] },
  ...more,
})

export async function conformance(connection: Connection, collection: string) {
  const item = pagesMade()
  const report = await searchProviderConformance({
    site: typesenseSiteSearch({ ...connection, collection }),
    item: async ({ contentTypeAlias, parent }) => item(contentTypeAlias, parent),
  })
  return {
    checks: report.checks.length,
    failed: report.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`),
  }
}

/** A server's words for each of these, as `[what, wanted, got]`. */
export async function behaviour(connection: Connection, collection: string) {
  const said: Array<[string, unknown, unknown]> = []
  const site = typesenseSiteSearch({ ...connection, collection })
  const page = pagesMade()
  const names = new Map<string, string>()
  const write = async (name: string, entries: SiteSearchEntry[]) => {
    const made = page()
    names.set(made.key, name)
    await site.write(made, entries)
    return made
  }
  const search = (query: string, culture = 'en-us', by: SiteSearchProvider = site) =>
    by.query(query, { culture, defaultCulture: 'en-us', skip: 0, take: 10 })
  const found = async (query: string, culture?: string) =>
    (await search(query, culture)).items.map((hit) => names.get(hit.key)).sort()
  const is = (what: string, got: unknown, wanted: unknown) => said.push([what, wanted, got])

  is('no index yet', await site.prepared?.(), 'missing')
  is(
    'a write with no index fails, and waits',
    await write('early', [entry('', 'Early')]).then(
      () => 'written',
      () => 'kept',
    ),
    'kept',
  )
  await site.refill?.()
  is('being filled', await site.prepared?.(), 'filling')
  is(
    'a search meanwhile is unavailable',
    await search('anything').then(
      () => 'answered',
      (error: Error) => error.constructor.name,
    ),
    'SiteSearchUnavailable',
  )
  const places = await write('places', [entry('', 'Accommodation', 'Running by the harbour')])
  await site.filled?.()
  is('filled', await site.prepared?.(), 'ready')

  await write('french', [entry('fr', 'Les chevaux', 'Nous mangeons à Évian')])
  await write('japanese', [entry('ja', '東京の港')])
  await write('both', [entry('en-us', 'Tide tables'), entry('cy', 'Tablau llanw')])
  is('a typo', await found('accomodation'), ['places'])
  is('a typo’s word is the page’s', (await search('accomodation')).items[0]?.matched, [
    'Accommodation',
  ])
  is('a form', await found('run'), ['places'])
  is('a form’s word is the page’s', (await search('run')).items[0]?.matched, ['Running'])
  is('the last word by its start', await found('running harb'), ['places'])
  is('every word', await found('running submarine'), [])
  is('an operator is only a word', await found('harbour -running'), ['places'])
  is('nothing but marks', await found('"-"'), [])
  is('a French form', await found('manger', 'fr'), ['french'])
  is('part of a word is widened', (await search('manger', 'fr')).items[0]?.matched, ['mangeons'])
  is('French without its accents', await found('evian', 'fr'), ['french'])
  is('French with them', await found('Évian', 'fr'), ['french'])
  is('an invariant page in French', await found('harbour', 'fr'), ['places'])
  is('whole words of it, by French’s own rules', await found('running', 'fr'), ['places'])
  is('no French page in English', await found('chevaux'), [])
  is('a language with no forms', await found('llanw', 'cy'), ['both'])
  is('Japanese', await found('東京', 'ja'), ['japanese'])
  is('a page counts once', (await site.stats()).documentCount, 4)
  is(
    'an unknown tag property counted',
    (
      await site.query('harbour', {
        culture: '',
        counts: ['colours'],
        skip: 0,
        take: 10,
      })
    ).counts,
    { colours: [] },
  )

  const groups: SynonymGroup[] = [
    { id: 'a', words: ['lodging', 'accommodation'], culture: null },
    { id: 'b', words: ['ponies', 'chevaux'], culture: 'fr' },
    { id: 'c', words: ['place to stay', 'accommodation'], culture: 'en-us' },
  ]
  await site.synonyms?.(groups, ['en-us', 'fr'])
  is('a synonym', await found('lodging'), ['places'])
  is('a phrase', await found('place to stay'), ['places'])
  is('one in French', await found('ponies', 'fr'), ['french'])
  is('not in English', await found('ponies'), [])
  is('nothing differs', await site.synonymsDiffer?.(groups, ['en-us', 'fr']), {
    missing: [],
    extra: [],
  })
  is(
    'what differs',
    await site.synonymsDiffer?.(
      [{ id: 'a', words: ['lodging', 'rooms'], culture: null }, groups[1] as SynonymGroup],
      ['en-us', 'fr'],
    ),
    { missing: ['a'], extra: ['c'] },
  )
  await site.synonyms?.([], ['en-us', 'fr'])
  is('synonyms taken away', await found('lodging'), [])

  const other = typesenseSiteSearch({ ...connection, collection: `${collection}-other` })
  await other.clear?.()
  is('another site’s is its own', (await search('harbour', 'en-us', other)).total, 0)
  await other.refill?.()
  await other.filled?.()
  is('and leaves this one', await found('harbour'), ['places'])

  await site.remove(places)
  is('removed', await found('harbour'), [])
  await site.clear?.()
  is('cleared', [(await site.stats()).documentCount, await site.prepared?.()], [0, 'ready'])
  is('well', await site.health?.(), { ok: true })
  const wrong = typesenseSiteSearch({ ...connection, key: 'another', collection })
  is(
    'a wrong key is said, and not shown',
    await wrong.health?.().catch((error: Error) => error.message),
    'Typesense refuses the key.',
  )
  return said.filter(([, wanted, got]) => !Bun.deepEquals(wanted, got))
}
