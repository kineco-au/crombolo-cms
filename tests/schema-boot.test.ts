/**
 * Schema-as-code end to end: boot syncs `schema/`, the backoffice writes files,
 * a removed type with content refuses to boot, and two nodes on one Postgres
 * database stay coherent. docs/schema-as-code.md; the 5b exit criteria in
 * docs/roadmap.md.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory, typeKeyFor } from '@crombolo/schema'
import { loadConfig, SchemaBootError } from '@crombolo/server'
import {
  createSchemaFileWriter,
  schemaFiles,
} from '../packages/server/src/adapters/schema-files.ts'
import { dialectUnderTest } from './support/db.ts'
import { createServer, type Harness, signedInServer, V1 } from './support/harness.ts'
import { inWorkspace } from './support/in-main.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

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

const VIEW = `export default function Article({ model }) {
  return <main><h1>{model.text('title')}</h1><p>{model.text('summary')}</p></main>
}
`

const ARTICLE = (
  version: string,
  withSummary: boolean,
) => `import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
${version ? `  since: '${version}',\n` : ''}  properties: {
    title: { type: textstring, name: 'Title' },
${withSummary ? "    summary: { type: textarea, name: 'Summary' },\n" : ''}  },
})
`

const ARTICLE_FILE = 'components/content-types/article.type.ts'
interface Site {
  root: string
  schemaDir: string
  componentsDir: string
  sqliteFile: string
}

function site(version: string, files: Record<string, string> = {}): Site {
  const root = mkdtempSync(join(process.cwd(), 'output', 'crombolo-site-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': schemaTs(version),
    'components/content-types/article.tsx': VIEW,
    ...files,
  })
  return {
    root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    sqliteFile: join(root, 'site.sqlite'),
  }
}

/** Boots a signed-in server on a site; `db` says which database it joins. */
async function boot(
  s: Site,
  options: {
    revision?: string
    nodeId?: string
    keepDatabase?: boolean
    development?: boolean
    sqliteFile?: string
  } = {},
): Promise<Harness> {
  const h = await signedInServer({
    eachPublished: true,
    keepDatabase: options.keepDatabase,
    config: {
      schemaDir: s.schemaDir,
      componentsDir: s.componentsDir,
      sqliteFile: options.sqliteFile ?? s.sqliteFile,
      schemaRevision: options.revision ?? '1',
      nodeId: options.nodeId ?? 'test-node',
      // Two nodes are two processes: neither clears the other's views when it starts.
      ...(options.nodeId
        ? {
            componentsCacheDir: join(
              '.crombolo',
              `views-${Bun.env.CROMBOLO_TEST_RUN ?? process.pid}-${options.nodeId}`,
            ),
          }
        : {}),
      development: options.development ?? true,
      schemaWritable: options.development ?? true,
    },
  })
  open.push(h)
  return h
}

async function createArticle(
  h: Harness,
  typeKey: string,
  name: string,
  values: Record<string, string>,
) {
  const response = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: Object.entries(values).map(([alias, value]) => ({
      alias,
      culture: null,
      segment: null,
      value,
    })),
    variants: [{ culture: null, segment: null, name }],
  })
  if (response.status !== 201)
    throw new Error(`create ${response.status}: ${await response.text()}`)
  return response.headers.get('umb-generated-resource') as string
}

