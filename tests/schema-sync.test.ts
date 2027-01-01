/**
 * Files → database: version gating, retirement and revival, key assignment,
 * deletion safety. docs/schema-as-code.md, "Synchronisation".
 */
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  ContentTypeRepository,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  LanguageRepository,
  seedContent,
  seedIdentity,
} from '@crombolo/data'
import {
  emptySyncReport,
  exportSchemaSet,
  generateTypes,
  hashSchemaSet,
  loadSchemaDirectory,
  propertyKeyFor,
  type SchemaContentType,
  type SchemaSet,
  type SyncOptions,
  type SyncReport,
  siteFiles,
  syncSchema,
  typeKeyFor,
  writeKeysBack,
} from '@crombolo/schema'
import { describeSync, notApplied } from '../packages/cli/src/support/describe.ts'
import { canConnect, dialectUnderTest, migratedDb } from './support/db.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const open: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function prepared(): Promise<Db> {
  const db = await migratedDb()
  open.push(db)
  await seedIdentity(db, {
    admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  await seedContent(db)
  return db
}

/** Writes a site, its settings at `version` and `files` by path from its root; gives its `schema/`. */
function schemaDir(version: string, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-sync-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': schemaTs(version), ...files })
  return join(root, 'schema')
}

const ARTICLE_FILE = 'components/content-types/article.type.ts'
const BIG_TEXT_FILE = 'components/data-types/bigText.type.ts'

/** The keys a deploy to production carries, where the files have them. */
const KEYS = {
  type: '0b1c8e3a-1111-4a5b-9c1d-000000000001',
  title: '0b1c8e3a-1111-4a5b-9c1d-000000000002',
  summary: '0b1c8e3a-1111-4a5b-9c1d-000000000003',
}

interface ArticleOptions {
  alias?: string
  /** Its summary property, and the data type it is. */
  summary?: 'textarea' | 'bigText'
  /** Keys on the type and its title, as `KEYS` has them. */
  keyed?: boolean
  summaryKeyed?: boolean
  key?: string
  titleType?: string
  builtIns?: string[]
  imports?: string[]
  more?: string[]
}

/** The article page type's file. */
function articleFile(o: ArticleOptions = {}): string {
  const alias = o.alias ?? 'article'
  const title = o.titleType ?? 'textstring'
  const builtIns = new Set(['pageType', title, ...(o.builtIns ?? [])])
  if (o.summary === 'textarea') builtIns.add('textarea')
  const key = o.key ?? (o.keyed ? KEYS.type : undefined)
  const keyOf = (k: string | undefined) => (k ? `key: '${k}', ` : '')
  return [
    `import { ${[...builtIns].sort().join(', ')} } from '@crombolo/crombolo/schema'`,
    ...(o.summary === 'bigText'
      ? ["import { bigText } from '../../components/data-types/bigText.type.ts'"]
      : []),
    ...(o.imports ?? []),
    '',
    `export const ${alias} = pageType({`,
    ...(key ? [`  key: '${key}',`] : []),
    "  name: 'Article',",
    "  icon: 'icon-article',",
    '  allowAtRoot: true,',
    ...(o.more ?? []),
    '  tabs: [',
    '    {',
    "      name: 'Content',",
    '      properties: {',
    `        title: { ${keyOf(o.keyed ? KEYS.title : undefined)}type: ${title}, name: 'Title', mandatory: true },`,
    ...(o.summary
      ? [
          `        summary: { ${keyOf(o.summaryKeyed ? KEYS.summary : undefined)}type: ${o.summary}, name: 'Summary' },`,
        ]
      : []),
    '      },',
    '    },',
    '  ],',
    '})',
    '',
  ].join('\n')
}

/** One file of the site `set` is written as. */
function fileText(set: SchemaSet, path: string): string | undefined {
  return siteFiles(set).find((f) => f.path === path)?.text
}

const BIG_TEXT = `import { dataType } from '@crombolo/crombolo/schema'

export const bigText = dataType({
  name: 'Big text',
  editor: 'Umbraco.TextArea',
  config: { maxChars: 500 },
})
`

const NODE = { nodeId: 'node-a', version: '1.0.0', revision: '1' }
const dev: SyncOptions = { mode: 'development' }
const prod: SyncOptions = { mode: 'production' }

function sync(db: Db, dir: string, node = NODE, options: SyncOptions = dev): Promise<SyncReport> {
  return syncSchema(db, loadSchemaDirectory(dir), node, options)
}

describe(`schema sync (${dialectUnderTest})`, () => {
  beforeAll(async () => {
    if (!(await canConnect())) throw new Error(`cannot connect to ${dialectUnderTest}`)
  })

  test('applies a fresh schema: types, properties, languages, and a new schema_state', async () => {
    const db = await prepared()
    const dir = schemaDir('1.0.0', {
      [ARTICLE_FILE]: articleFile({ summary: 'textarea' }),
      'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })
`,
    })
    const report = await sync(db, dir)
    expect(report.action).toBe('applied')
    expect(report.created).toEqual({ types: 1, properties: 2, dataTypes: 0, languages: 1 })
    expect(report.updated.languages).toBe(1)
    // Keys are derived, so none needs writing back into the file (story 161).
    expect(report.assignedKeys).toEqual([])

    const type = await new ContentTypeRepository(db).byAlias('article')
    expect(type?.key).toBe(typeKeyFor('document', 'article'))
    expect(type?.properties.map((p) => p.key)).toEqual([
      propertyKeyFor(type?.key as string, 'title'),
      propertyKeyFor(type?.key as string, 'summary'),
    ])
    expect(type?.properties.map((p) => p.alias)).toEqual(['title', 'summary'])
    expect(type?.containers.map((c) => [c.name, c.type])).toEqual([['Content', 'Tab']])
    const state = await currentSchemaState(db)
    expect(state).toMatchObject({ version: '1.0.0', revision: '1', status: 'current' })
    expect(state.id).toBe(report.state?.id as number)
    const languages = await new LanguageRepository(db).all()
    expect(languages.find((l) => l.isoCode === 'da-DK')?.fallbackIsoCode).toBe('en-US')
  })

  test('a key this site never had, for an alias it has, is the same type and keeps its key', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile() }))
    const before = await new ContentTypeRepository(db).byAlias('article')
    // The same type from a site that minted its own keys.
    const dir = schemaDir('1.0.1', {
      [ARTICLE_FILE]: articleFile({ keyed: true, summary: 'textarea' }),
    })
    const report = await sync(db, dir, { ...NODE, version: '1.0.1' })
    expect(report.action).toBe('applied')
    const after = await new ContentTypeRepository(db).byAlias('article')
    expect(after?.key).toBe(before?.key as string)
    expect(after?.properties.map((p) => p.alias)).toEqual(['title', 'summary'])
    expect(report.assignedKeys).toContainEqual(
      expect.objectContaining({ typeAlias: 'article', key: before?.key }),
    )
  })

  test('the same files a second time change nothing', async () => {
    const db = await prepared()
    const dir = schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile() })
    const first = await sync(db, dir)
    const second = await sync(db, dir)
    expect(second.action).toBe('skipped-same')
    expect((await currentSchemaState(db)).id).toBe(first.state?.id as number)
  })

  test('older files skip: the node runs in compatibility mode', async () => {
    const db = await prepared()
    await sync(db, schemaDir('2.0.0', { [ARTICLE_FILE]: articleFile() }), {
      ...NODE,
      version: '2.0.0',
    })
    const older = await sync(
      db,
      schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }),
    )
    expect(older.action).toBe('skipped-older')
    expect(older.reason).toContain('are older than the site')
    // Nothing from the older files landed
    const type = await new ContentTypeRepository(db).byAlias('article')
    expect(type?.properties.map((p) => p.alias)).toEqual(['title'])
  })

  test('a replace takes the files though they are older, or the same version with other definitions (story 424)', async () => {
    const db = await prepared()
    await sync(db, schemaDir('2.0.0', { [ARTICLE_FILE]: articleFile({ keyed: true }) }), {
      ...NODE,
      version: '2.0.0',
    })
    const taking: SyncOptions = { mode: 'production', takeFiles: true }
    const older = await sync(
      db,
      schemaDir('1.0.0', {
        [ARTICLE_FILE]: articleFile({ keyed: true, summary: 'textarea', summaryKeyed: true }),
      }),
      NODE,
      taking,
    )
    expect(older.action).toBe('applied')
    expect(older.created.properties).toBe(1)
    expect((await currentSchemaState(db)).version).toBe('1.0.0')

    const same = await sync(
      db,
      schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ keyed: true }) }),
      NODE,
      {
        ...taking,
        forceRetireTypes: true,
      },
    )
    expect(same.action).toBe('applied')
    const type = await new ContentTypeRepository(db).byAlias('article')
    expect(type?.properties.map((p) => p.alias)).toEqual(['title'])
  })

  test('a changed schema without a version bump applies in development and refuses in production', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ keyed: true }) }))
    const changed = schemaDir('1.0.0', {
      [ARTICLE_FILE]: articleFile({ keyed: true, summary: 'textarea', summaryKeyed: true }),
    })

    const refused = await sync(db, changed, NODE, prod)
    expect(refused.action).toBe('refused')
    expect(refused.reason).toContain('but their version is still')

    const applied = await sync(db, changed, NODE, dev)
    expect(applied.action).toBe('applied')
    expect(applied.created.properties).toBe(1)
  })

  test('a newer revision at the same version applies in production', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ keyed: true }) }), NODE, prod)
    const report = await sync(
      db,
      schemaDir('1.0.0', {
        [ARTICLE_FILE]: articleFile({ keyed: true, summary: 'textarea', summaryKeyed: true }),
      }),
      { ...NODE, revision: '2' },
      prod,
    )
    expect(report.action).toBe('applied')
    expect((await currentSchemaState(db)).revision).toBe('2')
  })

  test('schema problems refuse before touching the database', async () => {
    const db = await prepared()
    const before = await currentSchemaState(db)
    const report = await sync(
      db,
      schemaDir('1.0.0', {
        [ARTICLE_FILE]: articleFile({ titleType: 'nope' }),
      }),
    )
    expect(report.action).toBe('refused')
    expect(report.problems.length).toBeGreaterThan(0)
    expect((await currentSchemaState(db)).id).toBe(before.id)
  })

  test('removing a property retires it; values survive; adding it back revives the same key', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }))
    const types = new ContentTypeRepository(db)
    const typeKey = (await types.byAlias('article'))?.key as string
    const summaryKey = (await types.byAlias('article'))?.properties.find(
      (p) => p.alias === 'summary',
    )?.key as string

    const docs = new DocumentRepository(db, { nodeState: { version: '1.0.0', revision: '1' } })
    const doc = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: typeKey,
      parentKey: null,
      componentKey: null,
      variants: [{ culture: null, segment: null, name: 'One' }],
      values: [
        { alias: 'title', culture: null, segment: null, value: 'T' },
        { alias: 'summary', culture: null, segment: null, value: 'kept' },
      ],
      userId: 1,
    })

    const removed = await sync(db, schemaDir('1.0.1', { [ARTICLE_FILE]: articleFile() }), {
      ...NODE,
      version: '1.0.1',
    })
    expect(removed.action).toBe('applied')
    expect(removed.retired).toEqual(['article.summary'])
    expect((await types.byAlias('article'))?.properties.map((p) => p.alias)).toEqual(['title'])
    expect((await types.retiredProperties(typeKey)).map((p) => p.alias)).toEqual(['summary'])
    // The value rows are untouched
    const rows = await db.query<{ n: number }>(
      'SELECT COUNT(*) AS n FROM property_value WHERE property_type_id = (SELECT id FROM property_type WHERE unique_id = ?)',
      [summaryKey],
    )
    expect(Number(rows[0]?.n)).toBe(1)

    const revived = await sync(
      db,
      schemaDir('1.0.2', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }),
      { ...NODE, version: '1.0.2' },
    )
    expect(revived.action).toBe('applied')
    expect(revived.revived).toEqual(['article.summary'])
    const back = (await types.byAlias('article'))?.properties.find((p) => p.alias === 'summary')
    expect(back?.key).toBe(summaryKey)
    // Derived both times, so there is nothing to write back.
    expect(revived.assignedKeys).toEqual([])
    const loaded = await docs.byKey(doc.key)
    expect(loaded?.values.find((v) => v.alias === 'summary')?.value).toBe('kept')
  })

  test('deleting a type file refuses while documents of it exist, and retires it when forced', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile() }))
    const typeKey = (await new ContentTypeRepository(db).byAlias('article'))?.key as string
    await new DocumentRepository(db, { nodeState: NODE }).create({
      key: crypto.randomUUID(),
      contentTypeKey: typeKey,
      parentKey: null,
      componentKey: null,
      variants: [{ culture: null, segment: null, name: 'One' }],
      values: [{ alias: 'title', culture: null, segment: null, value: 'T' }],
      userId: 1,
    })
    const empty = schemaDir('1.1.0', {})
    const refused = await sync(db, empty, { ...NODE, version: '1.1.0' })
    expect(refused.action).toBe('refused')
    expect(refused.reason).toContain('1 document(s)')
    // The transaction rolled back: no state advanced
    expect((await currentSchemaState(db)).version).toBe('1.0.0')

    const forced = await sync(
      db,
      empty,
      { ...NODE, version: '1.1.0' },
      { ...dev, forceRetireTypes: true },
    )
    expect(forced.action).toBe('applied')
    expect(forced.retiredTypes).toEqual(['article'])
    expect(await new ContentTypeRepository(db).byAlias('article')).toBeUndefined()
  })

  test('data types from files are created by alias and referenced by properties', async () => {
    const db = await prepared()
    const dir = schemaDir('1.0.0', {
      [BIG_TEXT_FILE]: BIG_TEXT,
      [ARTICLE_FILE]: articleFile({ summary: 'bigText' }),
    })
    const report = await sync(db, dir)
    expect(report.action).toBe('applied')
    expect(report.created.dataTypes).toBe(1)
    const dataType = await new DataTypeRepository(db).byAlias('bigText')
    expect(dataType?.values).toEqual([{ alias: 'maxChars', value: 500 }])
    const type = await new ContentTypeRepository(db).byAlias('article')
    expect(type?.properties.find((p) => p.alias === 'summary')?.dataTypeKey).toBe(dataType?.key)
  })

  test('two data types that take each other’s alias keep what each is', async () => {
    const db = await prepared()
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()]
    const file = (alias: string, key: string, maxChars: number, editor = 'Umbraco.TextArea') =>
      `import { dataType } from '@crombolo/crombolo/schema'

export const ${alias} = dataType({
  name: 'Text of ${maxChars}',
  key: '${key}',
  editor: '${editor}',
  config: { maxChars: ${maxChars} },
})
`
    const [big, small] = [BIG_TEXT_FILE, 'components/data-types/smallText.type.ts']
    await sync(
      db,
      schemaDir('1.0.0', {
        [big]: file('bigText', first, 500),
        [small]: file('smallText', second, 50, 'Umbraco.TextBox'),
      }),
    )
    const swapped = schemaDir('1.1.0', {
      [big]: file('bigText', second, 50, 'Umbraco.TextBox'),
      [small]: file('smallText', first, 500),
    })
    expect((await sync(db, swapped)).action).toBe('applied')
    const repo = new DataTypeRepository(db)
    const now = async (key: string) => {
      const type = await repo.byKey(key)
      return [type?.alias, type?.name, type?.editorAlias, type?.values]
    }
    const chars = (value: number) => [{ alias: 'maxChars', value }]
    expect(await now(first)).toEqual(['smallText', 'Text of 500', 'Umbraco.TextArea', chars(500)])
    expect(await now(second)).toEqual(['bigText', 'Text of 50', 'Umbraco.TextBox', chars(50)])
    expect(await repo.byAlias('bigText')).toMatchObject({ key: second })
  })

  test('an alias that changes only in case is the same type and data type, and keeps its storage', async () => {
    const db = await prepared()
    const big = (alias: string, editor: string) =>
      BIG_TEXT.replace('bigText', alias).replace('Umbraco.TextArea', editor)
    const lower = 'components/data-types/bigtext.type.ts'
    const at = (version: string, alias: string, file: string, editor: string, type: string) =>
      schemaDir(version, {
        [file]: big(alias, editor),
        [`components/content-types/${type}.type.ts`]: articleFile({
          alias: type,
          imports: [`import { ${alias} } from '../data-types/${alias}.type.ts'`],
          titleType: 'textstring',
          more: [`  // ${alias}`],
        }).replace(
          'mandatory: true },',
          `mandatory: true },\n        summary: { type: ${alias}, name: 'Summary' },`,
        ),
      })
    await sync(db, at('1.0.0', 'bigtext', lower, 'Umbraco.TextArea', 'newsitem'))
    // As a text box that was a text area is: still in the long column.
    await sync(db, at('1.1.0', 'bigtext', lower, 'Umbraco.TextBox', 'newsitem'))
    const [dataTypes, types] = [new DataTypeRepository(db), new ContentTypeRepository(db)]
    const was = [await dataTypes.byAlias('bigtext'), await types.byAlias('newsitem')]
    expect(was[0]).toMatchObject({ dbType: 'Ntext' })
    const report = await sync(
      db,
      at('1.2.0', 'bigText', BIG_TEXT_FILE, 'Umbraco.TextBox', 'newsItem'),
    )
    expect(report.action).toBe('applied')
    expect(report.created).toMatchObject({ types: 0, dataTypes: 0 })
    expect(report.updated).toMatchObject({ types: 1, dataTypes: 1 })
    expect((await dataTypes.all()).filter((d) => /^bigtext$/i.test(d.alias ?? ''))).toEqual([
      expect.objectContaining({ key: was[0]?.key, alias: 'bigText', dbType: 'Ntext' }),
    ])
    expect((await types.all()).filter((t) => /^newsitem$/i.test(t.alias))).toEqual([
      expect.objectContaining({ key: was[1]?.key, alias: 'newsItem' }),
    ])
  })

  test('a prepared release that changes only the case of an alias still defers what it changes', async () => {
    const db = await prepared()
    const own = crypto.randomUUID()
    const at = (version: string, alias: string, editor: string, key = '') =>
      schemaDir(version, {
        [`components/data-types/${alias}.type.ts`]: BIG_TEXT.replace('bigText', alias)
          .replace('Umbraco.TextArea', editor)
          .replace("  name: 'Big text',", `  name: 'Big text',${key && `\n  key: '${key}',`}`),
        [ARTICLE_FILE]: articleFile({
          imports: [`import { ${alias} } from '../data-types/${alias}.type.ts'`],
        }).replace(
          'mandatory: true },',
          `mandatory: true },\n        summary: { type: ${alias}, name: 'Summary' },`,
        ),
      })
    // A key that isn't the derived one, which the next file doesn't say.
    await sync(db, at('1.0.0', 'bigtext', 'Umbraco.TextArea', own))
    const report = await syncSchema(
      db,
      loadSchemaDirectory(at('1.1.0', 'bigText', 'Umbraco.Integer')),
      { ...NODE, version: '1.1.0' },
      { ...prod, status: 'prepared' },
    )
    expect(report.action, report.reason).toBe('applied')
    expect(report.deferred).toEqual(['bigText (editor)'])
    expect(await new DataTypeRepository(db).byAlias('bigtext')).toMatchObject({
      key: own,
      editorAlias: 'Umbraco.TextArea',
    })
    const article = await new ContentTypeRepository(db).byAlias('article')
    expect(article?.properties.find((p) => p.alias === 'summary')?.dataTypeKey).toBe(own)
  })

  test('an alias freed by a rename is that of the deleted data type that had it before', async () => {
    const db = await prepared()
    const [renamed, deleted] = [crypto.randomUUID(), crypto.randomUUID()]
    const file = (alias: string, key?: string) =>
      BIG_TEXT.replace('bigText', alias).replace(
        "  name: 'Big text',",
        `  name: 'Big text',${key ? `\n  key: '${key}',` : ''}`,
      )
    const at = (version: string, files: Record<string, string | undefined>) =>
      schemaDir(
        version,
        Object.fromEntries(
          Object.entries(files).map(([alias, key]) => [
            `components/data-types/${alias}.type.ts`,
            file(alias, key),
          ]),
        ),
      )
    await sync(db, at('1.0.0', { note: deleted, other: renamed }))
    await sync(db, at('1.1.0', { other: renamed }))
    const repo = new DataTypeRepository(db)
    expect(await repo.byKey(deleted)).toBeUndefined()
    await sync(db, at('1.2.0', { note: renamed }))
    expect(await repo.byAlias('note')).toMatchObject({ key: renamed })
    expect((await sync(db, at('1.3.0', { aside: renamed, note: undefined }))).action).toBe(
      'applied',
    )
    expect(await repo.byAlias('aside')).toMatchObject({ key: renamed })
    expect(await repo.byAlias('note')).toMatchObject({ key: deleted })
  })

  test('compositions and allowed children resolve across files in any order', async () => {
    const db = await prepared()
    const dir = schemaDir('1.0.0', {
      [ARTICLE_FILE]: articleFile({
        imports: ["import { seo } from './seo.type.ts'"],
        more: ['  compositions: [seo],', '  get allowChildren() {', '    return [article]', '  },'],
      }),
      'components/content-types/seo.type.ts': `import { composition, textstring } from '@crombolo/crombolo/schema'

export const seo = composition({
  name: 'SEO',
  icon: 'icon-search',
  properties: { metaTitle: { type: textstring, name: 'Meta title' } },
})
`,
    })
    const report = await sync(db, dir)
    expect(report.action).toBe('applied')
    const types = new ContentTypeRepository(db)
    const seo = await types.byAlias('seo')
    const article = await types.byAlias('article')
    expect(article?.compositions.map((c) => c.contentTypeKey)).toEqual([seo?.key as string])
    expect(article?.allowedContentTypes.map((c) => c.contentTypeKey)).toEqual([
      article?.key as string,
    ])
  })
})

