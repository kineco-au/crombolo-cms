/**
 * Story 904: what a type may be composed of is the same wherever it is said, so that no type
 * saved in Main stops the types of a workspace.
 */

import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { loadSchemaDirectory, siteFiles, validateSchemaSet } from '@crombolo/schema'
import { bootstrapDatabase } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const type = (alias: string, call: string, more = '', imports = '') => ({
  [`components/content-types/${alias}.type.ts`]: `import { ${['textstring', call].sort().join(', ')} } from '@crombolo/crombolo/schema'
${imports}
export const ${alias} = ${call}({
  name: '${alias}',${more}
  properties: { ${alias}Words: { type: textstring, name: 'Words' } },
})
`,
})
const from = (alias: string) => `import { ${alias} } from './${alias}.type.ts'\n`
/** A page type, a block type, a composition and a form's type, none composed of another. */
const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  ...type('news', 'pageType'),
  ...type('card', 'blockType'),
  ...type('byline', 'composition'),
  ...type('asked', 'formType'),
}
/** A form's type of a page, which its definition may not say. */
const ASKED_OF_NEWS = type('asked', 'formType', '\n  compositions: [news],', from('news'))

const model = (alias: string, of: string[], more = {}) => ({
  alias,
  name: alias,
  icon: 'icon-document',
  description: null,
  allowedAsRoot: false,
  allowedInLibrary: false,
  variesByCulture: false,
  variesBySegment: false,
  isElement: false,
  collection: null,
  containers: [],
  properties: [],
  compositions: of.map((id) => ({ documentType: { id }, compositionType: 'Composition' })),
  allowedDocumentTypes: [],
  parent: null,
  cleanup: {
    preventCleanup: false,
    keepAllVersionsNewerThanDays: null,
    keepLatestVersionPerDayForDays: null,
  },
  allowedTemplates: [],
  defaultTemplate: null,
  ...more,
})

interface Offering {
  id?: string
  isElement: boolean
  currentCompositeIds?: string[]
  variesByCulture?: boolean
  isForm?: boolean
}

