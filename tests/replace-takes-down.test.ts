/**
 * Story 836: a replace takes down what its file has unpublished: a page, a Library item or one
 * language of either, with the times set to publish them, named first and put back by a revert.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport, siteReplaceCheck } from '@crombolo/cli'
import { typeTemplateKey } from '@crombolo/core'
import {
  asMainWriter,
  type ContentKind,
  ContentTypeRepository,
  DocumentRepository,
  NodeRepository,
} from '@crombolo/data'
import { type CromboloConfig, exportSite, extractTarball } from '@crombolo/server'
import { type ContentSet, importBundle, loadBundle, revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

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

const temp = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const frFR = language({ iso: 'fr-FR', name: 'French' })
`,
  'components/content-types/plain.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const plain = pageType({
  name: 'Plain',
  allowAtRoot: true,
  get allowChildren() {
    return [plain]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/plain.tsx': 'export default () => <main>A plain page</main>\n',
  'components/content-types/localised.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
  'components/content-types/localised.tsx': 'export default () => <main />\n',
  'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/banner.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const banner = blockType({
  name: 'Banner',
  allowInLibrary: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
}

/** One site, whose own earlier file it is replaced with: what crosses between two is the file alone. */
async function site(config: Partial<CromboloConfig> = {}) {
  const root = temp('takes-down')
  for (const dir of ['css', 'scripts', 'media']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      deliveryApi: { enabled: true },
      ...config,
    } as Partial<CromboloConfig>,
  })
  open.push(h)
  const db = h.server.db
  const types = new ContentTypeRepository(db)
  const nodes = new NodeRepository(db)
  const repo = (kind: ContentKind) =>
    new DocumentRepository(db, { kind, nodeState: h.server.schema.nodeState })
  const writing = <T>(work: () => Promise<T>) =>
    asMainWriter({ goesAhead: true, silent: true, since: new Date() }, work)
  const kindOf = (type: string): ContentKind =>
    type === 'quote' || type === 'banner' ? 'element' : 'document'
  const made = new Map<string, ContentKind>()
  const of = (key: string) => repo(made.get(key) as ContentKind)

  const make = (type: string, name: string, parentKey: string | null = null) =>
    writing(async () => {
      const cultures = type === 'localised' || type === 'banner' ? ['en-US', 'fr-FR'] : [null]
      const kind = kindOf(type)
      const typeKey = (await types.byAlias(type))?.key as string
      const { key } = await repo(kind).create({
        key: crypto.randomUUID(),
        contentTypeKey: typeKey,
        componentKey: kind === 'document' ? typeTemplateKey(typeKey) : null,
        parentKey,
        values: cultures.map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value: `${name} ${culture ?? ''}`.trim(),
        })),
        variants: cultures.map((culture) => ({
          culture,
          segment: null,
          name: culture ? `${name} ${culture}` : name,
        })),
      })
      made.set(key, kind)
      await repo(kind).publish(key, null)
      return key
    })
  const live = async (key: string) =>
    ((await of(key).eventMarkers(key))?.served ?? []).flatMap((s) =>
      s.eventId === null ? [] : [s.culture ?? 'whole'],
    )
  const down = (key: string, cultures: string[] | null = null) =>
    writing(() => of(key).unpublish(key, cultures))
  const up = (key: string, cultures: string[] | null = null) =>
    writing(() => of(key).publish(key, cultures, { beneathUnpublished: true }))
  const at = (key: string, publish: Date | null, unpublish: Date | null, culture?: string) =>
    writing(() =>
      of(key).setSchedule(key, [
        { culture: culture ?? null, publishTime: publish, unpublishTime: unpublish },
      ]),
    )
  const times = (key: string) => of(key).scheduleEntries(key)
  const file = async (options: { drafts?: boolean } = {}) => {
    const out = join(temp('file'), 'site.tgz')
    await exportSite(db, h.server.config, { out, ...options })
    return out
  }
  const check = async (bundle: string) =>
    (await siteReplaceCheck(h.server.config, { bundle, replace: 'replace' })).summary
  const replace = async (bundle: string, mode: 'replace' | 'replace-all' = 'replace') => {
    const result = await contentImport(h.server.config, {
      bundle,
      replace: mode,
      backupTaken: true,
    })
    expect(result.problems).toEqual([])
    expect(result.check.outstanding).toEqual([])
    expect(result.publishFailures).toEqual([])
    await h.server.poll()
    return result.runId as string
  }
  const revert = async (run: string) => {
    const result = await revertRun(db, run, { nodeId: 'test' })
    expect(result.runId).toBeDefined()
    await h.server.poll()
    return result.runId as string
  }
  const status = async (path: string) => (await h.server.fetch(new Request(ORIGIN + path))).status
  const text = async (path: string) => (await h.server.fetch(new Request(ORIGIN + path))).text()
  return {
    h,
    db,
    nodes,
    make,
    live,
    down,
    up,
    at,
    times,
    file,
    check,
    replace,
    revert,
    status,
    text,
  }
}

