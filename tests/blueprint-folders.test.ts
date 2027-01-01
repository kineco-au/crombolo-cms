/**
 * Story 616: a blueprint in a folder moves as any other does. A bundle and a change carry the
 * folders above it, and what is missing is made: by an import, or by a change's merge.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { importStager } from '@crombolo/cli'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { exportSite, installBundleContent, REMOTE_API_PATH } from '@crombolo/server'
import {
  type ChangeBundle,
  exportBundle,
  importBundle,
  loadBundle,
  readChangeBundle,
  revertRun,
  writeChangeBundle,
} from '@crombolo/transfer'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { publishedAs, undo, undone } from './support/undone.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const TYPES = `import { blockType, pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  key: '5b0f6a52-7d0e-4b57-9d0e-1c2d3e4f5a61',
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`
const NEWS = TYPES.replace('contentPage', 'news')
  .replace('5a61', '5a62')
  .replace("name: 'Page'", "name: 'News'")
const QUOTE = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  key: '7a1c2e9e-4a3b-4c1d-9f10-0d6f1b2c3d4e',
  name: 'Quote',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}, 30_000)

type Kind = 'document-blueprint' | 'element'

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'blueprint-folders-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPES.replace('blockType, ', ''),
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/news.type.ts': NEWS.replace('blockType, ', ''),
    'components/content-types/news.tsx': 'export default () => <main />\n',
    'components/content-types/quote.type.ts': QUOTE,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = async (alias: string) =>
    (await new ContentTypeRepository(db).byAlias(alias))?.key as string
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const madeBy = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  const within = (parent: string | null) => (parent ? { id: parent } : null)
  const folder = async (name: string, parent: string | null = null, kind?: Kind) =>
    madeBy(
      await send('POST', `${V1}/${kind ?? 'document-blueprint'}/folder`, {
        name,
        parent: within(parent),
      }),
    )
  const item = async (
    name: string,
    parent: string | null = null,
    at: { workspace?: string; type?: string; kind?: Kind | 'document' } = {},
  ) =>
    madeBy(
      await send(
        'POST',
        `${V1}/${at.kind ?? 'document-blueprint'}`,
        {
          documentType: { id: await typeKey(at.type ?? 'contentPage') },
          template: null,
          parent: within(parent),
          values: [{ alias: 'title', culture: null, segment: null, value: name }],
          variants: [{ culture: null, segment: null, name }],
        },
        at.workspace,
      ),
    )
  const nodes = new NodeRepository(db)
  const row = (key: string) => nodes.byKey(key)
  const parentOf = async (key: string) => {
    const found = await row(key)
    return found && found.parentId > 0 ? (await nodes.byId(found.parentId))?.key : null
  }
  const opened = async (name: string) =>
    ((await (await send('POST', WORKSPACES, { name })).json()) as { key: string }).key
  const merge = (workspace: string) => send('POST', `${WORKSPACES}/${workspace}/publish`, {})
  const merged = async (workspace: string) => {
    const response = await merge(workspace)
    expect(response.status, await response.clone().text()).toBe(200)
  }
  const remote = (path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  /** The newest change, packed. */
  const taken = async () => {
    const { items } = (await (await remote('changes')).json()) as { items: Array<{ id: string }> }
    const response = await remote(`changes/${items[0]?.id}/bundle`)
    expect(response.status).toBe(200)
    return new Uint8Array(await response.arrayBuffer())
  }
  const put = async (path: string, bytes: Uint8Array, status = 200) => {
    const response = await remote(path, {
      method: 'PUT',
      body: bytes as BodyInit,
      headers: {
        'content-type': 'application/gzip',
        'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
      },
    })
    const text = await response.text()
    expect(response.status, text).toBe(status)
    return JSON.parse(text) as { workspace: string; conflicts: unknown[]; leftOut?: string[] }
  }
  const packed = async () => {
    const out = join(mkdtempSync(join(root, 'out-')), 'site.tgz')
    const result = await exportSite(db, h.server.config, { out, media: false })
    return { out, counts: result.counts, bytes: new Uint8Array(readFileSync(out)) }
  }
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  return {
    h,
    db,
    root,
    send,
    folder,
    item,
    row,
    parentOf,
    opened,
    merge,
    merged,
    taken,
    put,
    packed,
    close,
  }
}

