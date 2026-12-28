/**
 * Story 947: media and Library items arrive in the order the bundle has them, as pages do, by the
 * same rule: among those it carries, in the places they hold, and not where only the site moved one.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  asMainWriter,
  type ContentKind,
  ContentTypeRepository,
  DocumentRepository,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { type ContentSet, exportBundle, importBundle, revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const open: Harness[] = []
const dirs: string[] = []
const close = async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
}
afterEach(async () => {
  await close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/plain.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const plain = pageType({
  key: '6b2f1f0e-3c1d-4a8e-9f00-000000000947',
  name: 'Plain',
  allowAtRoot: true,
  get allowChildren() {
    return [plain]
  },
})
`,
  'components/content-types/plain.tsx': 'export default () => <main />\n',
  'components/content-types/quote.type.ts': `import { blockType } from '@crombolo/crombolo/schema'

export const quote = blockType({
  key: '6b2f1f0e-3c1d-4a8e-9f01-000000000947',
  name: 'Quote',
  allowInLibrary: true,
})
`,
}

const KINDS = ['document', 'media', 'element'] as const
type Kind = (typeof KINDS)[number]

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'import-order-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
    },
  })
  open.push(h)
  const db = h.server.db
  const types = new ContentTypeRepository(db)
  const repo = (kind: ContentKind) =>
    new DocumentRepository(db, { kind, nodeState: h.server.schema.nodeState })
  const writing = <T>(work: () => Promise<T>) =>
    asMainWriter({ goesAhead: true, silent: true, since: new Date() }, work)
  const make = (kind: Kind, name: string, parentKey: string | null = null) =>
    writing(async () => {
      const contentTypeKey =
        kind === 'media'
          ? SYSTEM_MEDIA_TYPE_KEYS.Folder
          : ((await types.byAlias(kind === 'element' ? 'quote' : 'plain'))?.key as string)
      const { key } = await repo(kind).create({
        key: crypto.randomUUID(),
        contentTypeKey,
        componentKey: null,
        parentKey,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      return key
    })
  const sort = (kind: Kind, parent: string | null, keys: string[]) =>
    writing(async () =>
      expect(
        await repo(kind).sort(
          parent,
          keys.map((key, sortOrder) => ({ key, sortOrder })),
        ),
      ).toBe('sorted'),
    )
  const names = async (kind: Kind, parent: string | null) =>
    (await repo(kind).children(parent, 0, 100)).items.map((item) => item.text).join('')
  const exported = async (keys: string[]) => {
    const roots: NodeRow[] = []
    for (const key of keys) roots.push((await new NodeRepository(db).byKey(key)) as NodeRow)
    const { set } = await exportBundle(db, {
      roots,
      asGiven: keys,
      descendants: true,
      snapshot: 'drafts',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    return set
  }
  const imported = async (set: ContentSet, options = {}) => {
    const result = await importBundle(db, set, { nodeId: 'target', ...options })
    expect(result.runId, JSON.stringify(result.check.outstanding)).toBeDefined()
    return result
  }
  const reverted = async (run: string) => {
    const result = await revertRun(db, run, { nodeId: 'target' })
    expect(result.runId, JSON.stringify(result.check.findings)).toBeDefined()
    return result.runId as string
  }
  return { h, db, make, sort, names, exported, imported, reverted }
}

/** Library items have no item above them: a folder is, which `library-folders-transfer` covers. */
const nested = (kind: Kind) => kind !== 'element'

/** The keys by name, and the bundle: A, B, C and D at the top as C A D B, and E to G in A as G E F. */
async function source(kind: Kind) {
  const s = await site()
  const keys: Record<string, string> = {}
  for (const name of 'ABCD') keys[name] = await s.make(kind, name)
  if (nested(kind)) for (const name of 'EFG') keys[name] = await s.make(kind, name, keys.A)
  const of = (names: string) => [...names].map((name) => keys[name] as string)
  await s.sort(kind, null, of('CADB'))
  if (nested(kind)) await s.sort(kind, keys.A as string, of('GEF'))
  const set = await s.exported(of('ABCD'))
  await close()
  return { set, keys, of }
}