const HOUR = 60 * 60 * 1000
const later = (hours: number) => new Date(Math.ceil(Date.now() / HOUR) * HOUR + hours * HOUR)

describe(`a replace takes down what its file has unpublished (story 836, ${dialectUnderTest})`, () => {
  /** The file's content as the import reads it. */
  const read = async (bundle: string): Promise<ContentSet> => {
    const dir = temp('unpacked')
    await extractTarball(bundle, dir)
    return loadBundle(dir).set as ContentSet
  }

  for (const mode of ['replace', 'replace-all'] as const)
    test(`--${mode}: a page, one language of a page, and the same in the Library`, async () => {
      const s = await site()
      const [news, kept] = [await s.make('plain', 'News'), await s.make('plain', 'Kept')]
      const [home, other] = [await s.make('localised', 'Home'), await s.make('localised', 'Other')]
      const [quote, banner] = [await s.make('quote', 'Quote'), await s.make('banner', 'Banner')]
      await s.down(news)
      await s.down(home, ['fr-FR'])
      await s.down(quote)
      await s.down(banner, ['fr-FR'])
      const file = await s.file()
      for (const key of [news, home, quote, banner]) await s.up(key)

      await s.replace(file, mode)
      expect(await s.live(news)).toEqual([])
      expect(await s.live(home)).toEqual(['en-US'])
      expect(await s.live(quote)).toEqual([])
      expect(await s.live(banner)).toEqual(['en-US'])
      expect(await s.live(kept)).toEqual(['whole'])
      expect(await s.live(other)).toEqual(['en-US', 'fr-FR'])
    })

  test('what visitors get follows at once, the pages beneath it with it', async () => {
    const s = await site()
    await s.make('plain', 'Start')
    const section = await s.make('plain', 'Section')
    const child = await s.make('plain', 'Beneath', section)
    await s.down(section)
    const file = await s.file()
    await s.up(section)
    await s.h.server.poll()
    const found = async () => {
      await s.h.server.jobs.runSearchIndexing()
      const answer = await s.text('/umbraco/delivery/api/v2/search?term=Section')
      return (JSON.parse(answer) as { items: Array<{ id: string }> }).items.map((i) => i.id)
    }
    const item = `/umbraco/delivery/api/v2/content/item/${section}`
    const beneath = `/umbraco/delivery/api/v2/content/item/${child}`
    expect(await s.status('/section')).toBe(200)
    expect(await s.status('/beneath')).toBe(200)
    expect(await s.text('/sitemap.xml')).toContain('/beneath')
    expect([await s.status(item), await s.status(beneath)]).toEqual([200, 200])
    expect(await found()).toContain(section)

    const run = await s.replace(file)
    expect(await s.status('/section')).toBe(404)
    expect(await s.status('/beneath')).toBe(404)
    expect(await s.text('/sitemap.xml')).not.toMatch(/section|beneath/)
    expect([await s.status(item), await s.status(beneath)]).toEqual([404, 404])
    expect(await found()).not.toContain(section)
    // The page beneath it is as the file has it: published, and reached once its parent is.
    expect(await s.live(child)).toEqual(['whole'])

    await s.revert(run)
    expect(await s.status('/section')).toBe(200)
    expect(await s.status('/beneath')).toBe(200)
    expect(await s.text('/sitemap.xml')).toContain('/beneath')
  })

  test('the check counts and names them first, and changes nothing', async () => {
    const s = await site()
    const [news, home, quote] = [
      await s.make('plain', 'News'),
      await s.make('localised', 'Home'),
      await s.make('quote', 'Quote'),
    ]
    await s.down(news)
    await s.down(home, ['fr-FR'])
    await s.down(quote)
    const file = await s.file()
    for (const key of [news, home, quote]) await s.up(key)
    const { takesDown } = await s.check(file)
    expect(takesDown.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([
      { key: home, kind: 'document', name: 'Home en-US', cultures: ['fr-FR'] },
      { key: news, kind: 'document', name: 'News', cultures: null },
      { key: quote, kind: 'element', name: 'Quote', cultures: null },
    ])
    expect(await s.live(news)).toEqual(['whole'])
    await s.replace(file)
    expect((await s.check(file)).takesDown).toEqual([])
  })

  test('a revert puts each live again as it was, by language, and can itself be reverted', async () => {
    const s = await site()
    const [news, home, quote] = [
      await s.make('plain', 'News'),
      await s.make('localised', 'Home'),
      await s.make('quote', 'Quote'),
    ]
    await s.down(news)
    await s.down(home, ['fr-FR'])
    await s.down(quote)
    const file = await s.file()
    for (const key of [news, home, quote]) await s.up(key)
    const run = await s.replace(file)
    const undone = await s.revert(run)
    expect(await s.live(news)).toEqual(['whole'])
    expect(await s.live(home)).toEqual(['en-US', 'fr-FR'])
    expect(await s.live(quote)).toEqual(['whole'])
    await s.revert(undone)
    expect(await s.live(news)).toEqual([])
    expect(await s.live(home)).toEqual(['en-US'])
    expect(await s.live(quote)).toEqual([])
  })

  test('the times to publish and unpublish become the file’s, and a revert puts back these', async () => {
    const s = await site()
    const [news, kept, home, quote] = [
      await s.make('plain', 'News'),
      await s.make('plain', 'Kept'),
      await s.make('localised', 'Home'),
      await s.make('quote', 'Quote'),
    ]
    const [one, two, three] = [later(24), later(48), later(72)]
    await s.down(news)
    await s.down(quote)
    await s.at(kept, null, two)
    const file = await s.file()
    await s.at(news, one, null)
    await s.at(quote, one, two)
    await s.at(kept, null, three)
    await s.at(home, null, three, 'fr-FR')
    const run = await s.replace(file)
    expect(await s.times(news)).toEqual([])
    expect(await s.times(quote)).toEqual([])
    expect(await s.times(home)).toEqual([])
    expect(await s.times(kept)).toEqual([
      { culture: null, publishTime: null, unpublishTime: two.toISOString() },
    ])

    const undone = await s.revert(run)
    expect(await s.times(news)).toEqual([
      { culture: null, publishTime: one.toISOString(), unpublishTime: null },
    ])
    expect(await s.times(quote)).toEqual([
      { culture: null, publishTime: one.toISOString(), unpublishTime: two.toISOString() },
    ])
    expect(await s.times(home)).toEqual([
      { culture: 'fr-FR', publishTime: null, unpublishTime: three.toISOString() },
    ])
    expect(await s.times(kept)).toEqual([
      { culture: null, publishTime: null, unpublishTime: three.toISOString() },
    ])
    await s.revert(undone)
    expect(await s.times(news)).toEqual([])
    expect(await s.times(kept)).toEqual([
      { culture: null, publishTime: null, unpublishTime: two.toISOString() },
    ])
  })

  test('a file that does not say when its Library items go live or down leaves their times', async () => {
    const s = await site()
    const quote = await s.make('quote', 'Quote')
    const set = await read(await s.file())
    await s.at(quote, null, later(24))
    const { saysLibraryTimes, ...unsaid } = set.manifest
    expect(saysLibraryTimes).toBe(true)
    const older = { ...set, manifest: unsaid }
    const options = { replace: true, takeDown: true, publish: true, resolveAll: 'take-bundle' }
    expect((await importBundle(s.db, older, options as never)).runId).toBeDefined()
    expect(await s.times(quote)).toHaveLength(1)
  })

  test('times changed since the replace are left by its revert', async () => {
    const s = await site()
    const kept = await s.make('plain', 'Kept')
    const file = await s.file()
    await s.at(kept, null, later(24))
    const run = await s.replace(file)
    const since = later(48)
    await s.at(kept, null, since)
    await s.revert(run)
    expect(await s.times(kept)).toEqual([
      { culture: null, publishTime: null, unpublishTime: since.toISOString() },
    ])
  })

  test('a Library item’s times travel in the file', async () => {
    const s = await site()
    const quote = await s.make('quote', 'Quote')
    const [one, two] = [later(24), later(48)]
    await s.at(quote, null, one)
    const file = await s.file()
    await s.at(quote, null, two)
    await s.replace(file)
    expect(await s.times(quote)).toEqual([
      { culture: null, publishTime: null, unpublishTime: one.toISOString() },
    ])
  })

  test('the same where content is locked', async () => {
    const s = await site({ contentEditing: 'locked' })
    const news = await s.make('plain', 'News')
    await s.down(news)
    const file = await s.file()
    await s.up(news)
    const run = await s.replace(file)
    expect(await s.live(news)).toEqual([])
    await s.revert(run)
    expect(await s.live(news)).toEqual(['whole'])
  })

  test('a failure after it leaves the page live, and its times', async () => {
    const s = await site()
    const news = await s.make('plain', 'News')
    await s.down(news)
    const set = await read(await s.file())
    await s.up(news)
    await s.at(news, null, later(24))
    const failed = s.db.transaction(async (tx) => {
      const { runId } = await importBundle(tx, set, {
        replace: true,
        takeDown: true,
        publish: true,
        resolveAll: 'take-bundle',
      })
      expect(runId).toBeDefined()
      throw new Error('stopped')
    })
    expect(failed).rejects.toThrow('stopped')
    await failed.catch(() => {})
    expect(await s.live(news)).toEqual(['whole'])
    expect(await s.times(news)).toHaveLength(1)
  })

  test('a file of drafts takes down what it says was not live, and one that cannot say takes down nothing', async () => {
    const s = await site()
    const news = await s.make('plain', 'News')
    await s.down(news)
    const set = await read(await s.file({ drafts: true }))
    await s.up(news)
    const options = {
      replace: true,
      takeDown: true,
      publish: true,
      resolveAll: 'take-bundle',
    } as const
    const { saysLive: _, ...unsaid } = set.manifest
    const older = await importBundle(s.db, { ...set, manifest: unsaid }, options)
    expect(older.runId).toBeDefined()
    expect(older.check.findings.map((f) => f.code)).toContain('live-not-said')
    expect(await s.live(news)).toEqual(['whole'])
    const now = await importBundle(s.db, set, options)
    expect(now.check.findings.map((f) => f.code)).toContain('taken-down')
    expect(await s.live(news)).toEqual([])
  })

  test('an import that is no replace, and one that publishes nothing, take nothing down', async () => {
    const s = await site()
    const news = await s.make('plain', 'News')
    await s.down(news)
    const file = await s.file()
    await s.up(news)
    await s.at(news, null, later(24))
    const over = await contentImport(s.h.server.config, {
      bundle: file,
      publish: true,
      resolveAll: 'take-bundle',
      backupTaken: true,
    })
    expect(over.runId).toBeDefined()
    expect(await s.live(news)).toEqual(['whole'])
    expect(await s.times(news)).toHaveLength(1)
    const quiet = await contentImport(s.h.server.config, {
      bundle: file,
      replace: 'replace',
      publish: false,
      backupTaken: true,
    })
    expect(quiet.runId).toBeDefined()
    expect(await s.live(news)).toEqual(['whole'])
  })
})
