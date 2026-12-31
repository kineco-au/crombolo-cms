/**
 * Story 1261: a site replaced by one at an earlier schema version. What it keeps, and what is
 * brought back, is live at the version it is now at, whatever version first brought it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport, revertSections } from '@crombolo/cli'
import { typeTemplateKey } from '@crombolo/core'
import {
  asMainWriter,
  type ContentKind,
  ContentTypeRepository,
  currentSchemaState,
  DocumentRepository,
  overtakenBy,
  type SchemaStateRow,
} from '@crombolo/data'
import {
  checkSchemaDirectory,
  exportSite,
  type ServerHandle,
  syncSchemaDirectory,
} from '@crombolo/server'
import { revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { ADMIN, ORIGIN, signedInServer, signIn, V1 } from './support/harness.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'
import { secondServer } from './support/second-server.ts'

setDefaultTimeout(180_000)

const open: Array<{ db: { close(): Promise<void> } }> = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const temp = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const from = "from '@crombolo/crombolo/schema'"
const text = (alias: string, more = '') =>
  `${alias}: { type: textstring, name: '${alias}'${more} },`
const VIEW = `export default function Page({ model }) {
  return <main>{model.text('title')}|{model.text('extra')}|{model.text('later')}|{model.text('newer')}|{(model.value('list') ?? []).map((b) => b.content.text('extra')).join()}</main>
}
`

/** How much of the site there is: as it began, with what 1.2.0 added, or with a field more. */
type Has = 'first' | 'added' | 'newer'

const files = (version: string, has: Has): Record<string, string> => {
  const added = has !== 'first'
  const extra = added ? text('extra') : ''
  return {
    'schema/schema.ts': schemaTs(version),
    'components/data-types/quotes.type.ts': `import { dataType } ${from}
import { quote } from '../content-types/quote.type.ts'
export const quotes = dataType({ name: 'Quotes', editor: 'Umbraco.BlockList', blocks: [{ element: quote }] })
`,
    'components/content-types/quote.type.ts': `import { blockType, textstring } ${from}
export const quote = blockType({ name: 'Quote', allowInLibrary: true, properties: { ${text('title')} ${extra} } })
`,
    'components/content-types/plain.type.ts': `import { pageType, textstring } ${from}
import { quotes } from '../data-types/quotes.type.ts'
export const plain = pageType({ name: 'Plain', allowAtRoot: true, properties: {
  ${text('title')} list: { type: quotes, name: 'list' },
  ${added ? text('extra', ', mandatory: true') + text('later', ", since: '1.1.0'") : ''}
  ${has === 'newer' ? text('newer') : ''}
} })
`,
    'components/content-types/plain.tsx': VIEW,
    'components/media-types/photo.type.ts': `import { mediaType, textstring } ${from}
export const photo = mediaType({ name: 'Photo', allowAtRoot: true, properties: { ${text('title')} ${extra} } })
`,
    ...(added
      ? {
          'components/content-types/fresh.type.ts': `import { pageType, textstring } ${from}
export const fresh = pageType({ name: 'Fresh', allowAtRoot: true, properties: { ${text('title')} } })
`,
          'components/content-types/fresh.tsx': VIEW,
        }
      : {}),
  }
}

/** A site's folder with these files and no others of its types. */
function put(root: string, version: string, has: Has) {
  for (const dir of ['css', 'scripts', 'media']) mkdirSync(join(root, dir), { recursive: true })
  if (has === 'first')
    rmSync(join(root, 'components', 'content-types', 'fresh.type.ts'), { force: true })
  writeFiles(root, files(version, has))
}

const foldersOf = (root: string) => ({
  siteDir: root,
  schemaDir: join(root, 'schema'),
  componentsDir: join(root, 'components'),
  mediaDir: join(root, 'media'),
})

