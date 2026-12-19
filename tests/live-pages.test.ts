/**
 * Story 546: the live site's pages and media on the live side, read-only. The reads through
 * this site and what a failed one means, the addresses on each side, a tree level read a
 * page at a time, how an item differs from this side in words, a page as published, and
 * Live Content and Live Media as sections of the live side alone.
 */
import { describe, expect, test } from 'bun:test'
import {
  activeLiveItem,
  liveStripItems,
} from '../packages/backoffice-host/plugin/content-strip-items.js'
import {
  cultureTabs,
  day,
  emptyLevel,
  fileSize,
  findRead,
  herePath,
  historyRows,
  isPicture,
  keyAt,
  LEVEL_PAGE,
  levelPath,
  liveIn,
  livePath,
  liveSince,
  markLine,
  moreToLoad,
  nextQuery,
  treeTag,
  valuesFor,
  variantFor,
  withPage,
} from '../packages/backoffice-host/plugin/live-items.js'
import {
  LiveProblem,
  liveAddress,
  mayBeAway,
  needsNewerWords,
  problemOf,
  readLive,
} from '../packages/backoffice-host/plugin/live-reads.js'
import {
  LIVE_SECTIONS,
  liveSectionManifests,
} from '../packages/backoffice-host/plugin/live-site.js'
import {
  forwardedPath,
  openable,
  sectionPath,
  sidesOf,
  switchPaths,
} from '../packages/backoffice-host/plugin/sides.js'

const KEY = '7b1c2a40-0000-4000-8000-000000000001'