/** The bundle as its site would write it with these in another order. */
const reordered = (set: ContentSet, keys: string[]): ContentSet => ({
  ...set,
  nodes: set.nodes.map((node) =>
    keys.includes(node.key) ? { ...node, sortOrder: keys.indexOf(node.key) } : node,
  ),
})

for (const kind of KINDS)
  describe(`an import keeps the order of a ${kind} (story 947, ${dialectUnderTest})`, () => {
    test('what it makes stands in the bundle’s order, after what was here', async () => {
      const { set, keys } = await source(kind)
      const s = await site()
      await s.make(kind, 'X')
      await s.imported(set)
      expect(await s.names(kind, null)).toBe('XCADB')
      if (nested(kind)) expect(await s.names(kind, keys.A as string)).toBe('GEF')
    })

    test('a new order in the bundle is taken, in the places those it carries hold', async () => {
      const { set, of } = await source(kind)
      const s = await site()
      await s.imported(set)
      const x = await s.make(kind, 'X')
      await s.sort(kind, null, [...of('CA'), x, ...of('DB')])
      // Moved by nobody but X: each of the bundle's is then said to stand where the import left it.
      await s.imported(set, { replace: true, resolveAll: 'take-bundle' })
      expect(await s.names(kind, null)).toBe('CAXDB')
      const run = await s.imported(reordered(set, of('BDAC')))
      expect(await s.names(kind, null)).toBe('BDXAC')
      const back = await s.reverted(run.runId as string)
      expect(await s.names(kind, null)).toBe('CAXDB')
      await s.reverted(back)
      expect(await s.names(kind, null)).toBe('BDXAC')
    })

    test('an order only the site changed stays, but for a replace, whose undo puts it back', async () => {
      const { set, of } = await source(kind)
      const s = await site()
      await s.imported(set)
      await s.sort(kind, null, of('ABCD'))
      const over = await s.imported(set)
      expect(over.check.counts.update).toBe(0)
      expect(await s.names(kind, null)).toBe('ABCD')

      const replaced = await s.imported(set, { replace: true, resolveAll: 'take-bundle' })
      expect(replaced.check.counts.update).toBeGreaterThan(0)
      expect(await s.names(kind, null)).toBe('CADB')
      const again = await s.imported(set, { replace: true, resolveAll: 'take-bundle' })
      expect(again.check.counts.update).toBe(0)
      await s.reverted(again.runId as string)
      await s.reverted(replaced.runId as string)
      expect(await s.names(kind, null)).toBe('ABCD')
    })

    test('an undo leaves an order somebody made since', async () => {
      const { set, of } = await source(kind)
      const s = await site()
      await s.imported(set)
      const run = await s.imported(reordered(set, of('BDAC')))
      await s.sort(kind, null, of('DCBA'))
      await s.reverted(run.runId as string)
      expect(await s.names(kind, null)).toBe('DCBA')
    })

    test('after an undo, a later import still takes the bundle’s order', async () => {
      const { set, of } = await source(kind)
      const s = await site()
      const [first, ...rest] = of('CADB')
      const some = { ...set, nodes: set.nodes.filter((n) => rest.includes(n.key)) }
      await s.imported(some)
      expect(await s.names(kind, null)).toBe('ADB')
      const run = await s.imported(set, { replace: true, resolveAll: 'take-bundle' })
      expect(await s.names(kind, null)).toBe('CADB')
      await s.reverted(run.runId as string)
      expect(await s.names(kind, null)).toBe('ADB')
      expect(first).toBeDefined()
      await s.imported(reordered(some, of('BDA')))
      expect(await s.names(kind, null)).toBe('BDA')
    })
  })
