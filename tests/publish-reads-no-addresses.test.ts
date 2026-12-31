/**
 * Story 945: a publish asks the published cache for addresses only where one could change, so on
 * a large site it does not wait while every page is read again. Where one does change, each old
 * address of the page and of those below it redirects, however it was published.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, RedirectRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const type = (alias: string, varies: boolean, ownField: boolean) => `import {
  pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  variesByCulture: ${varies},
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: ${varies} },
    umbracoUrlName: { type: textstring, name: 'Address', variesByCulture: ${ownField} },
  },
})
`

type Names = Record<string, string>
type Value = { alias: string; culture: string | null; segment: null; value: unknown }
const field = (value: string, culture: string | null = null): Value => ({
  alias: 'umbracoUrlName',
  culture,
  segment: null,
  value,
})
const titled = (value: string, culture: string | null = null): Value => ({
  alias: 'title',
  culture,
  segment: null,
  value,
})
const variantsOf = (names: Names) =>
  Object.entries(names).map(([culture, name]) => ({
    culture: culture || null,
    segment: null,
    name,
  }))

/** `plain` varies by nothing, `shared` has one address field for every language, `own` one in each. */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'publish-addresses-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    ...Object.fromEntries(
      [
        ['plain', false, false],
        ['shared', true, false],
        ['own', true, true],
      ].flatMap(([alias, varies, ownField]) => [
        [
          `components/content-types/${alias}.type.ts`,
          type(alias as string, varies as boolean, ownField as boolean),
        ],
        [`components/content-types/${alias}.tsx`, 'export default () => <main />\n'],
      ]),
    ),
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const { db, cache } = h.server
  const ok = async (sent: Promise<Response>) => {
    const response = await sent
    if (response.status >= 300) throw new Error(`${response.status}: ${await response.text()}`)
    return response
  }
  const send = (method: string, path: string, body: unknown, workspace?: string) =>
    ok(
      h.call(path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        body: JSON.stringify(body),
      }),
    )
  await send('POST', `${V1}/language`, {
    isoCode: 'da-DK',
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const types = new ContentTypeRepository(db)
  const page = async (
    alias: 'plain' | 'shared' | 'own',
    names: Names,
    parent: string | null = null,
    values: Value[] = [],
    workspace?: string,
  ) => {
    const document = {
      documentType: { id: (await types.byAlias(alias))?.key },
      parent: parent ? { id: parent } : null,
      values,
      variants: variantsOf(names),
    }
    const created = await send('POST', `${V1}/document`, document, workspace)
    return created.headers.get('umb-generated-resource') as string
  }
  const save = (key: string, names: Names, values: Value[] = [], workspace?: string) =>
    send('PUT', `${V1}/document/${key}`, { values, variants: variantsOf(names) }, workspace)
  /** How many times addresses were read from the cache while `run` ran. */
  const read = async (run: () => Promise<unknown>) => {
    let times = 0
    const routes = cache.routes.bind(cache)
    cache.routes = (...args) => {
      times++
      return routes(...args)
    }
    try {
      await run()
    } finally {
      cache.routes = routes
    }
    return times
  }
  /** Each address that redirects, with its language, in order. */
  const redirected = async () =>
    (await new RedirectRepository(db).all())
      .map((rule) => (rule.culture ? `${rule.culture} ${rule.pattern}` : rule.pattern))
      .sort()
  /** The same, whichever language: a page in none answers in each. */
  const moved = async () => [
    ...new Set((await new RedirectRepository(db).all()).map((rule) => rule.pattern).sort()),
  ]
  /** Danish answers at a hostname of its own, so that its pages have addresses. */
  const danish = (key: string) =>
    send('PUT', `${V1}/document/${key}/domains`, {
      defaultIsoCode: null,
      domains: [
        { domainName: 'en.example.com', isoCode: 'en-US' },
        { domainName: 'da.example.com', isoCode: 'da-DK' },
      ],
    })
  const workspace = async (name: string) =>
    ((await (await send('POST', WORKSPACES, { name })).json()) as { key: string }).key
  const goLive = (key: string) => send('POST', `${WORKSPACES}/${key}/publish`, {})
  /** Several saves in one workspace, whose publish is what this answers with. */
  const saved = async (...saves: Array<[key: string, names: Names, values?: Value[]]>) => {
    const key = await workspace('Changes')
    for (const [page, names, values] of saves) await save(page, names, values, key)
    return () => goLive(key)
  }
  return {
    h,
    db,
    send,
    page,
    save,
    read,
    redirected,
    moved,
    danish,
    workspace,
    goLive,
    saved,
  }
}

const EN_DA = { 'en-US': 'Home', 'da-DK': 'Hjem' }

describe(`a publish that changes no address (${dialectUnderTest})`, () => {
  test('reads none, for one page, its first publish and those below it', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home, [field('who-we-are')])
    const same = { '': 'About' }
    const one = await s.saved([about, same, [field('who-we-are'), titled('Saved')]])
    expect(await s.read(one)).toBe(0)
    expect(await s.read(() => s.page('plain', { '': 'New' }, home))).toBe(0)
    const both = await s.saved(
      [home, { '': 'Home' }, [titled('Again')]],
      [about, same, [field('who-we-are'), titled('Again')]],
    )
    expect(await s.read(both)).toBe(0)
    expect(await s.redirected()).toEqual([])
  })

  test('reads none for a language’s words, and reads them for a new name in one', async () => {
    const s = await site()
    const home = await s.page('own', EN_DA)
    const names = { 'en-US': 'About', 'da-DK': 'Om os' }
    const about = await s.page('own', names, home, [field('om', 'da-DK')])
    const words = [field('om', 'da-DK'), titled('Saved', 'en-US')]
    expect(await s.read(await s.saved([about, names, words]))).toBe(0)
    const renamed = { ...names, 'da-DK': 'Kontakt' }
    const moves = await s.saved([about, renamed, [field('kontakt', 'da-DK')]])
    expect(await s.read(moves)).toBeGreaterThan(0)
  })

  test('reads none for a workspace’s', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home)
    const sale = await s.workspace('Sale')
    await s.save(about, { '': 'About' }, [titled('On sale')], sale)
    expect(await s.read(() => s.goLive(sale))).toBe(0)
  })

  test('is answered though the site can’t be read again yet', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home)
    const goLive = await s.saved([about, { '': 'About' }, [titled('Quick')]])
    const { cache } = s.h.server
    const fresh = cache.fresh.bind(cache)
    cache.fresh = () => new Promise(() => {})
    try {
      await goLive()
    } finally {
      cache.fresh = fresh
    }
  }, 15_000)
})