describe('reading the live site through this site', () => {
  test('the address carries what is set of the query', () => {
    expect(liveAddress('content', { parent: KEY, skip: 0, take: 50 }, '/b/crombolo/api/live')).toBe(
      `/b/crombolo/api/live/content?parent=${KEY}&skip=0&take=50`,
    )
    expect(liveAddress('/content/roots', { parent: '', name: undefined }, '/x')).toBe(
      '/x/content/roots',
    )
    expect(liveAddress('content/roots')).toBe('/umbraco/crombolo/api/live/content/roots')
  })

  test('a failed answer says what it means', () => {
    const newer = problemOf(409, {
      code: 'needs-newer-release',
      title: 'Live needs a newer release',
    })
    expect([newer.kind, newer.title]).toEqual(['needs-newer-release', 'Live needs a newer release'])
    expect(problemOf(409, {}).kind).toBe('failed')
    expect(problemOf(503, {}).kind).toBe('away')
    expect(problemOf(502, null).kind).toBe('away')
    expect(problemOf(403, { code: 'refused' }).kind).toBe('away')
    expect(problemOf(403, {}).kind).toBe('forbidden')
    expect(problemOf(404, {}).kind).toBe('missing')
    expect(problemOf(500, {}).kind).toBe('failed')
  })

  test('only an answer that may mean the live site stopped answering has it checked', () => {
    expect(mayBeAway(new LiveProblem('away'))).toBe(true)
    expect(mayBeAway(new LiveProblem('failed'))).toBe(true)
    for (const kind of ['needs-newer-release', 'forbidden', 'missing'] as const)
      expect(mayBeAway(new LiveProblem(kind))).toBe(false)
  })

  test('a live site on an older release is said in its own words, or these', () => {
    expect(needsNewerWords(new LiveProblem('needs-newer-release', 'Shop needs it'))).toBe(
      'Shop needs it',
    )
    expect(needsNewerWords(new LiveProblem('needs-newer-release'), 'Shop')).toBe(
      'Shop needs a newer release to show this here',
    )
    expect(needsNewerWords(undefined)).toBe('The live site needs a newer release to show this here')
  })

  test('reads with the session, answering the JSON or throwing the problem', async () => {
    const asked: Array<[string, RequestInit | undefined]> = []
    const answering =
      (status: number, body: unknown) =>
      async (url: string | URL | Request, init?: RequestInit) => {
        asked.push([String(url), init])
        return new Response(JSON.stringify(body), { status })
      }
    expect(
      await readLive('content/roots', {}, answering(200, { total: 0, items: [] }) as typeof fetch),
    ).toEqual({ total: 0, items: [] })
    expect(asked[0]?.[1]?.credentials).toBe('include')
    expect(asked[0]?.[1]?.method).toBeUndefined()
    const failed = await readLive(
      'content/roots',
      {},
      answering(409, { code: 'needs-newer-release', title: 'T' }) as typeof fetch,
    ).catch((problem) => problem)
    expect(failed).toBeInstanceOf(LiveProblem)
    expect(failed.kind).toBe('needs-newer-release')
    const unreachable = await readLive('content/roots', {}, (async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch).catch((problem) => problem)
    expect(unreachable.kind).toBe('away')
  })
})

describe('addresses on each side', () => {
  test('an item opens on the live side at an address that names it', () => {
    expect(livePath('content', KEY)).toBe(`live/section/content/item/${KEY}`)
    expect(livePath('media', KEY)).toBe(`live/section/content/media/item/${KEY}`)
    expect(keyAt('content', livePath('content', KEY))).toBe(KEY)
    expect(keyAt('media', `${livePath('media', KEY)}?x=1`)).toBe(KEY)
  })

  test('a section reads no key from the other’s address, or from its own start', () => {
    expect(keyAt('content', livePath('media', KEY))).toBeUndefined()
    expect(keyAt('media', livePath('content', KEY))).toBeUndefined()
    expect(keyAt('content', 'live/section/content')).toBeUndefined()
    expect(keyAt('content', 'live/section/content/item/')).toBeUndefined()
    expect(keyAt('content', `section/content/item/${KEY}`)).toBeUndefined()
  })

  test('Open on this side goes to the same item by its key', () => {
    expect(herePath('content', KEY)).toBe(`section/content/workspace/document/edit/${KEY}`)
    expect(herePath('media', KEY)).toBe(`section/content/media/workspace/media/edit/${KEY}`)
  })
})

describe('a tree level, read a page at a time', () => {
  const item = (n: number) => ({ key: `k${n}`, name: `Page ${n}` })

  test('the roots, then each level below a key, 50 at a time', () => {
    expect(LEVEL_PAGE).toBe(50)
    expect(levelPath('content', undefined)).toBe('content/roots')
    expect(levelPath('media', KEY)).toBe('media')
    expect(nextQuery(undefined, emptyLevel())).toEqual({ skip: 0, take: 50 })
    expect(nextQuery(KEY, { items: [item(1), item(2)] })).toEqual({
      parent: KEY,
      skip: 2,
      take: 50,
    })
  })

  test('Load more adds the next page, once each, until the total is read', () => {
    let level = withPage(emptyLevel(), { total: 3, items: [item(1), item(2)] })
    expect(moreToLoad(level)).toBe(true)
    level = withPage(level, { total: 3, items: [item(2), item(3)] })
    expect(level.items.map((i) => i.key)).toEqual(['k1', 'k2', 'k3'])
    expect(moreToLoad(level)).toBe(false)
    expect(moreToLoad(emptyLevel())).toBe(false)
    expect(withPage(emptyLevel(), { items: [item(1)] }).total).toBe(1)
  })

  test('finds pages through the live site’s search, and media by name', () => {
    expect(findRead('content', 'about')).toEqual({ path: 'content/search', query: { q: 'about' } })
    expect(findRead('media', 'logo')).toEqual({
      path: 'media',
      query: { name: 'logo', skip: 0, take: 50 },
    })
  })
})

describe('how an item differs from this side', () => {
  test('newer here names the workspace holding it, or this side’s newest change', () => {
    const link = `section/content/workspace/document/edit/${KEY}`
    expect(
      markLine({
        mark: 'newer-here',
        change: { key: 'c', name: 'Spring launch' },
        workspace: { key: 'w', name: 'Autumn' },
        link,
      }),
    ).toEqual({ text: 'Newer here, in Autumn', link })
    expect(markLine({ mark: 'newer-here', change: { key: 'c', name: 'Spring launch' } })).toEqual({
      text: 'Newer here, in Spring launch',
    })
    expect(markLine({ mark: 'newer-here' })).toEqual({ text: 'Newer here' })
  })

  test('changed on the live site, removed on this side, only there, or nothing', () => {
    expect(markLine({ mark: 'changed-there', link: 'x' })).toEqual({
      text: 'Changed on the live site',
      link: 'x',
    })
    expect(markLine({ mark: 'removed-here' })?.text).toBe('Removed on this side')
    expect(markLine({ mark: 'only-there', link: 'x' })).toEqual({ text: 'Only on the live site' })
    expect(markLine({ mark: 'same' })).toBeUndefined()
    expect(markLine(undefined)).toBeUndefined()
  })

  test('the tree says a page not published there first, then how it differs', () => {
    expect(treeTag({ key: 'a', name: 'A', published: false, here: { mark: 'newer-here' } })).toBe(
      'Not published there',
    )
    expect(treeTag({ key: 'a', name: 'A', published: true, here: { mark: 'newer-here' } })).toBe(
      'Newer here',
    )
    expect(treeTag({ key: 'a', name: 'A', here: { mark: 'changed-there' } })).toBe('Changed there')
    expect(treeTag({ key: 'a', name: 'A', here: { mark: 'removed-here' } })).toBe('Removed here')
    expect(treeTag({ key: 'a', name: 'A', here: { mark: 'same' } })).toBeUndefined()
    expect(treeTag({ key: 'a', name: 'A' })).toBeUndefined()
  })
})

describe('a page as published there', () => {
  const page = {
    published: true,
    variants: [
      { culture: 'en-GB', name: 'About', publishedAt: '2026-12-01T10:00:00Z' },
      { culture: 'fr-FR', name: 'À propos', publishedAt: null },
    ],
    values: [
      { alias: 'title', label: 'Title', culture: 'en-GB', text: 'About us' },
      { alias: 'title', label: 'Title', culture: 'fr-FR', text: '' },
      { alias: 'logo', label: 'Logo', culture: null, text: 'logo.png' },
    ],
    change: { key: 'c', name: 'Spring launch', appliedAt: '2026-12-02T10:00:00Z' },
  }
  const iso = (at: string) => at.slice(0, 10)

  test('a tab for each culture, none for a page in one language', () => {
    expect(cultureTabs(page)).toEqual(['en-GB', 'fr-FR'])
    expect(cultureTabs({ variants: [{ culture: null }] })).toEqual([])
    expect(cultureTabs({ variants: [{ culture: 'en-GB' }] })).toEqual([])
    expect(variantFor(page, 'fr-FR')?.name).toBe('À propos')
    expect(
      variantFor({ variants: [{ culture: null, publishedAt: null }] }, undefined)?.culture,
    ).toBe(null)
  })

  test('each culture shows its own values and those every culture shares', () => {
    expect(valuesFor(page, 'en-GB').map((v) => v.text)).toEqual(['About us', 'logo.png'])
    expect(valuesFor(page, undefined)).toHaveLength(3)
  })

  test('a culture or page not published there is not live', () => {
    expect(liveIn(page, 'en-GB')).toBe(true)
    expect(liveIn(page, 'fr-FR')).toBe(false)
    expect(liveIn({ ...page, published: false }, 'en-GB')).toBe(false)
    expect(liveIn({ published: true }, undefined)).toBe(true)
  })

  test('live since the culture went live, in the change that applied it', () => {
    expect(liveSince(page, 'en-GB', iso)).toBe('Live since 2026-12-01, in Spring launch')
    expect(liveSince({ ...page, change: { ...page.change, name: null } }, 'en-GB', iso)).toBe(
      'Live since 2026-12-01',
    )
    expect(liveSince({ change: page.change, variants: [] }, undefined, iso)).toBe(
      'Live since 2026-12-02, in Spring launch',
    )
    expect(liveSince({ variants: [] }, undefined, iso)).toBeUndefined()
    expect(day('not a date')).toBe('')
  })

  test('its history there, the live version marked', () => {
    expect(
      historyRows(
        [
          { at: '2026-12-02T10:00:00Z', by: 'Ada', change: { name: 'Spring launch' }, live: true },
          { at: '2026-11-01T10:00:00Z', by: null, change: null, live: false },
        ],
        iso,
      ),
    ).toEqual([
      { at: '2026-12-02', by: 'Ada', change: 'Spring launch', live: true },
      { at: '2026-11-01', by: '', change: '', live: false },
    ])
    expect(historyRows(undefined)).toEqual([])
  })

  test('a media item’s file: its size in words, and a picture shown', () => {
    expect(fileSize(512)).toBe('512 B')
    expect(fileSize(2048)).toBe('2 KB')
    expect(fileSize(3 * 1024 * 1024)).toBe('3.0 MB')
    expect(fileSize(undefined)).toBe('')
    expect(isPicture({ mime: 'image/png' })).toBe(true)
    expect(isPicture({ mime: 'application/pdf' })).toBe(false)
    expect(isPicture(null)).toBe(false)
  })
})

describe('Live Content and Live Media', () => {
  const CONTENT = { type: 'section', alias: 'Umb.Section.Content', meta: { pathname: 'content' } }
  const MEDIA = { type: 'section', alias: 'Umb.Section.Media', meta: { pathname: 'content/media' } }
  const MEMBERS = {
    type: 'section',
    alias: 'Umb.Section.Members',
    weight: 300,
    meta: { pathname: 'member-management', cromboloSide: 'live' },
  }
  const [LIVE_CONTENT, LIVE_MEDIA] = LIVE_SECTIONS as [
    (typeof LIVE_SECTIONS)[number],
    (typeof LIVE_SECTIONS)[number],
  ]
  const SECTIONS = [CONTENT, MEDIA, MEMBERS, ...LIVE_SECTIONS]

  test('are on the live side alone, at Content’s and Media’s addresses there, with their grants', () => {
    expect(LIVE_SECTIONS.map((s) => sidesOf(s))).toEqual([['live'], ['live']])
    expect(sectionPath(LIVE_CONTENT, 'live')).toBe('live/section/content')
    expect(sectionPath(LIVE_MEDIA, 'live')).toBe('live/section/content/media')
    expect(openable(SECTIONS, ['Umb.Section.Media'], 'live').map((s) => s.alias)).toEqual([
      'Crombolo.Section.LiveMedia',
    ])
    expect(openable(SECTIONS, ['Umb.Section.Content'], 'here').map((s) => s.alias)).toEqual([
      'Umb.Section.Content',
    ])
  })

  test('each is drawn by its own layout', () => {
    const manifests = liveSectionManifests()
    expect(
      manifests
        .filter((m) => m.type === 'sectionLayout')
        .map((m) => ('forSection' in m ? m.forSection : undefined)),
    ).toEqual([
      'Crombolo.Section.Approvals',
      'Crombolo.Section.LiveContent',
      'Crombolo.Section.LiveMedia',
    ])
    expect(new Set(manifests.map((m) => m.alias)).size).toBe(manifests.length)
  })

  test('this side’s Content and Media stay where they are', () => {
    expect(forwardedPath('section/content', SECTIONS)).toBeUndefined()
    expect(
      forwardedPath(`section/content/workspace/document/edit/${KEY}`, SECTIONS),
    ).toBeUndefined()
    expect(forwardedPath('section/content/media', SECTIONS)).toBeUndefined()
    expect(forwardedPath('section/content/media/workspace/media/edit/1', SECTIONS)).toBeUndefined()
    expect(forwardedPath('section/member-management', SECTIONS)).toBe(
      'live/section/member-management',
    )
  })

  test('the switcher opens the live side at Content, as the header lists it first', () => {
    expect(
      switchPaths({ sections: SECTIONS, allowed: ['Umb.Section.Content', 'Umb.Section.Members'] })
        ?.live,
    ).toBe('live/section/content')
    expect(switchPaths({ sections: SECTIONS, allowed: ['Umb.Section.Members'] })?.live).toBe(
      'live/section/member-management',
    )
  })
})

describe('the row under the header on the live side', () => {
  test('offers Content and Media, as this side does, to whoever may open both', () => {
    expect(
      liveStripItems({ allowedSections: ['Umb.Section.Content', 'Umb.Section.Media'] }).map((i) => [
        i.label,
        i.path,
      ]),
    ).toEqual([
      ['Content', 'live/section/content'],
      ['Media', 'live/section/content/media'],
    ])
    expect(liveStripItems({ allowedSections: ['Umb.Section.Media'] })).toEqual([])
    expect(liveStripItems(undefined)).toEqual([])
  })

  test('marks the place open, and none outside them', () => {
    expect(activeLiveItem('live/section/content')).toBe('Content')
    expect(activeLiveItem(`live/section/content/item/${KEY}`)).toBe('Content')
    expect(activeLiveItem('live/section/content/media')).toBe('Media')
    expect(activeLiveItem(`live/section/content/media/item/${KEY}`)).toBe('Media')
    expect(activeLiveItem('live/section/member-management')).toBeUndefined()
    expect(activeLiveItem('section/content/media')).toBeUndefined()
  })
})