/** A site that began at 1.0.0 and is live at 1.2.0, with everything 1.2.0 added filled in. */
async function site() {
  const root = temp('earlier-version')
  put(root, '1.0.0', 'first')
  const h = await signedInServer({
    config: {
      ...foldersOf(root),
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
    } as never,
  })
  open.push(h)
  const db = h.server.db
  let started = 0
  /** The site's files at a version, and a server started on them. */
  const start = async (version?: string, has: Has = 'added', at = root) => {
    if (version) put(at, version, has)
    started += 1
    return secondServer(h.server, { ...foldersOf(at), nodeId: `server-${started}` })
  }
  const types = new ContentTypeRepository(db)
  const typeKey = async (kind: ContentKind, alias: string) =>
    (
      await new ContentTypeRepository(db, {
        kind: kind === 'media' ? 'media' : 'document',
      }).byAlias(alias)
    )?.key as string
  const make = (
    server: ServerHandle,
    kind: ContentKind,
    alias: string,
    name: string,
    values: Record<string, unknown>,
  ) =>
    asMainWriter({ goesAhead: true, silent: true, since: new Date() }, async () => {
      const type = await typeKey(kind, alias)
      const repo = new DocumentRepository(db, { kind, nodeState: server.schema.nodeState })
      const { key } = await repo.create({
        key: crypto.randomUUID(),
        contentTypeKey: type,
        componentKey: kind === 'document' ? typeTemplateKey(type) : null,
        parentKey: null,
        values: Object.entries(values).map(([field, value]) => ({
          alias: field,
          culture: null,
          segment: null,
          value,
        })),
        variants: [{ culture: null, segment: null, name }],
      })
      if (kind !== 'media') await repo.publish(key, null)
    })

  const up = await start('1.2.0')
  const quote = await typeKey('element', 'quote')
  const contentKey = crypto.randomUUID()
  await make(up, 'document', 'plain', 'Start', {
    title: 'title',
    extra: 'extra',
    later: 'later',
    list: {
      layout: { 'Umbraco.BlockList': [{ contentKey }] },
      contentData: [
        {
          key: contentKey,
          contentTypeKey: quote,
          values: [{ alias: 'extra', culture: null, segment: null, value: 'block' }],
        },
      ],
      settingsData: [],
      expose: [{ contentKey, culture: null, segment: null }],
    },
  })
  await make(up, 'document', 'fresh', 'Fresh', { title: 'fresh' })
  await make(up, 'element', 'quote', 'Shared', { title: 'shared', extra: 'shared extra' })
  await make(up, 'media', 'photo', 'Photo', { title: 'photo', extra: 'photo extra' })
  up.cache.invalidate()

  /** A package of this site at a version, with what 1.2.0 added or without. */
  const packaged = async (version: string, has: Has) => {
    const at = temp('package')
    put(at, version, has)
    const bundle = join(temp('file'), 'site.tgz')
    await exportSite(db, { ...up.config, ...foldersOf(at) }, { out: bundle })
    return bundle
  }
  const replace = async (bundle: string) => {
    const done = await contentImport(up.config, {
      bundle,
      replace: 'replace',
      replaceFiles: true,
      resolveAll: 'take-bundle',
      publish: true,
      backupTaken: true,
    } as never)
    expect([done.problems, done.check.outstanding, done.publishFailures]).toEqual([[], [], []])
    await up.poll()
    return done.runId as string
  }
  /** Leaves the types as 0.117.1 did: what 1.2.0 brought still waits for it. */
  const asBefore = async () => {
    const first = await db.q
      .selectFrom('schema_state')
      .select('id')
      .where('version', '=', '1.2.0')
      .orderBy('id')
      .executeTakeFirstOrThrow()
    const added = await db.q
      .selectFrom('property_type')
      .select('id')
      .where('alias', 'in', ['extra', 'later'])
      .execute()
    await db.q
      .updateTable('property_type')
      .set({ since_state_id: first.id })
      .where(
        'id',
        'in',
        added.map(({ id }) => id),
      )
      .execute()
    await db.q
      .updateTable('content_type')
      .set({ since_state_id: first.id })
      .where('alias', '=', 'fresh')
      .execute()
  }
  return { root, h, db, up, types, start, make, packaged, replace, asBefore }
}

type Site = Awaited<ReturnType<typeof site>>

const states = (...versions: string[]) =>
  versions.map((said, n): SchemaStateRow => {
    const [version = '', status = 'current'] = said.split(' ')
    return { id: n + 1, version, revision: '0', hash: null, status: status as 'current' }
  })