type Site = Awaited<ReturnType<typeof site>>

async function unpacked(bytes: Uint8Array) {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'blueprint-unpacked-'))
  dirs.push(dir)
  await new Bun.Archive(bytes).extract(dir)
  return join(dir, 'package')
}

/** A packed change as a site before 0.102.0 wrote it. */
async function withoutFolders(bytes: Uint8Array) {
  const { change, media } = readChangeBundle(await unpacked(bytes))
  expect(change.folders).toHaveLength(2)
  const files = writeChangeBundle({ ...change, folders: undefined }, media)
  const packed = Object.fromEntries(
    files.map((f) => [`package/${f.path}`, f.bytes ?? f.text ?? '']),
  )
  return new Uint8Array(await new Bun.Archive(packed, { compress: 'gzip' }).bytes())
}

/** A blueprint two folders deep, beside one at the top. */
async function filled(s: Site) {
  const outer = await s.folder('Campaigns')
  const inner = await s.folder('Spring', outer)
  return { outer, inner, sale: await s.item('Sale', inner), plain: await s.item('Plain') }
}

const options = (roots: NodeRow[]) => ({
  roots,
  asGiven: roots.map((r) => r.key),
  descendants: true,
  snapshot: 'drafts' as const,
  blueprints: true,
  withBlobs: false,
  siteName: 'source',
  nodeId: 'test',
})

describe(`blueprint folders in a bundle (${dialectUnderTest})`, () => {
  test('an import published makes those with nothing in them, each in the one it was in (story 1293)', async () => {
    const source = await site()
    const later = await source.folder('Later')
    const inside = await source.folder('Autumn', later)
    const { bytes } = await source.packed()
    await source.close()

    const here = await site()
    const stager = importStager(here.h.server.config, { server: here.h.server, publishes: true })
    const done = await installBundleContent(here.db, here.h.server.config, {
      bundle: await unpacked(bytes),
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      publish: true,
      allowMissingBlobs: true,
      stage: stager.stage,
    })
    await stager.close()
    expect(done.problems).toEqual([])
    expect((await here.row(later))?.objectType).toBe(ObjectTypes.DocumentBlueprintContainer)
    expect(await here.parentOf(inside)).toBe(later)
  })

  test('a whole-site export carries them, and an import makes them once, keys kept', async () => {
    const source = await site()
    const { outer, inner, sale, plain } = await filled(source)
    const { counts, bytes } = await source.packed()
    expect(counts).toMatchObject({ blueprint: 2, 'blueprint-folder': 2 })
    await source.close()

    const loaded = loadBundle(await unpacked(bytes))
    expect(loaded.problems).toEqual([])
    const set = loaded.set as NonNullable<typeof loaded.set>
    const here = await site()
    const first = await importBundle(here.db, set)
    expect(first.check.outstanding).toEqual([])
    expect((await here.row(outer))?.objectType).toBe(ObjectTypes.DocumentBlueprintContainer)
    expect(await here.parentOf(inner)).toBe(outer)
    expect(await here.parentOf(sale)).toBe(inner)
    expect(await here.parentOf(plain)).toBeNull()

    const again = await importBundle(here.db, set)
    for (const key of [outer, inner])
      expect(again.check.plan.find((p) => p.key === key)?.action).toBe('unchanged')
  }, 60_000)

  test('part of a site brings the blueprints of its pages’ types, with their folders', async () => {
    const s = await site()
    const { outer, inner, sale, plain } = await filled(s)
    await s.item('News starter', outer, { type: 'news' })
    const page = (await s.row(await s.item('Home', null, { kind: 'document' }))) as NodeRow
    const { set } = await exportBundle(s.db, options([page]))
    expect(set.nodes.map((n) => n.key).toSorted()).toEqual(
      [outer, inner, sale, plain, page.key].toSorted(),
    )
    const without = await exportBundle(s.db, { ...options([page]), blueprints: false })
    expect(without.set.nodes.map((n) => n.key)).toEqual([page.key])
  }, 30_000)

  test('a blueprint named as a page is does not stop an import', async () => {
    const source = await site()
    const home = await source.item('Home')
    const { bytes } = await source.packed()
    await source.close()
    const here = await site()
    await here.item('Home', null, { kind: 'document' })
    const { set } = loadBundle(await unpacked(bytes))
    const result = await importBundle(here.db, set as NonNullable<typeof set>)
    expect(result.check.outstanding).toEqual([])
    expect(await here.row(home)).toBeDefined()
  }, 60_000)

  test('a revert removes what the import made, but not a folder something else is in', async () => {
    const source = await site()
    const { outer, inner, sale } = await filled(source)
    const { bytes } = await source.packed()
    await source.close()
    const { set } = loadBundle(await unpacked(bytes))
    const here = await site()
    const { runId } = await importBundle(here.db, set as NonNullable<typeof set>)
    const mine = await here.item('Mine', outer)

    const reverted = await revertRun(here.db, runId as string, {})
    expect(reverted.check.outstanding).toEqual([])
    expect(await here.row(sale)).toBeUndefined()
    expect(await here.row(inner)).toBeUndefined()
    expect(await here.parentOf(mine)).toBe(outer)
    const back = await revertRun(here.db, reverted.runId as string, {})
    expect(back.check.outstanding).toEqual([])
  }, 60_000)
})

