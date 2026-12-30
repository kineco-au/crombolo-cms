/**
 * A site in English and Danish, each on a hostname of its own, with one type of page whose
 * title can be made to vary by language or not (story 628).
 */
import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { runWorkspaceMerge, SILENT, systemActor } from '@crombolo/content'
import { ContentTypeRepository, DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { syncSchemaDirectory } from '@crombolo/server'
import { type Harness, signedInServer, V1 } from './harness.ts'
import { inMain } from './in-main.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

export const EN = 'en-US'
export const DA = 'da-DK'

const typeTs = (
  varies: boolean,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  variesByCulture: ${varies},
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: ${varies} },
    footer: { type: textstring, name: 'Footer' },
  },
})
`

const BLOCK_TS = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const hours = blockType({
  name: 'Hours',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const VIEW = `export default function Page({ model }) {
  return <main><h1>{model.name}</h1><p>{model.text('title')}</p><i>{model.text('footer')}</i></main>
}
`

/** A page's names or titles: one for every language, or one for each. */
export type Words = string | Record<string, string>
const entries = (words: Words): Array<[string | null, string]> =>
  typeof words === 'string' ? [[null, words]] : Object.entries(words)

export async function languageSite(options: {
  varies: boolean
  workspaces?: boolean
  remote?: boolean
  writesMain?: string
}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'languages-'))
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': typeTs(options.varies),
    'components/content-types/contentPage.tsx': VIEW,
    'components/content-types/hours.type.ts': BLOCK_TS,
  })
  const h = await signedInServer({
    ...(options.writesMain ? { writesMain: options.writesMain } : { eachPublished: true }),
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      ...(options.workspaces ? { workspaces: true } : {}),
      ...(options.remote
        ? {
            remote: {
              enabled: true,
              environment: 'production',
              protected: false,
              approvals: false,
              maxUploadBytes: 16 * 1024 ** 2,
            },
          }
        : {}),
    },
  })
  const db = h.server.db
  const done = async (response: Response, status = 200) =>
    expect(response.status, await response.clone().text()).toBe(status)
  await done(
    await h.post(`${V1}/language`, {
      isoCode: DA,
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
    201,
  )
  // Neither is mandatory, so either can be published alone.
  await done(
    await h.put(`${V1}/language/${EN}`, {
      name: 'English',
      isDefault: true,
      isMandatory: false,
      fallbackIsoCode: null,
    }),
  )
  const keyOf = async (alias: string) =>
    (await new ContentTypeRepository(db).byAlias(alias))?.key as string
  const typeKey = await keyOf('contentPage')
  const elementKey = await keyOf('hours')
  const repo = () => new DocumentRepository(db, { nodeState: h.server.schema.nodeState })

  /** A type saved in the back office, varying by language or not. */
  const vary = (type: boolean, title = type, key = typeKey) =>
    inMain(h, (main) => writes(main).vary(type, title, key), { accept: 'all' })
  /** The same from the type's file, synced as a deploy does. */
  const varyByFile = async (varies: boolean) => {
    writeFiles(root, { 'components/content-types/contentPage.type.ts': typeTs(varies) })
    const report = await syncSchemaDirectory(db, h.server.config, {
      nodeId: h.server.config.nodeId,
      revision: h.server.config.schemaRevision,
    })
    // The running site watches its files, and may have applied the change first.
    expect(['applied', 'skipped-same'], JSON.stringify(report)).toContain(report.action)
    const type = await new ContentTypeRepository(db).byAlias('contentPage')
    expect(type?.variesByCulture).toBe(varies)
  }
  const body = (names: Words, titles: Words, footer = 'Footer') => ({
    values: [
      ...entries(titles).map(([culture, value]) => ({
        alias: 'title',
        culture,
        segment: null,
        value,
      })),
      { alias: 'footer', culture: null, segment: null, value: footer },
    ],
    variants: entries(names).map(([culture, name]) => ({ culture, segment: null, name })),
  })
  /** What is written through `on`: `inMain`'s client, or `h` where a test is about Main itself. */
  const writes = (on: Harness) => {
    const vary = async (type: boolean, title = type, key = typeKey) => {
      const now = await on.json<{ properties: Array<{ alias: string }> }>(
        `${V1}/document-type/${key}`,
      )
      await done(
        await on.put(`${V1}/document-type/${key}`, {
          ...now,
          variesByCulture: type,
          properties: now.properties.map((p) =>
            p.alias === 'title' ? { ...p, variesByCulture: title } : p,
          ),
        }),
      )
    }
    const create = async (names: Words, titles: Words, parent: string | null = null) => {
      const made = await on.post(`${V1}/document`, {
        documentType: { id: typeKey },
        parent: parent ? { id: parent } : null,
        ...body(names, titles),
      })
      await done(made, 201)
      return made.headers.get('umb-generated-resource') as string
    }
    const save = async (key: string, names: Words, titles: Words, footer?: string) =>
      done(await on.put(`${V1}/document/${key}`, body(names, titles, footer)))
    const publish = async (key: string, cultures: Array<string | null> = [null]) =>
      done(
        await on.put(`${V1}/document/${key}/publish`, {
          publishSchedules: cultures.map((culture) => ({ culture })),
        }),
      )
    const unpublish = async (key: string, cultures: string[] | null = null) =>
      done(await on.put(`${V1}/document/${key}/unpublish`, { cultures }))
    return { vary, create, save, publish, unpublish }
  }
  /** A page made, live in the languages it is named in. */
  const page = (names: Words, titles: Words, parent: string | null = null) =>
    inMain(h, (main) => writes(main).create(names, titles, parent))
  /** The page at the root, or its hostnames' paths, in each language. */
  const hosts = async (key: string) =>
    done(
      await h.put(`${V1}/document/${key}/domains`, {
        defaultIsoCode: null,
        domains: [
          { domainName: 'en.example.com', isoCode: EN },
          { domainName: 'da.example.com', isoCode: DA },
        ],
      }),
    )
  /** What a visitor gets: the name, title and footer shown, or the status where it is not 200. */
  const visit = async (culture: string, path = '/') => {
    const host = culture === EN ? 'en.example.com' : 'da.example.com'
    await h.server.cache.fresh()
    const response = await h.server.fetch(new Request(`http://${host}${path}`))
    if (response.status !== 200) return response.status
    const html = await response.text()
    return ['h1', 'p', 'i'].map((tag) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(html)?.[1])
  }
  /** Each language's name and state, as the back office shows them. */
  const languages = async (key: string) =>
    Object.fromEntries(
      (
        await h.json<{
          variants: Array<{ culture: string | null; name: string; state: string }>
        }>(`${V1}/document/${key}`)
      ).variants.map((v) => [v.culture ?? 'all', [v.name, v.state]]),
    )
  /** What is live: each page's values, as a node starting now reads them. */
  const live = async (key: string) =>
    Object.fromEntries(
      ((await repo().loadPublished()).find((p) => p.key === key)?.values ?? []).map((v) => [
        `${v.alias}${v.culture ? `@${v.culture}` : ''}`,
        v.value,
      ]),
    )
  const draft = async (key: string) =>
    Object.fromEntries(
      ((await repo().byKey(key))?.values ?? []).map((v) => [
        `${v.alias}${v.culture ? `@${v.culture}` : ''}`,
        v.value,
      ]),
    )
  const workspace = async (name = 'Spring') => {
    const opened = await new WorkspaceRepository(db).open({
      name,
      ownerKey: crypto.randomUUID(),
    })
    return { ...opened, docs: repo().inWorkspace(opened.id) }
  }
  const merge = (workspace: Parameters<typeof runWorkspaceMerge>[0], accepted: string[] = []) =>
    runWorkspaceMerge(workspace, {
      db,
      repository: { nodeState: h.server.schema.nodeState },
      events: SILENT,
      actor: systemActor('test'),
      userKey: crypto.randomUUID(),
      accepted,
    })
  /** A page as a repository takes it. */
  const input = (key: string, names: Words, titles: Words, parentKey: string | null = null) => ({
    key,
    contentTypeKey: typeKey,
    parentKey,
    ...body(names, titles),
  })
  const close = async () => {
    await db.close().catch(() => {})
    rmSync(root, { recursive: true, force: true })
  }
  return {
    h,
    db,
    typeKey,
    repo,
    ...writes(h),
    writes,
    vary,
    varyByFile,
    page,
    hosts,
    visit,
    languages,
    draft,
    live,
    elementKey,
    workspace,
    merge,
    input,
    close,
  }
}