test.each([
  ['a site that only goes up', ['1.0.0', '1.2.0'], []],
  ['taken back', ['1.0.0', '1.2.0', '1.0.0'], [2]],
  ['taken back, then up again below it', ['1.0.0', '1.2.0', '1.0.0', '1.1.0'], [2]],
  ['taken back, then past it', ['1.0.0', '1.2.0', '1.0.0', '1.3.0'], []],
  ['the same version again', ['1.2.0', '1.2.0'], []],
  ['a release prepared and not made yet', ['1.0.0', '2.0.0 prepared', '1.0.1'], []],
] as const)('which states a site has gone back from: %s', (_, versions, ids) => {
  const all = states(...versions)
  expect(overtakenBy(all.at(-1) as SchemaStateRow, all).map(({ id }) => id)).toEqual([...ids])
})

/** What a server draws and offers of the site, and what its back office calls the fields. */
async function seen(s: Site, server: ServerHandle) {
  const { nodeState } = server.schema
  const page = async (path: string) => {
    const answer = await server.fetch(new Request(ORIGIN + path))
    const html = (await answer.text()).replaceAll('<!-- -->', '')
    return `${answer.status} ${/<main>(.*)<\/main>/.exec(html)?.[1]}`
  }
  const values = (rows: ReadonlyArray<object>) =>
    rows.flatMap((row) => [...JSON.stringify(row).matchAll(/"value":"([^"]*)"/g)].map((m) => m[1]))
  const of = (kind: ContentKind) => new DocumentRepository(s.db, { kind, nodeState })
  const { items } = await new ContentTypeRepository(s.db, { nodeState }).allowedAtRoot(0, 50)
  const client = await signIn(server, ADMIN)
  const plain = (await s.types.byAlias('plain'))?.key
  const type = await client.json<{ properties: Array<{ name: string }> }>(
    `${V1}/document-type/${plain}`,
  )
  return {
    start: await page('/'),
    fresh: await page('/fresh'),
    library: values(await of('element').loadPublished()),
    media: values(await of('media').loadDrafts()),
    offered: items.map(({ alias }) => alias).toSorted(),
    waiting: type.properties.flatMap(({ name }) => (name.includes('goes live') ? [name] : [])),
  }
}

const ALL = {
  start: '200 title|extra|later||block',
  fresh: '200 fresh||||',
  library: ['shared', 'shared extra'],
  media: ['photo', 'photo extra'],
  offered: ['fresh', 'plain'],
  waiting: [] as string[],
}
/** `later` is held back by its own file until 1.1.0. */
const AT_FIRST = {
  ...ALL,
  start: '200 title|extra|||block',
  waiting: ['later (goes live in 1.1.0)'],
}

describe(`a site taken to an earlier version (story 1261, ${dialectUnderTest})`, () => {
  test('draws and offers what it keeps, before it is started again and after', async () => {
    const s = await site()
    expect(await seen(s, s.up)).toEqual(ALL)
    await s.replace(await s.packaged('1.0.0', 'added'))
    expect((await currentSchemaState(s.db)).version).toBe('1.0.0')
    expect(await seen(s, s.up)).toEqual(ALL)
    const after = await s.start('1.0.0')
    expect(await seen(s, after)).toEqual(AT_FIRST)
    // Asked for again, as it is of any live page.
    await expect(
      s.make(after, 'document', 'plain', 'Without', { title: 'no extra' }),
    ).rejects.toThrow()
  })

  test('twice running, and with a release between, it draws everything still', async () => {
    const s = await site()
    await s.replace(await s.packaged('1.1.5', 'added'))
    expect(await seen(s, await s.start())).toEqual(ALL)
    await s.replace(await s.packaged('1.1.2', 'added'))
    expect(await seen(s, await s.start())).toEqual(ALL)
    // A release raises it, below the highest it has been at, and a third replace lowers it.
    const raised = await s.start('1.1.8', 'newer')
    await s.make(raised, 'document', 'plain', 'Newer', { extra: 'x', newer: 'filled in' })
    await s.replace(await s.packaged('1.1.1', 'newer'))
    const last = await s.start()
    expect(await seen(s, last)).toEqual(ALL)
    const drawn = await last.fetch(new Request(`${ORIGIN}/newer`))
    expect(await drawn.text()).toContain('filled in')
  })

  test('draws what it lost and is given back at a version below the old one', async () => {
    const s = await site()
    await s.replace(await s.packaged('1.0.0', 'first'))
    expect(await seen(s, await s.start('1.1.0'))).toEqual(ALL)
  })

  test('draws what the undo of an import took, given back below the import’s version', async () => {
    const s = await site()
    const run = await s.replace(await s.packaged('1.3.0', 'newer'))
    const undone = await revertRun(s.db, run, { nodeId: 'test' })
    await revertSections(s.db, s.up.config, run, undone.runId as string)
    expect((await currentSchemaState(s.db)).version).toBe('1.2.0')
    expect(await seen(s, await s.start())).toEqual(ALL)
    const back = await s.start('1.2.1', 'newer')
    await s.make(back, 'document', 'plain', 'Newer', { extra: 'x', newer: 'newer' })
    back.cache.invalidate()
    expect((await seen(s, back)).waiting).toEqual([])
    const drawn = await back.fetch(new Request(`${ORIGIN}/newer`))
    expect(await drawn.text()).toContain('newer')
  })

  test('is put right at its next start where an earlier release left it so', async () => {
    const s = await site()
    await s.replace(await s.packaged('1.0.0', 'added'))
    await s.asBefore()
    const states = await s.db.q.selectFrom('schema_state').selectAll().execute()
    // Two at once.
    put(s.root, '1.0.0', 'added')
    const [one, other] = await Promise.all([s.start(), s.start()])
    expect(await seen(s, one)).toEqual(AT_FIRST)
    expect(await seen(s, other)).toEqual(AT_FIRST)
    expect(await s.db.q.selectFrom('schema_state').selectAll().execute()).toEqual(states)
    const left = await checkSchemaDirectory(s.db, one.config, { nodeId: 'test', revision: '0' })
    expect([left.sync.action, left.outstanding]).toEqual(['skipped-same', []])
  })

  for (const first of ['the older', 'the newer'] as const)
    test(`leaves a newer release’s fields waiting on the older server, ${first} started first`, async () => {
      const s = await site()
      await s.replace(await s.packaged('1.0.0', 'added'))
      const next = temp('next-release')
      put(next, '1.3.0', 'newer')
      put(s.root, '1.0.0', 'added')
      let older = first === 'the older' ? await s.start() : undefined
      const newer = await s.start(undefined, 'newer', next)
      older ??= await s.start()
      await s.make(newer, 'document', 'plain', 'Newer', { extra: 'x', newer: 'filled in' })
      // What each has to draw: a process draws with the templates of the server started last.
      const newerHas = async (server: ServerHandle, changed = false) => {
        if (changed) server.cache.invalidate()
        const [view] = [...(await server.cache.fresh()).views.values()]
        const page = [...(view?.byKey.values() ?? [])].find(({ name }) => name === 'Newer')
        return page?.properties.map(({ alias, value }) => `${alias} ${value}`).toSorted()
      }
      const markers = () =>
        s.db.q.selectFrom('property_type').select(['id', 'since_state_id']).orderBy('id').execute()
      const before = await markers()
      const HAS = [['extra x', 'newer filled in'], ['extra x']]
      expect([await newerHas(newer, true), await newerHas(older, true)]).toEqual(HAS)
      expect((await seen(s, older)).waiting).toEqual([
        'later (goes live in 1.1.0)',
        'newer (goes live in 1.3.0)',
      ])
      // Each started again changes nothing.
      const again = [await s.start(undefined, 'newer', next), await s.start()] as const
      expect(await markers()).toEqual(before)
      expect([await newerHas(again[0]), await newerHas(again[1])]).toEqual(HAS)
    })

  test('leaves what `upgrade check --fix` made early waiting for its release', async () => {
    const s = await site()
    await s.replace(await s.packaged('1.0.0', 'added'))
    const next = temp('next-release')
    put(next, '1.3.0', 'newer')
    const node = { nodeId: 'test', revision: '0' }
    const early = await syncSchemaDirectory(s.db, { ...s.up.config, ...foldersOf(next) }, node, {
      status: 'prepared',
    })
    expect(early.action).toBe('applied')
    await s.asBefore()
    const after = await s.start('1.0.0')
    expect((await seen(s, after)).waiting).toEqual([
      'later (goes live in 1.1.0)',
      'newer (goes live in 1.3.0)',
    ])
  })
})