describe(`schema sync extras (${dialectUnderTest})`, () => {
  test('a dry run reports what would happen and changes nothing', async () => {
    const db = await prepared()
    const before = await currentSchemaState(db)
    const report = await sync(
      db,
      schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }),
      NODE,
      {
        ...dev,
        dryRun: true,
      },
    )
    expect(report.action).toBe('would-apply')
    expect(report.created.types).toBe(1)
    expect((await currentSchemaState(db)).id).toBe(before.id)
    expect(await new ContentTypeRepository(db).byAlias('article')).toBeUndefined()
  })

  test('files without keys sync to the same keys in any database, production included', async () => {
    const dir = schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) })
    const db = await prepared()
    expect((await sync(db, dir, NODE, prod)).action).toBe('applied')
    const first = await new ContentTypeRepository(db).byAlias('article')
    // A second database, as another environment would be: the same keys.
    const db2 = await prepared()
    expect((await syncSchema(db2, loadSchemaDirectory(dir), NODE, prod)).action).toBe('applied')
    const second = await new ContentTypeRepository(db2).byAlias('article')
    expect(second?.key).toBe(first?.key as string)
    expect(second?.properties.map((p) => p.key)).toEqual(first?.properties.map((p) => p.key))
  })

  test('a key in a file wins, a legacy key found by alias is kept and written back', async () => {
    const db = await prepared()
    const legacy = '0b1d2c3e-4f50-4a61-8b72-9c83d4e5f601'
    const keyed = schemaDir('1.0.0', {
      [ARTICLE_FILE]: articleFile({ summary: 'textarea', key: legacy }),
    })
    await sync(db, keyed)
    expect((await new ContentTypeRepository(db).byAlias('article'))?.key).toBe(legacy)
    // The same type with its key line gone: the row is found by alias, and a
    // development sync writes its key back so other environments get it too.
    const keyless = schemaDir('1.0.1', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) })
    const loaded = loadSchemaDirectory(keyless)
    const applied = await syncSchema(db, loaded, { ...NODE, version: '1.0.1' }, dev)
    expect(applied.assignedKeys.map((k) => [k.typeAlias, k.propertyAlias, k.key])).toContainEqual([
      'article',
      undefined,
      legacy,
    ])
    writeKeysBack(loaded, applied.assignedKeys)
    expect(loadSchemaDirectory(keyless).set.contentTypes[0]?.key).toBe(legacy)
  })

  test('the writer leaves out a derived key and keeps any other', () => {
    const loaded = loadSchemaDirectory(
      schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }),
    ).set
    const base = loaded.contentTypes[0] as SchemaContentType
    const written = (type: SchemaContentType) =>
      fileText({ ...loaded, contentTypes: [type] }, ARTICLE_FILE)
    expect(written({ ...base, key: typeKeyFor('document', 'article') })).not.toContain('key:')
    expect(written({ ...base, key: '0b1d2c3e-4f50-4a61-8b72-9c83d4e5f601' })).toContain(
      "key: '0b1d2c3e-4f50-4a61-8b72-9c83d4e5f601'",
    )
  })

  test('renaming an alias by hand makes a new type, and the old one is retired', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }))
    const renamed = schemaDir('1.0.1', {
      'components/content-types/story.type.ts': articleFile({
        alias: 'story',
        summary: 'textarea',
      }),
    })
    const report = await sync(db, renamed, { ...NODE, version: '1.0.1' })
    expect(report.action).toBe('applied')
    expect((await new ContentTypeRepository(db).byAlias('story'))?.key).toBe(
      typeKeyFor('document', 'story'),
    )
    expect(await new ContentTypeRepository(db).byAlias('article')).toBeUndefined()
  })

  /** The article's summary under another alias, in a file that keeps its key. */
  const renamedSummary = (alias: string) =>
    articleFile({ summary: 'textarea', keyed: true, summaryKeyed: true }).replace(
      'summary: {',
      `${alias}: {`,
    )

  test('a renamed field is reported once, as renamed (story 977)', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: renamedSummary('summary') }))
    const renamed = schemaDir('1.0.1', { [ARTICLE_FILE]: renamedSummary('intro') })
    const report = await sync(db, renamed, { ...NODE, version: '1.0.1' })
    expect(report.action).toBe('applied')
    expect(report.retired).toEqual([])
    expect(report.created.properties).toBe(0)
    expect(report.renamed).toEqual(['article.summary to intro'])
    expect(describeSync(report)).toContain('; renamed article.summary to intro')
    const type = await new ContentTypeRepository(db).byAlias('article')
    expect(type?.properties.map((p) => [p.alias, p.key])).toEqual([
      ['title', KEYS.title],
      ['intro', KEYS.summary],
    ])
  })

  test('a refusal is said once, with one full stop (story 1097)', () => {
    const says = (reason: string) => notApplied(emptySyncReport('refused', { reason }))
    expect(says('the files were being changed')).toBe(
      "The schema wasn't applied: the files were being changed.",
    )
    expect(says('it isn’t in the files yet. Try again in a minute.')).toBe(
      "The schema wasn't applied: it isn’t in the files yet. Try again in a minute.",
    )
  })

  test('a renamed field and a new one with its old alias are one of each (story 977)', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: renamedSummary('summary') }))
    const both = renamedSummary('intro').replace(
      '        intro: {',
      "        summary: { type: textarea, name: 'Another' },\n        intro: {",
    )
    const report = await sync(db, schemaDir('1.0.1', { [ARTICLE_FILE]: both }), {
      ...NODE,
      version: '1.0.1',
    })
    expect(report.action).toBe('applied')
    expect([report.renamed, report.retired]).toEqual([['article.summary to intro'], []])
    expect(report.created.properties).toBe(1)
    const type = await new ContentTypeRepository(db).byAlias('article')
    const keys = new Map(type?.properties.map((p) => [p.alias, p.key]))
    expect([...keys.keys()]).toEqual(['title', 'summary', 'intro'])
    expect([keys.get('title'), keys.get('intro')]).toEqual([KEYS.title, KEYS.summary])
    expect(keys.get('summary')).not.toBe(KEYS.summary)
  })

  test('a prepared sync leaves a renamed field for the cut-over, named once (story 977)', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: renamedSummary('summary') }))
    const dir = schemaDir('1.0.1', { [ARTICLE_FILE]: renamedSummary('intro') })
    const at = { ...NODE, version: '1.0.1' }
    const report = await sync(db, dir, at, { ...prod, status: 'prepared' })
    expect(report.deferred).toEqual(['article.summary (rename to intro)'])
    expect(report.created.properties).toBe(0)
    const aliases = async () =>
      (await new ContentTypeRepository(db).byAlias('article'))?.properties.map((p) => p.alias)
    expect(await aliases()).toEqual(['title', 'summary'])
    const cutOver = await sync(db, dir, at, prod)
    expect([cutOver.renamed, cutOver.retired]).toEqual([['article.summary to intro'], []])
    expect(await aliases()).toEqual(['title', 'intro'])
  })

  test('export round-trips what sync applied, and generate names every property', async () => {
    const db = await prepared()
    const dir = schemaDir('1.0.0', {
      [BIG_TEXT_FILE]: BIG_TEXT,
      [ARTICLE_FILE]: articleFile({ summary: 'bigText' }),
      'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true, mandatory: true })
`,
    })
    const loaded = loadSchemaDirectory(dir)
    const applied = await syncSchema(db, loaded, NODE, dev)
    writeKeysBack(loaded, applied.assignedKeys)
    const fromFiles = loadSchemaDirectory(dir)

    const exported = await exportSchemaSet(db, '1.0.0')
    expect(hashSchemaSet(exported)).toBe(hashSchemaSet(fromFiles.set))

    // Export writes what the files say, canonically: the same text a
    // canonical writing of the files gives, keys left out as derived.
    for (const file of [ARTICLE_FILE, BIG_TEXT_FILE])
      expect(fileText(exported, file)).toBe(fileText(fromFiles.set, file))
    expect(fileText(exported, ARTICLE_FILE)).not.toContain('key:')

    const types = generateTypes(fromFiles.set)
    expect(types).toContain('export interface Article {')
    expect(types).toContain('"title": string')
    expect(types).toContain('"summary"?: string')
    expect(types).toContain('"article": Article')
    expect(types).toContain('export interface ContentTypeProperties {')
    expect(types).toContain('export type ContentTypeAlias = keyof ContentTypeProperties')
  })

  test('generate includes what a built-in composition adds, though it has no file', () => {
    const dir = schemaDir('1.0.0', {
      [ARTICLE_FILE]: articleFile({
        summary: 'textarea',
        builtIns: ['seoFields'],
        more: ['  compositions: [seoFields],'],
      }),
    })
    const types = generateTypes(loadSchemaDirectory(dir).set)
    const shape = types.slice(types.indexOf('export interface Article {'))
    expect(shape).toContain('"seoTitle"?: string')
    expect(shape).toContain('"seoNoindex"?: boolean')
    expect(shape).toContain('"summary"?: string')
  })
})

describe(`schema contract steps (${dialectUnderTest})`, () => {
  test('purge deletes properties retired long enough ago, with their values, and nothing else', async () => {
    const db = await prepared()
    await sync(db, schemaDir('1.0.0', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }))
    const types = new ContentTypeRepository(db)
    const typeKey = (await types.byAlias('article'))?.key as string
    const docs = new DocumentRepository(db, { nodeState: { version: '1.0.0', revision: '1' } })
    await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: typeKey,
      parentKey: null,
      componentKey: null,
      variants: [{ culture: null, segment: null, name: 'One' }],
      values: [
        { alias: 'title', culture: null, segment: null, value: 'T' },
        { alias: 'summary', culture: null, segment: null, value: 'gone soon' },
      ],
      userId: 1,
    })
    await sync(db, schemaDir('1.0.1', { [ARTICLE_FILE]: articleFile() }), {
      ...NODE,
      version: '1.0.1',
    })
    expect((await types.retiredProperties(typeKey)).map((p) => p.alias)).toEqual(['summary'])

    // Not old enough: nothing happens
    expect(await types.purgeRetired(new Date(Date.now() - 86_400_000))).toEqual([])
    expect((await types.retiredProperties(typeKey)).map((p) => p.alias)).toEqual(['summary'])
    // Old enough: the property and its values go; the title stays
    expect(await types.purgeRetired(new Date(Date.now() + 1000))).toEqual([
      { type: 'article', alias: 'summary' },
    ])
    expect(await types.retiredProperties(typeKey)).toEqual([])
    const values = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM property_value')
    expect(Number(values[0]?.n)).toBe(1)
    // Re-adding the alias now creates a fresh property: revival has nothing to revive
    const back = await sync(
      db,
      schemaDir('1.0.2', { [ARTICLE_FILE]: articleFile({ summary: 'textarea' }) }),
      {
        ...NODE,
        version: '1.0.2',
      },
    )
    expect(back.revived).toEqual([])
    expect(back.created.properties).toBe(1)
  })
})
