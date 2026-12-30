/** A signed-in site with one nestable page type (`contentPage`), and the tree operations the concurrency tests drive. */
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import type { CromboloConfig } from '@crombolo/server'
import { type Harness, signedInServer, V1 } from './harness.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

const VIEW = `export default function Page({ model }) {
  return <main><h1>{model.text('title')}</h1></main>
}
`

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`
export interface TreeSite {
  h: Harness
  root: string
  typeKey: string
  componentKey: string
  close(): Promise<void>
}

export function writeTreeSite(): string {
  return writeTreeSchema(mkdtempSync(join(process.cwd(), 'output', 'crombolo-tree-')))
}

/** The page type and its view, into a site directory that already exists. */
export function writeTreeSchema(root: string): string {
  return writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': VIEW,
  })
}

/** Boots a server on `root`; `keepDatabase` joins the database another node already uses. */
export async function treeSite(
  options: {
    root?: string
    keepDatabase?: boolean
    config?: Partial<CromboloConfig>
    writesMain?: string
  } = {},
): Promise<TreeSite> {
  const root = options.root ?? writeTreeSite()
  const h = await signedInServer({
    keepDatabase: options.keepDatabase,
    ...(options.writesMain ? { writesMain: options.writesMain } : { eachPublished: true }),
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      ...options.config,
    },
  })
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const componentKey = typeTemplateKey(typeKey)
  return {
    h,
    root,
    typeKey,
    componentKey,
    async close() {
      await h.db.close().catch(() => {})
      if (!options.root) rmSync(root, { recursive: true, force: true })
    },
  }
}

const body = (site: TreeSite, name: string, title: string) => ({
  template: { id: site.componentKey },
  values: [{ alias: 'title', culture: null, segment: null, value: title }],
  variants: [{ culture: null, segment: null, name }],
})

/**
 * The tree operations as an editor issues them, each answering its response: given `inMain`'s
 * client, in its workspace; with none, in Main, which a test about that has to say (`writesMain`).
 */
export function treeOps(site: TreeSite, h: Harness = site.h) {
  return {
    async create(name: string, parentKey: string | null): Promise<Response> {
      return h.post(`${V1}/document`, {
        ...body(site, name, name),
        documentType: { id: site.typeKey },
        parent: parentKey ? { id: parentKey } : null,
      })
    },
    save: (key: string, name: string, title: string) =>
      h.put(`${V1}/document/${key}`, body(site, name, title)),
    publish: (key: string) =>
      h.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }),
    unpublish: (key: string) => h.put(`${V1}/document/${key}/unpublish`, { cultures: null }),
    move: (key: string, targetKey: string | null) =>
      h.put(`${V1}/document/${key}/move`, { target: targetKey ? { id: targetKey } : null }),
    sort: (parentKey: string | null, keys: readonly string[]) =>
      h.put(`${V1}/document/sort`, {
        parent: parentKey ? { id: parentKey } : null,
        sorting: keys.map((id, sortOrder) => ({ id, sortOrder })),
      }),
    trash: (key: string) => h.put(`${V1}/document/${key}/move-to-recycle-bin`, {}),
    restore: (key: string) => h.put(`${V1}/recycle-bin/document/${key}/restore`, { target: null }),
    remove: (key: string) => h.del(`${V1}/recycle-bin/document/${key}`),
  }
}

/** Creates a page, live, and answers its key, failing loudly when it cannot. */
export async function createPage(
  site: TreeSite,
  name: string,
  parentKey: string | null = null,
): Promise<string> {
  const response = await treeOps(site, site.h).create(name, parentKey)
  if (response.status !== 201)
    throw new Error(`create failed ${response.status}: ${await response.text()}`)
  return response.headers.get('umb-generated-resource') as string
}