for (const kind of ['document-blueprint', 'element'] as const) {
  const type = kind === 'element' ? 'quote' : 'contentPage'
  describe(`${kind} folders in a workspace and a change (${dialectUnderTest})`, () => {
    /** A change making an item two folders deep, from a site that has the folders. */
    async function change() {
      const source = await site()
      const outer = await source.folder('Campaigns', null, kind)
      const inner = await source.folder('Spring', outer, kind)
      const workspace = await source.opened('Spring sale')
      const sale = await source.item('Sale', inner, { workspace, type, kind })
      expect(await source.parentOf(sale)).toBe(inner)
      await source.merged(workspace)
      expect(await source.parentOf(sale)).toBe(inner)
      const bytes = await source.taken()
      await source.close()
      return { outer, inner, sale, bytes }
    }

    test('one is made in a folder there, and its change names the folders', async () => {
      const { outer, inner, bytes } = await change()
      const { change: bundle } = readChangeBundle(await unpacked(bytes))
      expect((bundle as ChangeBundle).folders?.map((f) => [f.key, f.name, f.parentKey])).toEqual([
        [outer, 'Campaigns', null],
        [inner, 'Spring', outer],
      ])
    }, 60_000)

    test('a site without the folders makes them at the merge, and not before', async () => {
      const { outer, inner, sale, bytes } = await change()
      const here = await site()
      // One of its name at the top is no reason to refuse it.
      await here.item('Sale', null, { type, kind })
      const { workspace, conflicts } = await here.put('changes?stage=true', bytes)
      expect(conflicts).toEqual([])
      expect(await here.parentOf(sale)).toBeNull()
      expect(await here.row(outer)).toBeUndefined()
      await here.merged(workspace)
      expect(await here.parentOf(sale)).toBe(inner)
      expect(await here.parentOf(inner)).toBe(outer)
      expect((await here.row(inner))?.text).toBe('Spring')

      // On to a third site from there, as it came.
      const onward = await here.taken()
      await here.close()
      const third = await site()
      await third.merged((await third.put('changes?stage=true', onward)).workspace)
      expect(await third.parentOf(sale)).toBe(inner)
    }, 90_000)

    test('undone, the folders it made go too, but for one with something else in it (story 1302)', async () => {
      const { outer, inner, sale, bytes } = await change()
      const here = await site()
      await here.merged((await here.put('changes?stage=true', bytes)).workspace)
      const mine = await here.item('Mine', outer, { type, kind })
      const { items } = await here.h.json<{ items: Array<{ id: string; name: string }> }>(
        `${BACKOFFICE}/crombolo/api/changes`,
      )
      const made = items.find(({ name }) => name === 'Spring sale')?.id as string
      const { left, change: undoing } = await undo(here.h, made)
      expect(left).toEqual(['Left as it is, as something else is in it now: "Campaigns".'])
      expect(await here.row(inner)).toBeDefined()
      await publishedAsMade(here.h, undoing?.key as string)
      const goes = async (key: string) => {
        const node = await here.row(key)
        return node === undefined || node.trashed
      }
      expect([await goes(sale), await goes(inner), await goes(outer)]).toEqual([true, true, false])
      expect(await here.parentOf(mine)).toBe(outer)
      await expectUndamaged(here.h)
      await undone(here.h, await publishedAs(here.h, undoing?.key as string))
      expect(await here.parentOf(sale)).toBe(inner)
      expect(await here.parentOf(inner)).toBe(outer)
    }, 90_000)

    test('a discarded workspace leaves no folder, and a site with them uses its own', async () => {
      const { outer, inner, sale, bytes } = await change()
      const here = await site()
      const { workspace } = await here.put('changes?stage=true', bytes)
      const gone = await here.send('DELETE', `${WORKSPACES}/${workspace}`)
      expect(gone.ok, await gone.clone().text()).toBe(true)
      expect(await here.row(outer)).toBeUndefined()

      const renamed = await here.folder('Kept here', null, kind)
      await here.db.q
        .updateTable('node')
        .set({ unique_id: inner })
        .where('unique_id', '=', renamed)
        .execute()
      const again = await here.put('changes?stage=true', bytes)
      await here.merged(again.workspace)
      expect(await here.parentOf(sale)).toBe(inner)
      expect((await here.row(inner))?.text).toBe('Kept here')
      expect(await here.row(outer)).toBeUndefined()
    }, 60_000)

    test('a merge that fails makes no folder, and goes through once it can', async () => {
      const { outer, inner, sale, bytes } = await change()
      const here = await site()
      const { workspace } = await here.put('changes?stage=true', bytes)
      const move = spyOn(DocumentRepository.prototype, 'move').mockImplementation(async () => {
        throw new Error('stopped part-way')
      })
      expectServerError('stopped part-way')
      try {
        await expect(here.merge(workspace)).rejects.toThrow('stopped part-way')
        expect(move).toHaveBeenCalled()
      } finally {
        move.mockRestore()
      }
      expect(await here.row(outer)).toBeUndefined()
      expect(await here.row(inner)).toBeUndefined()
      await here.merged(workspace)
      expect(await here.parentOf(sale)).toBe(inner)
    }, 60_000)

    test('a change that names no folders, as before 0.102.0, is staged as it was then', async () => {
      const { inner, sale, bytes } = await change()
      const older = await withoutFolders(bytes)
      const here = await site()
      const refused = await here.put('changes?stage=true', older, 409)
      expect(refused.conflicts).toMatchObject([{ item: '"Sale"' }])
      expect(await here.row(sale)).toBeUndefined()
      // Story 729: the first is still open under the change's name, so it is renamed first.
      await here.db.q
        .updateTable('workspace')
        .set({ name: 'Sale, first try' })
        .where('key', '=', refused.workspace)
        .execute()

      const mine = await here.folder('Spring', null, kind)
      await here.db.q
        .updateTable('node')
        .set({ unique_id: inner })
        .where('unique_id', '=', mine)
        .execute()
      await here.merged((await here.put('changes?stage=true', older)).workspace)
      expect(await here.parentOf(sale)).toBe(inner)
    }, 60_000)

    test('a site bundle staged as a change brings them', async () => {
      const source = await site()
      const outer = await source.folder('Campaigns', null, kind)
      const empty = await source.folder('Empty', null, kind)
      const sale = await source.item('Sale', outer, { type, kind })
      const { bytes } = await source.packed()
      await source.close()
      const here = await site()
      const staged = await here.put('changes/from-site?source=ci&into=CI&base=now', bytes)
      expect(staged.leftOut).toEqual([])
      await here.merged(staged.workspace)
      expect(await here.parentOf(sale)).toBe(outer)
      expect(Boolean((await here.row(empty))?.trashed ?? true)).toBe(false)
    }, 60_000)
  })
}
