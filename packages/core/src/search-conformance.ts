/**
 * The checks every search provider is held to (story 273), run against a
 * provider by its own tests: writing, replacing and removing, word-prefix
 * matching, culture, content types, access, ranking, paging and totals. It
 * needs no test framework and answers a report, as the remote protocol's
 * suite does. docs/search.md, "Providers".
 */
import type {
  BackofficeSearchEntry,
  BackofficeSearchProvider,
  SearchItem,
  SearchKind,
  SiteSearchEntry,
  SiteSearchProvider,
  SiteSearchText,
} from './search-providers.ts'
import { allowedInside, searchWords } from './search-providers.ts'

export interface SearchConformanceCheck {
  name: string
  ok: boolean
  detail?: string
}

export interface SearchConformanceReport {
  passed: boolean
  checks: SearchConformanceCheck[]
}

export interface SearchConformanceOptions {
  backoffice?: BackofficeSearchProvider
  site?: SiteSearchProvider
  /**
   * Makes an item the provider may be given: a real page, media item or
   * member where the provider reads its store, a made-up one where it does
   * not. Pages of one call share no ancestry unless `parent` says so.
   */
  item(spec: {
    kind: SearchKind
    contentTypeAlias: string
    parent?: SearchItem
  }): Promise<SearchItem>
}

class Failed extends Error {}

function expect(condition: boolean, detail: string): void {
  if (!condition) throw new Failed(detail)
}

const words = (...texts: string[]) => texts.flatMap(searchWords).join(' ')

const backofficeEntry = (name: string, body = '', culture = ''): BackofficeSearchEntry => ({
  culture,
  name: words(name),
  body: words(body),
  fields: { nodeName: [name], ...(body ? { bodyText: [body] } : {}) },
})

const siteText = (name: string, text: Partial<SiteSearchText> = {}): SiteSearchText => ({
  name,
  high: text.high ?? [],
  normal: text.normal ?? [],
  low: text.low ?? [],
})

/** As Crombolo gives it: an invariant page is searched in each of the site's languages. */
const searchedIn = (culture: string) => (culture ? [culture] : ['en-us', 'da-dk'])

const filtered = (
  name: string,
  tags: Record<string, string[]>,
  publishedAt: string,
  culture = '',
): SiteSearchEntry => ({
  culture,
  searchedIn: searchedIn(culture),
  text: siteText(name),
  tags,
  publishedAt,
})

const siteEntry = (
  culture: string,
  name: string,
  text: Partial<SiteSearchText> = {},
): SiteSearchEntry => ({ culture, searchedIn: searchedIn(culture), text: siteText(name, text) })