describe(`a publish that changes an address (${dialectUnderTest})`, () => {
  test('redirects each language’s own, the page’s and those below it', async () => {
    const s = await site()
    const home = await s.page('own', EN_DA)
    await s.danish(home)
    const about = await s.page('own', { 'en-US': 'About', 'da-DK': 'Om os' }, home)
    await s.page('own', { 'en-US': 'Team', 'da-DK': 'Hold' }, about)
    const danish = [field('kontakt', 'da-DK')]
    await s.save(about, { 'en-US': 'About', 'da-DK': 'Om os' }, danish)
    expect(await s.redirected()).toEqual(['da-DK /om-os', 'da-DK /om-os/hold'])
    await s.save(about, { 'en-US': 'Contact', 'da-DK': 'Om os' }, danish)
    expect(await s.redirected()).toEqual([
      'da-DK /om-os',
      'da-DK /om-os/hold',
      'en-US /about',
      'en-US /about/team',
    ])
  })

  test('redirects every language moved by the address field they share', async () => {
    const s = await site()
    const home = await s.page('shared', EN_DA)
    await s.danish(home)
    const names = { 'en-US': 'About', 'da-DK': 'Om os' }
    const about = await s.page('shared', names, home)
    await s.save(about, names, [field('who')])
    expect(await s.redirected()).toEqual(['da-DK /om-os', 'en-US /about'])
  })

  test('redirects a page whose name another took in the same workspace, saved again under it', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home)
    const swap = await s.workspace('Swap')
    await s.save(about, { '': 'Info' }, [], swap)
    // Free there, since the page above is called something else in it.
    await s.page('plain', { '': 'About' }, home, [], swap)
    // Live as About, and sent as About, which is taken: it becomes About (1).
    await s.save(about, { '': 'About' }, [], swap)
    await s.goLive(swap)
    expect(await s.moved()).toEqual(['/about'])
  })

  test('redirects the field emptied, which gives the page its name’s address', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home, [field('who')])
    await s.save(about, { '': 'About' }, [field('')])
    expect(await s.moved()).toEqual(['/who'])
  })

  test('redirects a page renamed, and those below it', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home)
    const team = await s.page('plain', { '': 'Team' }, about)
    await s.page('plain', { '': 'Ann' }, team)
    await s.save(team, { '': 'People' })
    expect(await s.moved()).toEqual(['/about/team', '/about/team/ann'])
  })

  test('redirects several published at once, one of them below another', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home)
    const team = await s.page('plain', { '': 'Team' }, about)
    const news = await s.page('plain', { '': 'News' }, home)
    const goLive = await s.saved(
      [about, { '': 'Contact' }],
      [team, { '': 'People' }],
      [news, { '': 'News' }, [titled('Today')]],
    )
    await goLive()
    expect(await s.moved()).toEqual(['/about', '/about/team'])
  })

  test('redirects what a workspace renamed, and what it moved, with those below', async () => {
    const s = await site()
    const home = await s.page('plain', { '': 'Home' })
    const about = await s.page('plain', { '': 'About' }, home)
    await s.page('plain', { '': 'Team' }, about)
    const news = await s.page('plain', { '': 'News' }, home)
    const sale = await s.workspace('Sale')
    await s.save(about, { '': 'Contact' }, [], sale)
    await s.send('PUT', `${V1}/document/${news}/move`, { target: { id: about } }, sale)
    expect(await s.moved()).toEqual([])
    await s.goLive(sale)
    expect(await s.moved()).toEqual(['/about', '/about/team', '/news'])
  })
})
