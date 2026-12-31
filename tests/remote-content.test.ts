/**
 * Story 831: the routes that change a hosted site's content, each group of them refused for want
 * of a section, a start folder or a language, to a CI job, at too low a level, on a locked site,
 * and when a request is too large or says what it should not. docs/remote-protocol.md.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ObjectTypes } from '@crombolo/core'
import { FolderRepository, NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'

setDefaultTimeout(180_000)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})
const hosted = async (...given: Parameters<typeof hostedContent>) => {
  const site = await hostedContent(...given)
  cleanup.push(site.close)
  return site
}

const KEY = '7b0c2a52-6a3c-4f0e-9d53-0f5b8a4f3c11'
const PAGE = { path: '/Home', type: 'contentPage' }

/** A page whose blocks are each language's own. */
const BULLETIN = {
  'components/content-types/bulletin.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../components/data-types/pageBlocks.type.ts'
export const bulletin = pageType({ name: 'Bulletin', allowAtRoot: true, variesByCulture: true, properties: { blocks: { type: pageBlocks, name: 'Blocks', variesByCulture: true } } })
`,
}

/** One request to each route that writes, by the capability it is offered under. */
const WRITES: Record<string, Array<[string, unknown]>> = {
  'content-changes': [
    ['content-changes/new', PAGE],
    ['content-changes/update', { ref: '/Home', sets: [['title', 'x']] }],
    ['content-changes/plan-update', { ref: '/Home', sets: [['title', 'x']] }],
    ['content-changes/copy', { ref: '/Home', to: '/' }],
    ['content-changes/move', { refs: ['/Home'], to: '/' }],
    ['content-changes/delete', { refs: ['/Home'] }],
    ['content-changes/sort', { parent: '/', children: ['Home'] }],
  ],
  'content-publish': [
    ['content-changes/publish', { ref: '/Home' }],
    ['content-changes/unpublish', { ref: '/Home' }],
    ['content-changes/bring-back', { ref: '/Home', workspace: 'W' }],
    ['content-changes/unschedule', { ref: '/Home' }],
  ],
  'content-blocks': [
    ['content-blocks/add', { page: '/Home', property: 'blocks', type: 'highlight' }],
    ['content-blocks/move', { page: '/Home', property: 'blocks', block: 'a', place: {} }],
    ['content-blocks/remove', { page: '/Home', property: 'blocks', block: 'a' }],
    ['content-blocks/update', { page: '/Home', property: 'blocks', block: 'a', sets: [] }],
  ],
  'content-menus': [
    ['menus/main/add', { label: 'x' }],
    ['menus/main/move', { item: 'x', place: { first: true } }],
    ['menus/main/remove', { item: 'x' }],
  ],
  'content-repair': [['content-check/repair', { repair: 'place' }]],
  'content-blueprints': [['content-blueprints', { name: 'x', from: '/Home' }]],
  'media-changes': [
    ['media-changes/move', { refs: ['/Logos'], to: '/' }],
    ['media-changes/delete', { refs: ['/Logos'] }],
  ],
  dictionary: [
    ['dictionary-items/set', { name: 'Hi', culture: 'en-US', value: 'Hi' }],
    ['dictionary-items/rename', { name: 'Hi', to: 'Ho' }],
    ['dictionary-items/move', { name: 'Hi' }],
    ['dictionary-items/remove', { name: 'Hi' }],
    ['dictionary-items/import', { file: 'words.json', text: '{}' }],
  ],
  'recycle-bin-empty': [
    ['recycle-bin/plan-empty', { kinds: ['content'] }],
    ['recycle-bin/empty', { items: [{ key: KEY, kind: 'content' }] }],
  ],
}
const READS = [
  'menus/main',
  'content-blueprints',
  'content-blueprints?name=x',
  'content-check',
  'dictionary-items',
  'dictionary-items/export',
]
const every = Object.values(WRITES).flat()

const said = async (answer: Response) => ({
  status: answer.status,
  ...((await answer.json()) as { code?: string; title?: string; hint?: string }),
})
type Said = Awaited<ReturnType<typeof said>>

/** What each writing route, and removing a blueprint, says. */
async function each(site: HostedContent, as: string): Promise<Array<[string, Said]>> {
  const all: Array<[string, Said]> = []
  for (const [path, body] of every)
    all.push([path, await said(await site.ask('POST', path, body, as))])
  all.push([
    'DELETE',
    await said(await site.ask('DELETE', `content-blueprints/${KEY}`, undefined, as)),
  ])
  return all
}

/** Pages, media, Library items and menus, a folder of each kept from some people. */
async function filled(site: HostedContent) {
  const { db } = site
  const folder = async (container: string, item: string, name: string) =>
    (
      await new FolderRepository(db, container as never, item as never).create({
        name,
        parentKey: null,
      })
    ).key
  const library = {
    ours: await folder(ObjectTypes.ElementContainer, ObjectTypes.Element, 'Ours'),
    theirs: await folder(ObjectTypes.ElementContainer, ObjectTypes.Element, 'Theirs'),
  }
  const make = async (path: string, type = 'contentPage', sets: string[][] = []) =>
    (await site.done<{ key: string }>('content-changes/new', { path, type, sets })).key
  const home = await make('/Home')
  const news = await make('/Home/News')
  const story = await make('/Home/News/Story')
  const secret = await make('/Home/Secret')
  const plans = await make('/Home/Secret/Plans')
  await make('library:/Theirs/Main', 'menu', [['alias', 'main']])
  await make('library:/Ours/Foot', 'menu', [['alias', 'foot']])
  return { home, news, story, secret, plans, library }
}
/** What was changed since, newest first; a sign-in or token aside. */
const since = async (site: HostedContent, before: number) => {
  const audit = await site.audit()
  return audit
    .slice(0, audit.length - before)
    .filter((entry) => entry.entityType !== 'User')
    .map((entry) => `${entry.action} ${entry.entityType}`)
}

describe(`who may change content on a hosted site (${dialectUnderTest})`, () => {
  test('someone without the section is told so, by every group of routes', async () => {
    const site = await hosted()
    await filled(site)
    const before = (await site.audit()).length
    const members = await site.person('members', { sections: ['member'] })
    for (const [path, answer] of await each(site, members))
      expect(answer, path).toMatchObject({ status: 403, code: 'needs-section' })
    for (const path of READS)
      expect(await said(await site.ask('GET', path, undefined, members)), path).toMatchObject({
        status: 403,
        code: 'needs-section',
      })
    expect(await since(site, before)).toEqual([])
    // Pages alone are not the Library's menus, media, translations or a blueprint to remove.
    const pages = await site.person('pages', { sections: ['content'] })
    const refused = (await each(site, pages)).flatMap(([path, answer]) =>
      answer.code === 'needs-section' ? [path] : [],
    )
    expect(refused).toEqual([
      ...(WRITES['content-menus'] ?? []).map(([path]) => path),
      ...(WRITES['media-changes'] ?? []).map(([path]) => path),
      ...(WRITES.dictionary ?? []).map(([path]) => path),
      'DELETE',
    ])
  })

  test('a CI job changes nothing, and reads what its groups may', async () => {
    const site = await hosted()
    await filled(site)
    const job = await site.ci('main')
    const before = (await site.audit()).length
    for (const [path, answer] of await each(site, job))
      expect(answer, path).toMatchObject({
        status: 403,
        code: 'needs-person',
        title: 'Changing content needs a person',
      })
    expect(await since(site, before)).toEqual([])
    expect((await site.ask('GET', 'dictionary-items', undefined, job)).status).toBe(200)
    expect((await site.ask('GET', 'content-blueprints', undefined, job)).status).toBe(200)
  })

  test('a publishing request is refused to the same people', async () => {
    const site = await hosted()
    const { news } = await filled(site)
    const made = async (path: string) =>
      (
        (await (await site.ask('POST', 'content-changes/new', { ...PAGE, path })).json()) as {
          key: string
        }
      ).key
    const key = await made('/Straight')
    const before = (await site.audit()).length
    const job = await site.ci('main')
    for (const action of ['save-draft', 'publish', 'unpublish', 'bring-back'])
      for (const dryRun of [true, false])
        expect(
          await said(await site.ask('POST', `publishing/${action}`, { page: key, dryRun }, job)),
          action,
        ).toMatchObject({ status: 403, code: 'needs-person' })
    for (const who of [
      await site.person('members', { sections: ['member'] }),
      await site.person('newsroom', { start: { document: news } }),
    ])
      for (const action of ['save-draft', 'publish', 'unpublish']) {
        const answer = await site.ask('POST', `publishing/${action}`, { page: key }, who)
        const told = await answer.text()
        expect(told, action).not.toContain('"done"')
        expect(told, action).not.toContain('Straight')
      }
    expect(await since(site, before)).toEqual([])
  })

  test('a site that takes only pulls is read, and changed by none of them', async () => {
    const site = await hosted({}, { access: 'read' })
    for (const [path, answer] of await each(site, site.token)) {
      expect(answer, path).toMatchObject({ status: 403 })
      expect(answer.title, path).toContain('changes to content')
    }
    for (const path of ['content-blueprints', 'content-check', 'dictionary-items'])
      expect((await site.ask('GET', path)).status, path).toBe(200)
  })

  test('a site whose content is locked refuses each of them', async () => {
    const site = await hosted({
      contentEditing: 'locked',
      contentEditedAt: 'https://edit.example.test/crombolo',
    } as never)
    for (const [path, answer] of await each(site, site.token)) {
      expect(answer.status, path).toBe(409)
      expect(JSON.stringify(answer), path).toContain('https://edit.example.test/crombolo')
    }
    expect((await site.ask('GET', 'content-check')).status).toBe(200)
  })

  test('what is outside someone’s start folders is not found, and never named', async () => {
    const site = await hosted()
    const { news, story, plans, library } = await filled(site)
    const { key: ours } = (await (
      await site.ask('POST', 'media-items/folders', { path: '/Ours' })
    ).json()) as { key: string }
    const them = await site.person('newsroom', {
      start: { document: news, media: ours, element: library.ours },
    })
    const out = '/Home/Secret/Plans'
    const block = { page: out, property: 'blocks', block: 'a' }
    const asked: Array<[string, unknown]> = [
      ['content-changes/new', { path: `${out}/x`, type: 'contentPage' }],
      ['content-changes/update', { ref: out, sets: [['title', 'x']] }],
      ['content-changes/plan-update', { ref: out, sets: [['title', 'x']] }],
      ['content-changes/copy', { ref: out, to: news }],
      ['content-changes/copy', { ref: story, to: out }],
      ['content-changes/move', { refs: [out], to: news }],
      ['content-changes/move', { refs: [story], to: out }],
      ['content-changes/delete', { refs: [out] }],
      ['content-changes/sort', { parent: out, children: ['x'] }],
      ['content-changes/publish', { ref: out }],
      ['content-changes/unpublish', { ref: out }],
      ['content-blocks/add', { ...block, type: 'highlight' }],
      ['content-blocks/move', { ...block, place: { first: true } }],
      ['content-blocks/remove', block],
      ['content-blocks/update', { ...block, sets: [['heading', 'x']] }],
      ['content-blueprints', { name: 'x', from: out }],
    ]
    for (const [path, body] of asked) {
      const answer = await said(await site.ask('POST', path, body, them))
      expect(answer, path).toMatchObject({ status: 404, code: 'not-found' })
      expect(answer.title, path).toContain('nothing named "Secret" — there is "News"')
    }
    for (const [ref, code] of [
      [out, 404],
      [plans, 404],
      [story, 200],
    ] as const) {
      const shown = await site.ask(
        'GET',
        `content-items/${encodeURIComponent(ref)}`,
        undefined,
        them,
      )
      expect(shown.status, ref).toBe(code)
      if (code === 404) expect(await shown.text()).not.toContain('Plans"')
    }
    // The Library, its menus and media.
    const menu = await said(await site.ask('POST', 'menus/main/add', { label: 'x' }, them))
    const none = await said(await site.ask('POST', 'menus/nope/add', { label: 'x' }, them))
    expect(menu.status).toBe(none.status)
    expect(menu.title).toBe(none.title?.replaceAll('nope', 'main'))
    expect((await site.ask('POST', 'menus/foot/add', { label: 'x' }, them)).status).toBe(200)
    expect((await site.ask('GET', 'menus/main', undefined, them)).status).toBe(404)
    expect(
      await said(await site.ask('POST', 'recycle-bin/plan-empty', { kinds: ['content'] }, them)),
    ).toMatchObject({ status: 409 })
  })

  test('media outside their folder is not found either', async () => {
    const site = await hosted()
    const make = async (path: string) =>
      ((await (await site.ask('POST', 'media-items/folders', { path })).json()) as { key: string })
        .key
    const ours = await make('/Ours')
    await make('/Ours/Old')
    await make('/Theirs')
    const them = await site.person('pictures', { start: { media: ours } })
    for (const [path, body] of [
      ['media-changes/delete', { refs: ['/Theirs'] }],
      ['media-changes/move', { refs: ['/Theirs'], to: '/Ours' }],
      ['media-changes/move', { refs: ['/Ours/Old'], to: '/Theirs' }],
    ] as const) {
      const answer = await said(await site.ask('POST', path, body, them))
      expect(answer, path).toMatchObject({ status: 404 })
      expect(answer.title).toContain('nothing named "Theirs" — there is "Ours"')
    }
    const gone = await site.ask('POST', 'media-changes/delete', { refs: ['/Ours/Old'] }, them)
    expect(gone.status).toBe(200)
  })

  test('someone changes only the languages they have', async () => {
    const site = await hosted({}, { files: BULLETIN })
    await site.h.post('/umbraco/management/api/v1/language', {
      name: 'Français',
      isoCode: 'fr-FR',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    for (const culture of ['en-US', 'fr-FR'])
      await site.done(
        culture === 'en-US' ? 'content-changes/new' : 'content-changes/update',
        culture === 'en-US'
          ? { path: '/News', type: 'news', sets: [['title', 'News']], culture }
          : { ref: '/News', name: 'Nouvelles', sets: [['title', 'N']], culture },
      )
    const french = { page: '/Bulletin', property: 'blocks', culture: 'fr-FR' }
    await site.done('content-changes/new', {
      path: '/Bulletin',
      type: 'bulletin',
      culture: 'en-US',
    })
    await site.done('content-changes/update', { ref: '/Bulletin', name: 'B', culture: 'fr-FR' })
    await site.done('content-blocks/add', { ...french, type: 'highlight', alias: 'one' })
    const them = await site.person('english', {
      hasAccessToAllLanguages: false,
      languages: ['en-US'],
    })
    const before = (await site.audit()).length
    for (const [path, body] of [
      ['content-changes/new', { path: '/Vieux', type: 'news', culture: 'fr-FR' }],
      ['content-changes/update', { ref: '/News', culture: 'fr-FR', sets: [['title', 'x']] }],
      ['content-changes/publish', { ref: '/News', cultures: ['fr-FR'] }],
      ['content-changes/unpublish', { ref: '/News', cultures: ['fr-FR'] }],
      [
        'content-changes/publish',
        { ref: '/News', cultures: ['fr-FR'], at: '2098-01-04T09:00:00Z' },
      ],
      ['content-blocks/add', { ...french, type: 'highlight' }],
      ['content-blocks/update', { ...french, block: 'one', sets: [['heading', 'x']] }],
      ['content-blocks/remove', { ...french, block: 'one' }],
    ] as const) {
      const answer = await said(await site.ask('POST', path, body, them))
      expect(answer.status, `${path}: ${JSON.stringify(answer)}`).toBe(409)
      expect(answer.code, path).toBe('refused')
    }
    expect(await since(site, before)).toEqual([])
    for (const [path, body] of [
      ['content-changes/new', { path: '/Mine', type: 'bulletin', culture: 'en-US' }],
      ['content-changes/update', { ref: '/Mine', culture: 'en-US', name: 'Ours' }],
      ['content-blocks/add', { ...french, page: '/Ours', culture: 'en-US', type: 'highlight' }],
      ['content-changes/publish', { ref: '/News', cultures: ['en-US'] }],
    ] as const) {
      const answer = await site.ask('POST', path, body, them)
      expect(answer.status, `${path}: ${await answer.text()}`).toBe(200)
    }
  })
})

describe(`what a hosted site is sent (${dialectUnderTest})`, () => {
  test('a request that leaves out what it needs, or says it wrongly, is refused', async () => {
    const site = await hosted()
    for (const [path] of every) {
      for (const body of ['', 'nope', '[]', 'null'])
        expect(await said(await site.ask('POST', path, body)), path).toMatchObject({
          status: 400,
          code: 'usage',
          title: 'Send a JSON object.',
        })
      // Refused whatever it is sent (story 1122).
      if (path === 'menus/main/add' || path === 'content-changes/unschedule') continue
      const empty = await said(await site.ask('POST', path, {}))
      expect(empty, path).toMatchObject({ status: 400, code: 'usage' })
      expect(empty.title, path).toMatch(/^"\w+" is missing\.$/)
    }
    const says = async (path: string, body: unknown) =>
      (await said(await site.ask('POST', path, body))).title
    expect(await says('content-changes/new', { path: 1 })).toBe('"path" is not text.')
    expect(await says('content-changes/new', { ...PAGE, sets: [['a']] })).toBe(
      '"sets" is not a list of names and values.',
    )
    expect(await says('content-changes/new', { ...PAGE, publish: 'yes' })).toBe(
      '"publish" is not true or false.',
    )
    expect(await says('content-changes/new', { ...PAGE, key: 'mine' })).toBe(
      'The key is not a uuid.',
    )
    expect(await says('content-changes/delete', { refs: '/Home' })).toBe(
      '"refs" is not a list of text.',
    )
    expect(await says('content-changes/unschedule', { ref: '/Home' })).toBe(
      'A page has no time of its own. Schedule the workspace.',
    )
    expect(await says('content-changes/publish', { ref: '/Home', dryRun: true })).toBe(
      'What publishing a page would do is asked of publishing.',
    )
    expect(await says('recycle-bin/empty', { items: [{ key: KEY, kind: 'x' }] })).toBe(
      '"items" is not a list of keys and kinds.',
    )
    expect((await site.ask('DELETE', 'content-blueprints/mine')).status).toBe(400)
  })

  test('a request is no larger than the site takes', async () => {
    const site = await hosted({ maxRequestBodyBytes: 2000 })
    const text = 'x'.repeat(3000)
    for (const [path] of every)
      expect(await said(await site.ask('POST', path, { text })), path).toMatchObject({
        status: 413,
      })
    const small = await site.ask('POST', 'content-changes/new', PAGE)
    expect(small.status, await small.clone().text()).toBe(200)
  })

  test('an operation answers what the command says, recorded as the person’s own', async () => {
    const site = await hosted()
    const { home, story } = await filled(site)
    const them = await site.person('editors')
    const update = { ref: '/Home', sets: [['title', 'Hello']] }
    const plan = await site.ask('POST', 'content-changes/plan-update', update, them)
    expect(await plan.json()).toMatchObject({ key: home, path: '/Home' })
    const dry = await site.ask('POST', 'content-changes/update', { ...update, dryRun: true }, them)
    expect(dry.status).toBe(200)
    const count = (await site.audit()).length
    const saved = await site.ask('POST', 'content-changes/update', update, them)
    expect(saved.headers.get('cache-control')).toBe('no-store')
    expect(await saved.json()).toMatchObject({ key: home, path: '/Home' })
    const audit = await site.audit()
    expect(audit.length).toBeGreaterThan(count)
    expect(audit[0]).toMatchObject({ userName: 'editors@example.com', source: 'request' })

    const word = { name: 'Hi', culture: 'en-US', value: 'Hi' }
    for (const changed of [true, false])
      expect(
        await (await site.ask('POST', 'dictionary-items/set', word, them)).json(),
      ).toMatchObject({ changed })
    const made = await site.done<{ key: string }>('content-blueprints', {
      name: 'Landing',
      from: '/Home',
    })
    const removed = await site.ask('DELETE', `content-blueprints/${made.key}`, undefined, them)
    expect(await removed.json()).toEqual({ key: made.key, workspace: null })
    await site.done('content-changes/delete', { refs: [story] })
    const { items } = await site.done<{ items: unknown[] }>('recycle-bin/plan-empty', {
      kinds: ['content'],
    })
    expect(items).toMatchObject([{ key: story }])
    expect(await site.done('recycle-bin/empty', { items })).toMatchObject({ deleted: [story] })
    expect(await new NodeRepository(site.db).byKey(story)).toBeUndefined()
    const recorded = (await site.audit()).map((e) => `${e.action} ${e.entityType} ${e.userName}`)
    expect(recorded).toEqual(
      expect.arrayContaining([
        'Save DictionaryItem editors@example.com',
        'Delete DocumentBlueprint editors@example.com',
        expect.stringMatching(/^EmptyRecycleBin Document /),
      ]),
    )
    expect(recorded.filter((entry) => entry.includes('DictionaryItem'))).toHaveLength(1)
  })
})
