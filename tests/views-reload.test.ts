/**
 * An edited template taking effect without restarting the node.
 *
 * This file used to pin the opposite. A view is a module, `import()` caches
 * modules by path with no eviction, and a query does not bust it on Bun — so a
 * node kept rendering the view it first imported and the only cure was a
 * restart. `snapshots.ts` is the fix: the renderer imports from a
 * content-addressed copy of the tree, so a change is a new path and the whole
 * graph re-resolves.
 *
 * Two servers share one database — a file on SQLite, the schema on Postgres —
 * because the case that matters is a template saved on one node reaching
 * another. Both run as production, where modules are cached hardest.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, cacheInstructionsAfter } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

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

const HOME = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const homePage = pageType({
  name: 'Home page',
  allowAtRoot: true,
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`

/** A template that renders through a layout, so a component-only edit is testable. */
const TEMPLATE = `import { Layout } from '../components/layout.tsx'
export default function Home({ model }) {
  return <Layout><h1>{model.value('heading')}</h1></Layout>
}
`
const layout = (marker: string) => `export const Layout = ({ children }) =>
  <main data-layout="${marker}">{children}</main>
`

describe('a template edited under a running node', () => {
  async function site() {
    const root = mkdtempSync(join(process.cwd(), 'output', 'views-reload-'))
    dirs.push(root)
    for (const dir of ['schema', 'components/components', 'components/content-types'])
      mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
    writeFileSync(join(root, 'components', 'content-types', 'homePage.type.ts'), HOME)
    writeFileSync(join(root, 'components', 'content-types', 'homePage.tsx'), TEMPLATE)
    writeFileSync(join(root, 'components', 'components', 'layout.tsx'), layout('first'))
    return {
      root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      sqliteFile: join(root, 'site.sqlite'),
    }
  }

  /**
   * The first node syncs: production refuses schema files whose elements carry
   * no keys, and assigning them is a development job. Every node after it runs
   * as production, which is where a cached module is hardest to shift.
   */
  async function boot(where: Awaited<ReturnType<typeof site>>, nodeId: string, first: boolean) {
    const { root, ...config } = where
    const h = await signedInServer({
      eachPublished: true,
      keepDatabase: !first,
      config: {
        ...config,
        siteDir: root,
        // Its own, as a deployed node has: two nodes sharing one would evict
        // generations the other is serving.
        componentsCacheDir: join(root, '.crombolo', nodeId),
        // A short gate, and no coalescing floor: both are production intervals
        // that a test would otherwise have to wait out. The floor only ever
        // delays a change nobody announced.
        componentsSnapshot: { gateTtlMs: 50, minSwapIntervalMs: 0 },
        nodeId,
        development: first,
        schemaWritable: true,
      },
    })
    open.push(h)
    return h
  }

  const render = async (node: Harness) =>
    await (await node.server.fetch(new Request(`${ORIGIN}/`))).text()

  async function publishHome(h: Harness): Promise<void> {
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('homePage'))
      ?.key as string
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [{ alias: 'heading', culture: null, segment: null, value: 'Hello' }],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    })
    const key = created.headers.get('umb-generated-resource') as string
    expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
      200,
    )
  }

  /** Saves a template through the Management API, as the editor does. */
  async function saveTemplate(node: Harness, content: string): Promise<void> {
    const key = typeTemplateKey(
      (await new ContentTypeRepository(node.server.db).byAlias('homePage'))?.key as string,
    )
    const saved = await node.put(`${V1}/template/${key}`, {
      name: 'Home page',
      alias: 'homePage',
      content,
    })
    expect(saved.status).toBe(200)
  }

  test('is rendered by the node that saved it, with no restart', async () => {
    const where = await site()
    const writer = await boot(where, 'writer-node', true)
    await publishHome(writer)
    expect(await render(writer)).toContain('data-layout="first"')

    await saveTemplate(
      writer,
      `import { Layout } from '../components/layout.tsx'
export default function Home({ model }) {
  return <Layout><h1>changed: {model.value('heading')}</h1></Layout>
}
`,
    )
    expect(await render(writer)).toContain('changed: Hello')
  }, 10_000)

  test('is announced to the other nodes as a views instruction', async () => {
    aboutMain('1119')
    const where = await site()
    const writer = await boot(where, 'writer-node', true)
    await publishHome(writer)

    const before = (await cacheInstructionsAfter(writer.server.db, 0)).length
    await saveTemplate(writer, TEMPLATE.replaceAll('h1', 'h2'))
    // Appended in the background, once the snapshot it names has been taken.
    await Bun.sleep(250)

    const added = (await cacheInstructionsAfter(writer.server.db, 0)).slice(before)
    const views = added.filter((instruction) => instruction.kind === 'components')
    expect(views.length).toBeGreaterThan(0)
    expect(views[0]?.createdBy).toBe('writer-node')
    // The hash it carries is the generation the write produced, so a receiver
    // knows when it has arrived.
    expect(views[0]?.payload.hash).toBe(writer.server.health().components.hash as string)
    expect(views[0]?.payload.alias).toBe('content-types/homePage')
  }, 10_000)

  test('reaches a node that had already cached the module, once it polls', async () => {
    const where = await site()
    const writer = await boot(where, 'writer-node', true)
    await publishHome(writer)

    const reader = await boot(where, 'reader-node', false)
    // Renders once, which is what puts the module in the reader's registry.
    expect(await render(reader)).toContain('data-layout="first"')
    const generation = reader.server.health().components.hash

    await saveTemplate(
      writer,
      `import { Layout } from '../components/layout.tsx'
export default function Home({ model }) {
  return <Layout><h1>second: {model.value('heading')}</h1></Layout>
}
`,
    )
    expect(await render(writer)).toContain('second: Hello')

    // On Postgres the write's notification may already have delivered it, so
    // this poll can find nothing new; either way the reader has it after.
    await reader.server.poll()
    // Hearing of it starts the look, so the first page asked for has it (story 609).
    await reader.server.snapshots.settle()
    expect(await render(reader)).toContain('second: Hello')
    expect(reader.server.health().components.hash).not.toBe(generation as string)
  }, 10_000)

  /**
   * The case no per-file scheme can see, and the reason the tree is the unit of
   * versioning: the template's own bytes never change.
   */
  test('reaches another node when only a component it imports changed', async () => {
    const where = await site()
    const writer = await boot(where, 'writer-node', true)
    await publishHome(writer)
    const reader = await boot(where, 'reader-node', false)
    expect(await render(reader)).toContain('data-layout="first"')

    // Written to disk directly: a component is not a template, so the editor
    // has no route for it — this is a deploy, or a bucket synced underneath.
    writeFileSync(join(where.componentsDir, 'components', 'layout.tsx'), layout('second'))

    // Nothing announced it, so the gate is what notices. A render starts the
    // check in the background and keeps serving, so the first one after the
    // gate opens may still be the old generation.
    await Bun.sleep(100)
    await render(reader)
    await reader.server.snapshots.settle()
    expect(await render(reader)).toContain('data-layout="second"')
  }, 10_000)

  test('is waited for by a page that has none yet, which is not found without one (story 609)', async () => {
    const where = await site()
    const template = join(where.componentsDir, 'content-types', 'homePage.tsx')
    rmSync(template)
    const node = await boot(where, 'writer-node', true)
    await publishHome(node)
    const visit = () => node.server.fetch(new Request(`${ORIGIN}/`))
    expect((await visit()).status).toBe(404)

    writeFileSync(template, TEMPLATE)
    await Bun.sleep(100)
    const first = await visit()
    expect(first.status).toBe(200)
    expect(await first.text()).toContain('data-layout="first"')
  }, 10_000)
})