async function site(files: Record<string, string> = FILES) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'composed-types-'))
  made.push(root)
  writeFiles(root, files)
  const admin = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(admin)
  const call = (method: string, path: string, body?: unknown, workspace?: string) =>
    admin.call(path.startsWith('/umbraco') ? path : `${V1}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (answer: Response, status = 200) => {
    expect(answer.status, await answer.clone().text()).toBe(status)
    return answer
  }
  const opened = async (name: string) => {
    const answer = await ok(await admin.post(WORKSPACES, { name }), 201)
    return ((await answer.json()) as { key: string }).key
  }
  const publish = async (workspace: string) =>
    ok(await admin.post(`${WORKSPACES}/${workspace}/publish`, {}))
  const keyOf = async (alias: string, workspace?: string) => {
    const found = await ok(
      await call('GET', '/tree/document-type/root?skip=0&take=100', undefined, workspace),
    )
    const { items } = (await found.json()) as { items: Array<{ id: string; name: string }> }
    return items.find((item) => item.name === alias)?.id as string
  }
  /** What a type is composed of, by name. */
  const composedOf = async (key: string, workspace?: string) => {
    const read = await ok(await call('GET', `/document-type/${key}`, undefined, workspace))
    const { compositions } = (await read.json()) as {
      compositions: Array<{ documentType: { id: string } }>
    }
    const names: string[] = []
    for (const { documentType } of compositions) {
      const one = await ok(
        await call('GET', `/document-type/${documentType.id}`, undefined, workspace),
      )
      names.push(((await one.json()) as { name: string }).name)
    }
    return names.sort()
  }
  /** A type saved as it is, made from these. */
  const compose = async (key: string, of: string[], workspace?: string) => {
    const read = await ok(await call('GET', `/document-type/${key}`, undefined, workspace))
    const { compositions } = model('', of)
    const body = { ...((await read.json()) as object), compositions }
    return call('PUT', `/document-type/${key}`, body, workspace)
  }
  const post = (alias: string, of: string[], more = {}, workspace?: string) => {
    const id = crypto.randomUUID()
    return call('POST', '/document-type', { id, ...model(alias, of, more) }, workspace)
  }
  const type = async (...args: Parameters<typeof post>) =>
    (await ok(await post(...args), 201)).headers.get('umb-generated-resource') as string
  const offered = async (body: Offering, workspace?: string) => {
    const answer = await ok(
      await call(
        'POST',
        '/document-type/available-compositions',
        { id: null, currentPropertyAliases: [], currentCompositeIds: [], ...body },
        workspace,
      ),
    )
    return (await answer.json()) as Array<{ id: string; name: string }>
  }
  /** What is wrong with the site's files, and what one of its types is composed of there. */
  const kept = () => loadSchemaDirectory(join(root, 'schema'))
  const inFile = (alias: string) =>
    kept().set.contentTypes.find((one) => one.alias === alias)?.compositions
  return {
    root,
    admin,
    call,
    ok,
    opened,
    publish,
    keyOf,
    composedOf,
    compose,
    post,
    type,
    offered,
    kept,
    inFile,
  }
}

const ELEMENT = { isElement: true }

test('a field that varies, however far down, is named with the way to it (story 977)', () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'composed-far-'))
  made.push(root)
  const varying = '\n  variesByCulture: true,'
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    ...type('news', 'pageType', '\n  compositions: [hero],', from('hero')),
    ...type('hero', 'composition', `${varying}\n  compositions: [strip],`, from('strip')),
    ...type('strip', 'composition', `${varying}\n  compositions: [intro],`, from('intro')),
    ...type('intro', 'composition', varying),
  })
  const intro = join(root, 'components/content-types/intro.type.ts')
  writeFileSync(
    intro,
    readFileSync(intro, 'utf8').replace(
      "name: 'Words' }",
      "name: 'Words', variesByCulture: true }",
    ),
  )
  const problems = validateSchemaSet(loadSchemaDirectory(join(root, 'schema')).set)
  expect(problems.map((p) => [p.file, p.message])).toEqual([
    [
      'schema/content-types/news',
      '"intro" has a field that varies by language, "Words" (hero -> strip -> intro), so this type must vary by language too',
    ],
  ])
})

for (const place of ['Main', 'a workspace'] as const) {
  const inPlace = async (s: Awaited<ReturnType<typeof site>>) =>
    place === 'Main' ? undefined : s.opened('Cards')

  describe(`types composed in ${place} (${dialectUnderTest}, story 904)`, () => {
    for (const isElement of [false, true])
      test(`each type offered to a ${isElement ? 'block' : 'page'} type is taken, and stops no workspace`, async () => {
        const s = await site()
        const at = await inPlace(s)
        const list = await s.offered({ isElement }, at)
        const names = list.map((one) => one.name)
        for (const name of ['card', 'Menu', ...(isElement ? [] : ['news', 'byline', 'File'])])
          expect(names).toContain(name)
        const aliases: string[] = []
        for (const [i, one] of list.entries()) {
          const alias = `made${i}`
          await s.type(alias, [one.id], { isElement }, at)
          aliases.push(alias)
        }
        if (at) await s.publish(at)
        expect(s.kept().problems).toEqual([])
        for (const alias of aliases) expect(s.inFile(alias), alias).toHaveLength(1)

        const other = await s.opened('Others')
        await s.type('elsewhere', [], {}, other)
        for (const [i, alias] of aliases.entries())
          expect(await s.composedOf(await s.keyOf(alias, other), other)).toEqual([
            names[i] as string,
          ])
        await s.publish(other)
        expect(s.kept().problems).toEqual([])
      })

    test('a block type takes on another, and lets it go', async () => {
      const s = await site()
      const at = await inPlace(s)
      const [card, byline] = [await s.keyOf('card'), await s.keyOf('byline')]
      const promo = await s.type('promo', [], ELEMENT)
      const put = async (of: string[]) => s.ok(await s.compose(promo, of, at))
      await put([card, byline])
      expect(await s.composedOf(promo, at)).toEqual(['byline', 'card'])
      await put([byline])
      expect(await s.composedOf(promo, at)).toEqual(['byline'])
      if (at) await s.publish(at)
      expect(s.inFile('promo')).toEqual(['byline'])
      expect(s.kept().problems).toEqual([])
    })

    test('a block type of another is imported from its own file', async () => {
      const s = await site()
      const promo = await s.type('promo', [await s.keyOf('card')], ELEMENT)
      const xml = await (await s.call('GET', `/document-type/${promo}/export`)).text()
      expect(xml).toContain('card')
      await s.ok(await s.call('DELETE', `/document-type/${promo}`))
      const at = await inPlace(s)
      const file = crypto.randomUUID()
      const form = new FormData()
      form.set('Id', file)
      form.set('File', new File([xml], 'promo.udt'))
      await s.ok(await s.admin.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
      const back = await s.call('POST', '/document-type/import', { file: { id: file } }, at)
      const key = (await s.ok(back, 201)).headers.get('umb-generated-resource') as string
      expect(await s.composedOf(key, at)).toEqual(['card'])
      if (at) await s.publish(at)
      expect(s.inFile('promo')).toEqual(['card'])
      await s.type('elsewhere', [], {}, await s.opened('Others'))
    })

    test("a form's type is offered compositions alone, and refused any other by name", async () => {
      const s = await site()
      const at = await inPlace(s)
      const asked = await s.keyOf('asked')
      const form = { isElement: false, id: asked }
      expect((await s.offered(form, at)).map((one) => one.name).sort()).toEqual([
        'Caching',
        'Search & sharing',
        'byline',
      ])
      const put = (of: string[]) => s.compose(asked, of, at)
      for (const name of ['news', 'card', 'File', 'Menu']) {
        const refused = await put([await s.keyOf(name)])
        const said = await refused.text()
        expect(refused.status, said).toBe(400)
        expect(said).toContain('asked')
        expect(said).toContain(name)
      }
      expect(await s.composedOf(asked, at)).toEqual([])
      await s.ok(await put([await s.keyOf('byline')]))
      if (at) await s.publish(at)
      expect(s.inFile('asked')).toEqual(['byline'])
      expect(s.kept().problems).toEqual([])
    })
  })
}

describe(`a site that has one (${dialectUnderTest}, story 904)`, () => {
  const HELD = {
    ...FILES,
    ...type(
      'promo',
      'blockType',
      '\n  compositions: [card, news],',
      `${from('card')}${from('news')}`,
    ),
  }

  test('its files are read, and it is taken off in Main or in a workspace', async () => {
    const s = await site(HELD)
    expect(s.kept().problems).toEqual([])
    const promo = await s.keyOf('promo')
    expect(await s.composedOf(promo)).toEqual(['card', 'news'])
    const at = await s.opened('Cards')
    const news = await s.keyOf('news')
    const put = (of: string[], workspace?: string) => s.compose(promo, of, workspace)
    await s.ok(await put([news], at))
    expect(await s.composedOf(promo, at)).toEqual(['news'])
    expect(await s.composedOf(promo)).toEqual(['card', 'news'])
    await s.publish(at)
    expect(s.inFile('promo')).toEqual(['news'])
    await s.ok(await put([]))
    expect(s.inFile('promo')).toEqual([])
  })

  // Fails until story 1285, as the next does: a type broken in Main has no way back through a workspace.
  test('one of a type that ships, left without a file, is given one when it is saved', async () => {
    const s = await site()
    const menu = await s.keyOf('Menu')
    const leaflet = await s.type('leaflet', [menu], { allowedAsRoot: true })
    const page = {
      documentType: { id: leaflet },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'One' }],
    }
    await s.ok(await s.call('POST', '/document', page), 201)
    // An earlier release wrote none.
    rmSync(join(s.root, 'components/content-types/leaflet.type.ts'))
    const at = await s.opened('Cards')
    const refused = await s.post('elsewhere', [], {}, at)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('leaflet')
    await s.ok(await s.compose(leaflet, [menu]))
    expect(s.inFile('leaflet')).toEqual(['menu'])
    await s.type('elsewhere', [], {}, at)
    await s.publish(at)
    expect(await s.composedOf(leaflet)).toEqual(['Menu'])
  })

  // Fails until story 1285.
  test("a form's type already of a page: a workspace says which type, and Main takes it off", async () => {
    const s = await site()
    const asked = await s.keyOf('asked')
    // As an earlier release wrote it.
    writeFiles(s.root, ASKED_OF_NEWS)
    const at = await s.opened('Cards')
    const refused = await s.post('elsewhere', [], {}, at)
    const said = await refused.text()
    expect(refused.status, said).toBe(409)
    expect(said).toContain('asked')
    expect(said).toContain('news')
    await s.ok(await s.compose(asked, []))
    expect(s.kept().problems).toEqual([])
    await s.type('elsewhere', [], {}, at)
  })
})

test('a change from another site brings a block type of another (story 904)', async () => {
  const there = await site()
  const at = await there.opened('Cards')
  await there.type('promo', [await there.keyOf('card')], ELEMENT, at)
  await there.publish(at)
  const list = (await (await there.admin.call(CHANGES)).json()) as { items: Array<{ id: string }> }
  const send = async (s: typeof there, path: string, init: RequestInit = {}) =>
    s.admin.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string>),
          authorization: `Bearer ${await s.admin.bearer()}`,
        },
      }),
    )
  const taken = await there.ok(await send(there, `${CHANGES}/${list.items[0]?.id}/bundle`))
  const sha = taken.headers.get('crombolo-sha256') as string
  const body = await taken.arrayBuffer()
  open.splice(open.indexOf(there.admin), 1)
  await there.admin.db.close()

  const here = await site()
  const groups = new UserGroupRepository(here.admin.server.db)
  const group = await groups.byAlias('admin')
  if (!group) throw new Error('no administrators')
  await groups.save({
    ...group,
    permissions: [...group.permissions, RemotePermissions.InstallCode],
  })
  const headers = { 'crombolo-sha256': sha, 'content-type': 'application/gzip' }
  await here.ok(await send(here, `${CHANGES}?publish=true`, { method: 'PUT', body, headers }))
  expect(here.inFile('promo')).toEqual(['card'])
  expect(await here.composedOf(await here.keyOf('promo'))).toEqual(['card'])
  await here.type('elsewhere', [], {}, await here.opened('Others'))
})

test('a site written from its definitions says it too (story 904)', async () => {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'composed-types-'))
  made.push(dir)
  writeFiles(dir, {
    ...FILES,
    ...type('promo', 'blockType', '\n  compositions: [card],', from('card')),
  })
  const { set, problems } = loadSchemaDirectory(join(dir, 'schema'))
  expect([...problems, ...validateSchemaSet(set)]).toEqual([])
  const file = siteFiles(set).find((one) => one.path.endsWith('/promo.type.ts'))
  expect(file?.text).toContain('compositions: [card]')
})

test('from the command line, here and in a workspace (story 904)', async () => {
  const here = localSite('composed-types')
  made.push(here.dir)
  writeFiles(here.dir, FILES)
  await (await bootstrapDatabase(here.config)).db.close()
  const run = (...args: string[]) =>
    cliLive(here, [...args, '-o', 'json'], { CROMBOLO_WORKSPACES: 'true' })
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
    return JSON.parse(done.out)
  }
  const fileOf = (alias: string) =>
    join(here.config.componentsDir, 'content-types', `${alias}.type.ts`)
  const there = ['--workspace', 'Cards']
  const refused = (...where: string[]) => {
    const done = run('types', 'update', 'asked', '--compose', 'news', ...where)
    expect(done.code).not.toBe(0)
    expect(`${done.out}${done.err}`).toContain('news')
  }
  const compose = (alias: string, ...more: string[]) => ok('types', 'update', alias, ...more)
  ok('types', 'new', 'content-type', 'promo', '--element', '--compose', 'card')
  compose('promo', '--compose', 'menuItem')
  compose('promo', '--decompose', 'card')
  compose('promo', '--compose', 'card')
  refused()
  ok('types', 'new', 'content-type', 'teaser', '--element', '--compose', 'card', ...there)
  compose('promo', '--decompose', 'card', '--compose', 'news', ...there)
  refused(...there)
  expect(readFileSync(fileOf('promo'), 'utf8')).toContain('compositions: [menuItem, card]')
  expect(readFileSync(fileOf('asked'), 'utf8')).not.toContain('news')
  expect(existsSync(fileOf('teaser'))).toBe(false)
  ok('types', 'check')
})

for (const place of ['Main', 'a workspace'] as const)
  describe(`compositions a save takes, in ${place} (${dialectUnderTest}, story 923)`, () => {
    const VARIED = {
      ...FILES,
      'components/content-types/intro.type.ts': `import { composition, textstring } from '@crombolo/crombolo/schema'

export const intro = composition({
  name: 'intro',
  variesByCulture: true,
  properties: { opening: { type: textstring, name: 'Opening words', variesByCulture: true } },
})
`,
    }
    const inPlace = async (s: Awaited<ReturnType<typeof site>>) =>
      place === 'Main' ? undefined : s.opened('Cards')

    test('one with a field that varies by language is for a type that does', async () => {
      const s = await site(VARIED)
      const at = await inPlace(s)
      const names = async (more: Omit<Offering, 'isElement'>) =>
        (await s.offered({ isElement: false, ...more }, at)).map((one) => one.name)
      expect(await names({ variesByCulture: false })).not.toContain('intro')
      expect(await names({ variesByCulture: false })).toContain('byline')
      expect(await names({ variesByCulture: true })).toContain('intro')
      // Nothing said, as Umbraco's own back office asks: a saved type is as it was saved.
      const [plain, varied] = [
        await s.type('plain', [], {}, at),
        await s.type('varied', [], { variesByCulture: true }, at),
      ]
      expect(await names({ id: plain })).not.toContain('intro')
      expect(await names({ id: varied })).toContain('intro')
      // Changed since, and not saved yet.
      expect(await names({ id: plain, variesByCulture: true })).toContain('intro')
      expect(await names({ id: varied, variesByCulture: false })).not.toContain('intro')
      // Already chosen, it stays, to be taken off.
      const intro = await s.keyOf('intro', at)
      expect(await names({ id: plain, currentCompositeIds: [intro] })).toContain('intro')

      const refused = await s.compose(plain, [intro], at)
      const said = await refused.text()
      expect(refused.status, said).toBe(400)
      expect(said).toContain('Opening words')
      await s.ok(await s.compose(varied, [intro], at))
      expect(await s.composedOf(varied, at)).toEqual(['intro'])
    })

    test('one that takes such a field from its own composition is refused with the way to it (story 977)', async () => {
      const s = await site({
        ...VARIED,
        ...type(
          'hero',
          'composition',
          '\n  variesByCulture: true,\n  compositions: [intro],',
          from('intro'),
        ),
      })
      const at = await inPlace(s)
      const names = async (more: Omit<Offering, 'isElement'>) =>
        (await s.offered({ isElement: false, ...more }, at)).map((one) => one.name)
      // What is composed of others is in no list, as in Umbraco's, and may be named.
      expect(await names({ variesByCulture: false })).not.toContain('hero')
      const plain = await s.type('plain', [], {}, at)
      const hero = await s.keyOf('hero', at)
      const refused = await s.compose(plain, [hero], at)
      const said = await refused.text()
      expect(refused.status, said).toBe(400)
      expect(said).toContain('Opening words')
      expect(said).toContain('hero -> intro')
    })

    test("a form's type not saved yet is offered compositions alone", async () => {
      const s = await site(VARIED)
      const at = await inPlace(s)
      const list = await s.offered({ isElement: false, isForm: true, variesByCulture: false }, at)
      expect(list.map((one) => one.name).sort()).toEqual(['Caching', 'Search & sharing', 'byline'])
    })
  })

test(`a media type is offered what its save takes (${dialectUnderTest}, story 923)`, async () => {
  const s = await site({
    ...FILES,
    'components/media-types/captioned.type.ts': `import { mediaType, textstring } from '@crombolo/crombolo/schema'

export const captioned = mediaType({
  name: 'captioned',
  variesByCulture: true,
  properties: { caption: { type: textstring, name: 'Caption', variesByCulture: true } },
})
`,
  })
  const names = async (more: object) => {
    const body = { id: null, currentPropertyAliases: [], currentCompositeIds: [], ...more }
    const answer = await s.call('POST', '/media-type/available-compositions', body)
    return ((await (await s.ok(answer)).json()) as Array<{ name: string }>).map((one) => one.name)
  }
  expect(await names({ variesByCulture: false })).not.toContain('captioned')
  expect(await names({ variesByCulture: true })).toContain('captioned')
})