describe(`schema at boot (${dialectUnderTest})`, () => {
  test('boot syncs the files: the type exists, and a page renders through its template', async () => {
    const s = site('1.0.0', { [ARTICLE_FILE]: ARTICLE('', true) })
    const h = await boot(s)
    expect(h.server.schema.report?.action).toBe('applied')
    expect(h.server.schema.nodeState).toEqual({ version: '1.0.0', revision: '1' })

    const type = await new ContentTypeRepository(h.server.db).byAlias('article')
    expect(type?.properties.map((p) => p.alias)).toEqual(['title', 'summary'])

    // The keys are derived, so the file is left without them (story 161).
    expect(readFileSync(join(s.root, ARTICLE_FILE), 'utf8')).not.toContain('key:')
    expect(type?.key).toBe(typeKeyFor('document', 'article'))

    const key = await createArticle(h, type?.key as string, 'Hello', {
      title: 'Hi',
      summary: 'there',
    })
    // No template is kept: the page answers with the one its type's file gives.
    expect((await h.json<{ template: { id: string } }>(`${V1}/document/${key}`)).template).toEqual({
      id: typeTemplateKey(type?.key as string),
    })
    expect(
      (await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }))
        .status,
    ).toBe(200)
    const page = await h.call('/')
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('<h1>Hi</h1>')
  })

  test('a content type created in the backoffice appears as a file, and is refused when read-only', async () => {
    const s = site('1.0.0', { [ARTICLE_FILE]: ARTICLE('', false) })
    const h = await boot(s)
    const textstring = '0cc0eba1-9960-42c9-bf9b-60e150b429ae'
    const body = {
      alias: 'landingPage',
      name: 'Landing Page',
      icon: 'icon-home',
      description: 'From the backoffice',
      allowedAsRoot: true,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      allowedInLibrary: false,
      collection: null,
      cleanup: {
        preventCleanup: false,
        keepAllVersionsNewerThanDays: null,
        keepLatestVersionPerDayForDays: null,
      },
      properties: [
        {
          id: crypto.randomUUID(),
          container: null,
          sortOrder: 0,
          alias: 'heading',
          name: 'Heading',
          description: null,
          dataType: { id: textstring },
          variesByCulture: false,
          variesBySegment: false,
          validation: { mandatory: true, mandatoryMessage: null, regEx: null, regExMessage: null },
          appearance: { labelOnTop: false },
        },
      ],
      containers: [],
      compositions: [],
      allowedDocumentTypes: [
        { documentType: { id: undefined as string | undefined }, sortOrder: 0 },
      ],
      allowedTemplates: [],
      defaultTemplate: null,
      parent: null,
    }
    const article = await new ContentTypeRepository(h.server.db).byAlias('article')
    body.allowedDocumentTypes[0] = { documentType: { id: article?.key }, sortOrder: 0 }
    const created = await h.post(`${V1}/document-type`, body)
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string

    const file = join(s.componentsDir, 'content-types', 'landingPage.type.ts')
    expect(existsSync(file)).toBe(true)
    const loaded = loadSchemaDirectory(s.schemaDir, { componentsDir: s.componentsDir })
    const parsed = {
      problems: loaded.problems,
      value: loaded.set.contentTypes.find((t) => t.alias === 'landingPage'),
    }
    expect(parsed.problems).toEqual([])
    expect(parsed.value).toMatchObject({
      key,
      alias: 'landingPage',
      description: 'From the backoffice',
      allowChildren: ['article'],
    })
    expect(parsed.value?.properties[0]).toMatchObject({
      alias: 'heading',
      type: 'textstring',
      mandatory: true,
    })

    // Deleting it removes the file
    expect((await h.del(`${V1}/document-type/${key}`)).status).toBe(200)
    expect(existsSync(file)).toBe(false)

    // A read-only environment refuses with 409 and points at the file
    const prod = await boot(s, { development: false, keepDatabase: true, nodeId: 'prod-node' })
    const refused = await prod.post(`${V1}/document-type`, body)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('kept with this site')
  })

  test('removing a type file while documents of it exist refuses to boot', async () => {
    const s = site('1.0.0', { [ARTICLE_FILE]: ARTICLE('', false) })
    const h = await boot(s)
    const type = await new ContentTypeRepository(h.server.db).byAlias('article')
    await createArticle(h, type?.key as string, 'Kept', { title: 'x' })
    await h.db.close()
    open.pop()

    rmSync(join(s.root, ARTICLE_FILE))
    writeFileSync(join(s.schemaDir, 'schema.ts'), schemaTs('1.1.0'))
    const config = loadConfig({
      schemaDir: s.schemaDir,
      componentsDir: s.componentsDir,
      sqliteFile: s.sqliteFile,
      nodeId: 'test-node',
    })
    let failure: unknown
    try {
      const server = await createServer(config)
      await server.close()
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(SchemaBootError)
    expect((failure as Error).message).toContain('1 document(s)')
  })

  test('a broken file refuses to boot with its location', async () => {
    const s = site('1.0.0', {
      [ARTICLE_FILE]: ARTICLE('', false).replace('type: textstring', 'type: textarea, nope: 1'),
    })
    let failure: unknown
    try {
      const server = await createServer(
        loadConfig({
          schemaDir: s.schemaDir,
          componentsDir: s.componentsDir,
          sqliteFile: s.sqliteFile,
        }),
      )
      await server.close()
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(SchemaBootError)
    expect((failure as Error).message).toContain('components/content-types/article.type.ts, line 7')
    expect((failure as Error).message).toContain('nope')
  })

  test('a site whose types are TypeScript boots, and its files are left as they were written (496)', async () => {
    const s = site('1.0.0')
    mkdirSync(join(s.componentsDir, 'content-types', 'news'), { recursive: true })
    const file = join(s.componentsDir, 'content-types', 'news', 'article.type.ts')
    const text = `// An article, read and never run.
import { pageType, textstring } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  get allowChildren() {
    return [article]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`
    writeFileSync(file, text)
    const h = await boot(s)
    expect(h.server.schema.report?.action).toBe('applied')
    const type = await new ContentTypeRepository(h.server.db).byAlias('article')
    expect(type?.properties.map((p) => p.alias)).toEqual(['title'])
    expect(type?.allowedAsRoot).toBe(true)
    // No key is written into it: the one it has is the one its alias gives (497).
    expect(readFileSync(file, 'utf8')).toBe(text)

    // A save from the back office changes the line that differs, and no other (497).
    const writer = createSchemaFileWriter(h.server.db, schemaFiles(h.server.config))
    expect(writer.refuse({ alias: 'article' })).toBeUndefined()
    await writer.rewriteAll()
    expect(readFileSync(file, 'utf8')).toBe(text)
    const types = new ContentTypeRepository(h.server.db)
    const saved = await types.save({ ...(type as NonNullable<typeof type>), name: 'News article' })
    await writer.write(saved)
    const edited = text.replace("name: 'Article',", "name: 'News article',")
    expect(readFileSync(file, 'utf8')).toBe(edited)
    await h.db.close()
    open.pop()

    const again = await boot(s, { keepDatabase: true })
    expect(again.server.schema.report?.action).not.toBe('applied')
    expect(readFileSync(file, 'utf8')).toBe(edited)
  })

  test('a definition outside the form refuses to boot, with its file and its line (496)', async () => {
    const s = site('1.0.0')
    mkdirSync(join(s.componentsDir, 'content-types'), { recursive: true })
    writeFileSync(
      join(s.componentsDir, 'content-types', 'article.type.ts'),
      "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const article = pageType({\n  name: 'Article',\n  icon: pickIcon(),\n})\n",
    )
    let failure: unknown
    try {
      const server = await createServer(
        loadConfig({
          schemaDir: s.schemaDir,
          componentsDir: s.componentsDir,
          sqliteFile: s.sqliteFile,
        }),
      )
      await server.close()
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(SchemaBootError)
    expect((failure as Error).message).toContain(
      'components/content-types/article.type.ts, line 5: not a definition',
    )
    expect((failure as Error).message).toContain('a call is not allowed')
  })

  test.skipIf(dialectUnderTest !== 'postgres')(
    'two nodes on one database: newer files win, the older node reads, refuses writes, and sees publishes',
    async () => {
      const older = site('1.0.0', { [ARTICLE_FILE]: ARTICLE('', false) })
      const a = await boot(older, { nodeId: 'node-a', revision: '1' })
      const typeKey = (await new ContentTypeRepository(a.server.db).byAlias('article'))
        ?.key as string
      const key = await createArticle(a, typeKey, 'Main', { title: 'v1' })
      expect(
        (await a.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }))
          .status,
      ).toBe(200)
      expect(await (await a.call('/')).text()).toContain('v1')
      const opened = await a.post('/crombolo/crombolo/api/workspaces', { name: 'From a' })
      expect(opened.status).toBe(201)
      const { key: workspace } = (await opened.json()) as { key: string }

      // Node B deploys newer files onto the same database
      const newer = site('1.1.0', { [ARTICLE_FILE]: ARTICLE('', true) })
      const b = await boot(newer, { nodeId: 'node-b', revision: '1', keepDatabase: true })
      expect(b.server.schema.report?.action).toBe('applied')
      expect(b.server.schema.compatibilityMode).toBe(false)

      // Node A still reads every page it did, but may not write
      expect((await a.call(`${V1}/document/${key}`)).status).toBe(200)
      expect((await a.call('/')).status).toBe(200)
      const rejected = await inWorkspace(a, workspace).put(`${V1}/document/${key}`, {
        values: [{ alias: 'title', culture: null, segment: null, value: 'from a' }],
        variants: [{ culture: null, segment: null, name: 'Main' }],
      })
      expect(rejected.status).toBe(409)

      // Node B edits and publishes; node A sees it once it polls, which on
      // Postgres the publish's notification may already have made it do
      const updated = await b.put(`${V1}/document/${key}`, {
        values: [
          { alias: 'title', culture: null, segment: null, value: 'v2' },
          { alias: 'summary', culture: null, segment: null, value: 'new field' },
        ],
        variants: [{ culture: null, segment: null, name: 'Main' }],
      })
      expect(updated.status).toBe(200)
      expect(
        (await b.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }))
          .status,
      ).toBe(200)
      await a.server.poll()
      expect(await (await a.call('/')).text()).toContain('v2')

      // A restarted node A with the same old files runs in compatibility mode
      const a2 = await boot(older, { nodeId: 'node-a', revision: '1', keepDatabase: true })
      expect(a2.server.schema.report?.action).toBe('skipped-older')
      expect(a2.server.schema.compatibilityMode).toBe(true)
    },
  )
})