/** Runs every check that applies to the providers given, each on items of its own. */
export async function searchProviderConformance(
  options: SearchConformanceOptions,
): Promise<SearchConformanceReport> {
  const checks: SearchConformanceCheck[] = []
  const check = async (name: string, run: () => Promise<void>) => {
    try {
      await run()
      checks.push({ name, ok: true })
    } catch (error) {
      checks.push({
        name,
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
  const { backoffice, site, item } = options

  if (backoffice) {
    await check('backoffice: every word of a query matches as a prefix', async () => {
      const a = await item({ kind: 'document', contentTypeAlias: 'article' })
      const b = await item({ kind: 'document', contentTypeAlias: 'article' })
      await backoffice.write(a, [backofficeEntry('Harbour lights', 'Evening ferries')])
      await backoffice.write(b, [backofficeEntry('Harbour walk')])
      const ids = async (query: string) =>
        (await backoffice.matches(query, { kinds: ['document'], limit: 100 })).map((m) => m.id)
      expect((await ids('harb')).sort().join() === [a.id, b.id].sort().join(), 'prefix of a name')
      expect((await ids('harbour ferr')).join() === String(a.id), 'every word must match')
      expect((await ids('ÉVENING')).join() === String(a.id), 'folded: case and accents')
      expect((await ids('submarine')).length === 0, 'a word in neither')
    })
    await check('backoffice: kinds and the limit narrow the matches', async () => {
      const page = await item({ kind: 'document', contentTypeAlias: 'article' })
      const member = await item({ kind: 'member', contentTypeAlias: 'member' })
      await backoffice.write(page, [backofficeEntry('Quokka page')])
      await backoffice.write(member, [backofficeEntry('Quokka member')])
      const of = async (kinds: SearchKind[], limit = 100) =>
        (await backoffice.matches('quokka', { kinds, limit })).map((m) => m.id)
      expect((await of(['member'])).join() === String(member.id), 'members only')
      expect((await of(['document'])).join() === String(page.id), 'pages only')
      expect((await of(['document', 'member'], 1)).length === 1, 'at most the limit')
    })
    await check('backoffice: a write replaces, no entries or a removal forget', async () => {
      const a = await item({ kind: 'document', contentTypeAlias: 'article' })
      const b = await item({ kind: 'document', contentTypeAlias: 'article' })
      await backoffice.write(a, [backofficeEntry('Wombat')])
      await backoffice.write(a, [backofficeEntry('Numbat')])
      await backoffice.write(b, [backofficeEntry('Wombat burrow')])
      const ids = async (query: string) =>
        (await backoffice.matches(query, { kinds: ['document'], limit: 100 })).map((m) => m.id)
      expect(!(await ids('wombat')).includes(a.id), 'the old text is gone')
      expect((await ids('numbat')).join() === String(a.id), 'the new text is found')
      await backoffice.write(a, [])
      expect((await ids('numbat')).length === 0, 'no entries: nothing to find')
      await backoffice.remove(b)
      expect((await ids('wombat')).length === 0, 'removed')
    })
    await check('backoffice: the dashboard gets stored fields, best first, paged', async () => {
      const a = await item({ kind: 'media', contentTypeAlias: 'image' })
      const b = await item({ kind: 'media', contentTypeAlias: 'image' })
      await backoffice.write(a, [backofficeEntry('Pelican', 'pelican pelican')])
      await backoffice.write(b, [backofficeEntry('Shore', 'a pelican')])
      const all = await backoffice.query('InternalIndex', 'pelican', { skip: 0, take: 10 })
      expect(all.total === 2, `total is ${all.total}, not 2`)
      expect(all.items[0]?.key === a.key, 'the item named for it ranks first')
      const fields = all.items[0]?.fields.find((f) => f.name === 'nodeName')
      expect(fields?.values.includes('Pelican') === true, 'stored fields come back')
      const second = await backoffice.query('InternalIndex', 'pelican', { skip: 1, take: 1 })
      expect(
        second.total === 2 && second.items.length === 1 && second.items[0]?.key === b.key,
        'skip and take page the hits, and total counts them all',
      )
      const members = await backoffice.query('MembersIndex', 'pelican', { skip: 0, take: 10 })
      expect(members.total === 0, 'the members index holds no media')
    })
    if (backoffice.stored)
      await check('backoffice: gives back what is kept for an item, by language', async () => {
        const a = await item({ kind: 'document', contentTypeAlias: 'article' })
        await backoffice.write(a, [
          backofficeEntry('Curlew', 'an English call', 'en-us'),
          backofficeEntry('Spove', 'et dansk kald', 'da-dk'),
        ])
        const held = (await backoffice.stored?.(a)) ?? []
        expect(
          held
            .map((document) => document.culture)
            .sort()
            .join() === 'da-dk,en-us',
          'a document for each language',
        )
        const danish = held.find((document) => document.culture === 'da-dk')
        expect(
          danish?.fields.find((field) => field.name === 'nodeName')?.values.join() === 'Spove',
          'the fields as they were written',
        )
        const inEnglish = await backoffice.query('InternalIndex', 'spove', {
          skip: 0,
          take: 10,
          culture: 'en-us',
        })
        expect(inEnglish.total === 0, 'a query in one language leaves the others out')
        await backoffice.write(a, [])
        expect((await backoffice.stored?.(a))?.length === 0, 'nothing once nothing is kept')
      })
    await check('backoffice: stats count what each index holds', async () => {
      const before = await backoffice.stats('MembersIndex')
      const member = await item({ kind: 'member', contentTypeAlias: 'member' })
      await backoffice.write(member, [backofficeEntry('Ada', 'one two three')])
      const after = await backoffice.stats('MembersIndex')
      expect(after.documentCount === before.documentCount + 1, 'one more member')
      expect(after.fieldCount >= 2, 'the fields of the fullest item')
    })
  }

  if (site) {
    // One that fills an index before answering is given an empty one to start from.
    if (site.refill)
      await check('site: an index is filled beside the one in use, then takes over', async () => {
        await site.refill?.()
        await site.filled?.()
        const kept = await item({ kind: 'document', contentTypeAlias: 'article' })
        const gone = await item({ kind: 'document', contentTypeAlias: 'article' })
        for (const page of [kept, gone]) await site.write(page, [siteEntry('', 'Sanderling')])
        const found = async (query: string) =>
          (await site.query(query, { culture: '', skip: 0, take: 10 })).items
            .map((h) => h.key)
            .sort()
            .join()
        await site.refill?.()
        expect((await site.prepared?.()) === 'ready', 'it goes on answering')
        expect((await found('sanderling')) === [kept.key, gone.key].sort().join(), 'the old pages')
        await site.write(kept, [siteEntry('', 'Sanderling redshank')])
        expect((await found('redshank')) === kept.key, 'a page changed meanwhile is found')
        await site.filled?.()
        expect((await found('sanderling')) === kept.key, 'only what was written since')
        await site.remove(kept)
      })
    if (site.stored)
      await check('site: gives back what is kept for a page, by language', async () => {
        const page = await item({ kind: 'document', contentTypeAlias: 'article' })
        await site.write(page, [
          {
            ...siteEntry('en-us', 'Whimbrel', { high: ['seven whistles'] }),
            tags: { topics: ['waders'] },
            publishedAt: '2026-05-01T09:00:00.000Z',
          },
          siteEntry('da-dk', 'Lille regnspove'),
        ])
        const held = (await site.stored?.(page)) ?? []
        expect(
          held
            .map((document) => document.culture)
            .sort()
            .join() === 'da-dk,en-us',
          'a document for each language',
        )
        const fields = Object.fromEntries(
          (held.find((document) => document.culture === 'en-us')?.fields ?? []).map((field) => [
            field.name,
            field.values.join(),
          ]),
        )
        expect(
          fields.name === 'Whimbrel' && fields.high === 'seven whistles' && !('low' in fields),
          'its name and text, without what is empty',
        )
        expect(fields.topics === 'waders', 'its tags, by property')
        expect(fields.published === '2026-05-01T09:00:00.000Z', 'when it was published')
        await site.remove(page)
        expect((await site.stored?.(page))?.length === 0, 'nothing once it is removed')
      })
    await check('site: culture, and an invariant page in every culture', async () => {
      const both = await item({ kind: 'document', contentTypeAlias: 'article' })
      const invariant = await item({ kind: 'document', contentTypeAlias: 'article' })
      await site.write(both, [
        siteEntry('en-us', 'Ferry timetable'),
        siteEntry('da-dk', 'Færgekøreplan', { normal: ['ferry'] }),
      ])
      await site.write(invariant, [siteEntry('', 'Ferry news')])
      const keys = async (culture: string) =>
        (await site.query('ferry', { culture, skip: 0, take: 10 })).items
          .map((h) => `${h.key}/${h.culture}`)
          .sort()
      expect(
        (await keys('en-us')).join() === [`${both.key}/en-us`, `${invariant.key}/`].sort().join(),
        'English, and the invariant page',
      )
      expect(
        (await keys('da-dk')).join() === [`${both.key}/da-dk`, `${invariant.key}/`].sort().join(),
        'Danish, and the invariant page',
      )
    })
    await check('site: the name outranks high, normal and low text', async () => {
      const low = await item({ kind: 'document', contentTypeAlias: 'article' })
      const high = await item({ kind: 'document', contentTypeAlias: 'article' })
      const named = await item({ kind: 'document', contentTypeAlias: 'article' })
      await site.write(low, [siteEntry('', 'One', { low: ['cormorant'] })])
      await site.write(high, [siteEntry('', 'Two', { high: ['cormorant'] })])
      await site.write(named, [siteEntry('', 'Cormorant')])
      const order = (await site.query('cormorant', { culture: '', skip: 0, take: 10 })).items.map(
        (h) => h.key,
      )
      expect(order.join() === [named.key, high.key, low.key].join(), `ranked ${order.join()}`)
      const hit = (await site.query('cormorant', { culture: '', skip: 0, take: 1 })).items[0]
      expect(hit?.text.name === 'Cormorant', 'the text comes back for an excerpt')
    })
    await check('site: content types and paging, with the total', async () => {
      const a = await item({ kind: 'document', contentTypeAlias: 'article' })
      const b = await item({ kind: 'document', contentTypeAlias: 'news' })
      const c = await item({ kind: 'document', contentTypeAlias: 'news' })
      for (const page of [a, b, c]) await site.write(page, [siteEntry('', 'Lighthouse')])
      const news = await site.query('lighthouse', {
        culture: '',
        types: ['news'],
        skip: 0,
        take: 10,
      })
      expect(
        news.total === 2 && news.items.every((h) => h.key !== a.key),
        'only the types asked for, counted',
      )
      const page = await site.query('lighthouse', { culture: '', skip: 2, take: 2 })
      expect(page.total === 3 && page.items.length === 1, 'skip and take, and the whole total')
    })
    await check('site: a page under a denied branch is left out, and counted out', async () => {
      const closed = await item({ kind: 'document', contentTypeAlias: 'article' })
      const inside = await item({ kind: 'document', contentTypeAlias: 'article', parent: closed })
      const reopened = await item({ kind: 'document', contentTypeAlias: 'article', parent: closed })
      const below = await item({ kind: 'document', contentTypeAlias: 'article', parent: reopened })
      const open = await item({ kind: 'document', contentTypeAlias: 'article' })
      for (const page of [inside, below, open]) await site.write(page, [siteEntry('', 'Albatross')])
      const found = await site.query('albatross', {
        culture: '',
        access: {
          denied: [closed.id],
          allowed: [reopened.id],
          inside: allowedInside([closed.id], [reopened]),
        },
        skip: 0,
        take: 10,
      })
      const keys = found.items.map((h) => h.key).sort()
      expect(keys.join() === [below.key, open.key].sort().join(), `found ${keys.join()}`)
      expect(found.total === 2, `total is ${found.total}, not 2`)
    })
    await check('site: branches open and closed inside each other', async () => {
      const page = (parent?: SearchItem) =>
        item({ kind: 'document', contentTypeAlias: 'article', parent })
      const club = await page()
      const closed = await page(club)
      const opened = await page(closed)
      const shut = await page(opened)
      const innermost = await page(shut)
      const other = await page()
      const names = new Map([
        [club, 'club'],
        [closed, 'closed'],
        [opened, 'opened'],
        [shut, 'shut'],
        [innermost, 'innermost'],
        [other, 'other'],
      ])
      for (const each of names.keys())
        await site.write(each, [filtered('Oystercatcher', {}, '2026-01-01T00:00:00.000Z')])
      const found = async (denied: SearchItem[], allowed: SearchItem[]) => {
        const ids = denied.map((d) => d.id)
        const answer = await site.query('oystercatcher', {
          culture: '',
          access: {
            denied: ids,
            allowed: allowed.map((a) => a.id),
            inside: allowedInside(ids, allowed),
          },
          ...(site.counts ? { counts: ['type'] } : {}),
          skip: 0,
          take: 10,
        })
        expect(answer.total === answer.items.length, 'the total counts what is left')
        if (site.counts)
          expect(
            (answer.counts?.type?.[0]?.count ?? 0) === answer.total,
            'the counts are of what is left',
          )
        return [...names]
          .filter(([each]) => answer.items.some((hit) => hit.key === each.key))
          .map(([, name]) => name)
          .join()
      }
      const is = async (denied: SearchItem[], allowed: SearchItem[], wanted: string) => {
        const got = await found(denied, allowed)
        expect(got === wanted, `found ${got}, not ${wanted}`)
      }
      await is([closed], [opened], 'club,opened,shut,innermost,other')
      await is([closed, shut], [opened], 'club,opened,other')
      await is([closed, shut], [opened, innermost], 'club,opened,innermost,other')
      await is([closed], [club], 'club,other')
      await is([club, shut], [], 'other')
      await is([club, closed, opened, shut, innermost], [], 'other')
    })
    if (site.filters?.includes('tags'))
      await check('site: tags of a named property narrow, and the total with them', async () => {
        const a = await item({ kind: 'document', contentTypeAlias: 'article' })
        const b = await item({ kind: 'document', contentTypeAlias: 'article' })
        const c = await item({ kind: 'document', contentTypeAlias: 'news' })
        const day = '2026-01-01T00:00:00.000Z'
        await site.write(a, [filtered('Kittiwake', { topics: ['Sea Birds'] }, day)])
        await site.write(b, [filtered('Kittiwake', { audience: ['Sea Birds'] }, day)])
        await site.write(c, [
          filtered('Kittiwake', { topics: ['Cliffs'], audience: ['Kids'] }, day),
        ])
        const found = async (tags: Record<string, string[]>, types?: string[]) => {
          const answer = await site.query('kittiwake', {
            culture: '',
            tags,
            types,
            skip: 0,
            take: 1,
          })
          const all = await site.query('kittiwake', { culture: '', tags, types, skip: 0, take: 10 })
          expect(answer.total === all.items.length, 'the total counts what is left')
          return all.items
            .map((h) => h.key)
            .sort()
            .join()
        }
        expect((await found({ topics: ['sea birds'] })) === a.key, 'by property, case ignored')
        expect((await found({ topics: ['sea'] })) === '', 'the whole tag, not a word of it')
        expect(
          (await found({ topics: ['Sea Birds', 'Cliffs'] })) === [a.key, c.key].sort().join(),
          'any tag of one property',
        )
        expect(
          (await found({ topics: ['Cliffs', 'Sea Birds'], audience: ['Kids'] })) === c.key,
          'every property named',
        )
        expect((await found({ topics: ['Sea Birds'] }, ['news'])) === '', 'with a page type')
        expect((await found({ colours: ['Sea Birds'] })) === '', 'a property nothing has')
        await site.write(a, [siteEntry('', 'Kittiwake')])
        expect((await found({ topics: ['sea birds'] })) === '', 'a tag taken away')
      })
    if (site.filters?.includes('published'))
      await check('site: publish dates narrow, from inclusive and before not', async () => {
        const a = await item({ kind: 'document', contentTypeAlias: 'article' })
        const b = await item({ kind: 'document', contentTypeAlias: 'article' })
        const undated = await item({ kind: 'document', contentTypeAlias: 'article' })
        await site.write(a, [
          filtered('Guillemot', {}, '2026-01-01T00:00:00.000Z', 'en-us'),
          filtered('Guillemot', {}, '2026-03-01T00:00:00.000Z', 'da-dk'),
        ])
        await site.write(b, [filtered('Guillemot', {}, '2026-02-01T00:00:00.000Z')])
        await site.write(undated, [siteEntry('', 'Guillemot')])
        const found = async (
          published: { from?: string; before?: string } | undefined,
          culture = 'en-us',
        ) => {
          const answer = await site.query('guillemot', { culture, published, skip: 0, take: 10 })
          expect(answer.total === answer.items.length, 'the total counts what is left')
          return answer.items
            .map((h) => h.key)
            .sort()
            .join()
        }
        const both = [a.key, b.key].sort().join()
        expect((await found({ from: '2026-01-01T00:00:00.000Z' })) === both, 'from is inclusive')
        expect((await found({ before: '2026-02-01T00:00:00.000Z' })) === a.key, 'before is not')
        expect((await found({ from: '2026-01-15T00:00:00.000Z' })) === b.key, 'from alone')
        expect(
          (await found({ from: '2026-01-15T00:00:00.000Z' }, 'da-dk')) === both,
          'the date in the language searched',
        )
        expect(
          (await found(undefined)) === [a.key, b.key, undated.key].sort().join(),
          'no dates asked for: a page without one is found',
        )
      })
    if (site.counts)
      await check('site: counts by type and tag, only over what may be seen', async () => {
        const day = '2026-01-01T00:00:00.000Z'
        const closed = await item({ kind: 'document', contentTypeAlias: 'article' })
        const a = await item({ kind: 'document', contentTypeAlias: 'article' })
        const b = await item({ kind: 'document', contentTypeAlias: 'news' })
        for (const page of [closed, a, b])
          await site.write(page, [filtered('Razorbill', { topics: ['Cliffs'] }, day)])
        const { counts } = await site.query('razorbill', {
          culture: '',
          access: { denied: [closed.id], allowed: [] },
          counts: ['type', 'topics'],
          skip: 0,
          take: 1,
        })
        const of = (by: string, value: string) =>
          counts?.[by]?.find((c) => c.value === value)?.count ?? 0
        expect(of('type', 'article') === 1 && of('type', 'news') === 1, 'by page type')
        expect(of('topics', 'Cliffs') === 2, 'by tag, not the page that is closed')
      })
    if (site.countsPublished)
      await check('site: counts by publish date, each range as asked, zeros too', async () => {
        const days = ['2026-01-01', '2026-01-31', '2026-02-01']
        for (const day of days)
          await site.write(await item({ kind: 'document', contentTypeAlias: 'article' }), [
            filtered('Puffin', {}, `${day}T00:00:00.000Z`),
          ])
        await site.write(await item({ kind: 'document', contentTypeAlias: 'article' }), [
          siteEntry('', 'Puffin'),
        ])
        const { counts, total } = await site.query('puffin', {
          culture: '',
          countPublished: [
            { value: 'later', from: '2027-01-01T00:00:00.000Z' },
            {
              value: 'january',
              from: '2026-01-01T00:00:00.000Z',
              before: '2026-02-01T00:00:00.000Z',
            },
            { value: 'up to february', before: '2026-02-01T00:00:00.001Z' },
          ],
          skip: 0,
          take: 1,
        })
        const said = (counts?.published ?? []).map((c) => `${c.value} ${c.count}`).join()
        expect(total === 4, 'a page without a date still counts to the total')
        expect(said === 'later 0,january 2,up to february 3', `counted ${said}`)
      })
    if (site.writeAll)
      await check('site: many pages written at once', async () => {
        const pages = await Promise.all(
          Array.from({ length: 30 }, () => item({ kind: 'document', contentTypeAlias: 'article' })),
        )
        const total = async () =>
          (await site.query('shearwater', { culture: '', skip: 0, take: 1 })).total
        const refused = await site.writeAll?.(
          pages.map((page) => ({ item: page, entries: [siteEntry('', 'Shearwater')] })),
        )
        expect(refused?.length === 0, `${refused?.length} refused: ${refused?.[0]?.error}`)
        expect((await total()) === 30, 'each is found')
        await site.writeAll?.(pages.map((page) => ({ item: page, entries: [] })))
        expect((await total()) === 0, 'no entries: none is')
      })
    await check('site: a write replaces, and a removal forgets', async () => {
      const page = await item({ kind: 'document', contentTypeAlias: 'article' })
      await site.write(page, [siteEntry('', 'Gannet')])
      await site.write(page, [siteEntry('', 'Booby')])
      const total = async (query: string) =>
        (await site.query(query, { culture: '', skip: 0, take: 10 })).total
      expect((await total('gannet')) === 0, 'the old text is gone')
      expect((await total('booby')) === 1, 'the new text is found')
      const before = (await site.stats()).documentCount
      await site.remove(page)
      expect((await total('booby')) === 0, 'removed')
      expect((await site.stats()).documentCount === before - 1, 'one fewer counted')
    })
  }

  return { passed: checks.every((c) => c.ok), checks }
}
