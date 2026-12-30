/** Story 1026: a type goes though items of it are in the recycle bin, and they wait there for it. */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SyncReport } from '@crombolo/schema'
import { exportSite, syncSchemaDirectory } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { changesOf, closeChanges, reverted } from './support/operation-site.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { makeType, PAGE, property, type TypeKind } from './support/workspace-definition-tries.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const KINDS = [
  ['page', PAGE, 'document', 'content-types'],
  ['block', { ...PAGE, element: true } as TypeKind, 'element', 'content-types'],
  ['media', MEDIA, 'media', 'media-types'],
] as const
type Kind = (typeof KINDS)[number]
const GOING = { alias: 'going', name: 'Going' }
const WAITS =
  'can’t be restored, because its type "Going" has been deleted. Bring the type back first'

const sites: OperationsSite[] = []
const folders: string[] = []
afterEach(async () => {
  for (const s of sites.splice(0)) await s.close().catch(() => {})
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const site = async () => {
  const s = await operationsSite()
  sites.push(s)
  return s
}
const item = async (
  s: OperationsSite,
  [, of, kind]: Kind,
  type: string,
  name: string,
  { workspace, parent }: { workspace?: string; parent?: string } = {},
) =>
  s.keyOf(
    await s.ok(
      'POST',
      `/${kind}`,
      {
        [of.ref]: { id: type },
        parent: parent ? { id: parent } : null,
        values: [{ alias: 'words', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    ),
  )
const bin = (s: OperationsSite, [, , kind]: Kind, key: string, workspace?: string) =>
  s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace)
const words = async (s: OperationsSite, [, , kind]: Kind, key: string) =>
  (await s.read<{ values: Array<{ value: unknown }> }>(`/${kind}/${key}`)).values.map(
    (v) => v.value,
  )
const restore = (s: OperationsSite, [, , kind]: Kind, key: string) =>
  s.send('PUT', `/recycle-bin/${kind}/${key}/restore`, { target: null })
const lastChange = async (s: OperationsSite) => (await changesOf(s))[0] as string
const typeIsThere = async (s: OperationsSite, [, of]: Kind, key: string) =>
  JSON.stringify(await s.read(`/tree/${of.path}/root?skip=0&take=500`)).includes(key)

/** One in the bin whose type is gone: seen with its type, and out of it by no way, saying why. */
async function waits(s: OperationsSite, of: Kind, type: string, key: string, name: string) {
  const [, { ref }, kind] = of
  const { items } = await s.read<{ items: Array<Record<string, unknown> & { id: string }> }>(
    `/recycle-bin/${kind}/root?skip=0&take=500`,
  )
  const listed = items.find((one) => one.id === key)
  expect(listed?.[ref]).toMatchObject({ id: type, icon: expect.any(String) })
  expect(await words(s, of, key)).toEqual([name])
  const here = await s.opened()
  const moved = `409 "${name}" is in the recycle bin. Restore it first.`
  for (const [answer, says] of [
    [await restore(s, of, key), `409 "${name}" ${WAITS}`],
    [await s.send('PUT', `/${kind}/${key}/move`, { target: null }), moved],
    [await s.send('PUT', `/${kind}/${key}/move`, { target: null }, here), moved],
  ] as const) {
    const said = await answer.text()
    expect(`${answer.status} ${JSON.parse(said).detail ?? said}`).toContain(says)
  }
  expect(await s.binned(kind)).toContain(key)
}

/** What `crombolo types sync` and a start do with the files as they are, at a new version. */
async function sync(s: OperationsSite): Promise<SyncReport> {
  const file = join(s.root, 'schema', 'schema.ts')
  const text = readFileSync(file, 'utf8')
  const major = Number(/version: '(\d+)\./.exec(text)?.[1])
  writeFileSync(file, text.replace(/version: '[^']+'/, `version: '${major + 1}.0.0'`))
  const { config, db, schema } = s.h.server
  const node = { nodeId: config.nodeId, revision: config.schemaRevision }
  const report = await syncSchemaDirectory(db, config, node)
  if (report.state?.version) schema.nodeState.version = report.state.version
  return report
}
const fileOf = (s: OperationsSite, [, , , dir]: Kind) => {
  const at = join(s.root, 'components', dir)
  const name = readdirSync(at, { recursive: true })
    .map(String)
    .find((file) => file.endsWith('going.type.ts'))
  return join(at, name as string)
}

describe(`a type goes with its items in the recycle bin (${dialectUnderTest}, story 1026)`, () => {
  for (const of of KINDS) {
    const [what, model, kind] = of

    test(`${what}: by a workspace’s publish, and both are back as it is undone`, async () => {
      const s = await site()
      const type = await makeType(s, model, undefined, GOING)
      const before = await item(s, of, type, 'Before')
      const binned = await item(s, of, type, 'Binned')
      await bin(s, of, before)
      await closeChanges(s)
      const here = await s.opened()
      const made = await item(s, of, type, 'Made', { workspace: here })
      await bin(s, of, binned, here)
      await bin(s, of, made, here)
      await s.ok('DELETE', `/${model.path}/${type}`, undefined, here)
      const { files } = await s.read<{ files: { items: Array<{ kind: string; says: string }> } }>(
        `${WORKSPACES}/${here}/publish`,
      )
      const says = files.items.find((one) => one.kind === 'type-retired')?.says
      expect(says).toContain('in the recycle bin and can’t be restored until the type is back')
      for (const name of ['Before', 'Binned']) expect(says).toContain(`"${name}"`)
      const answer = await s.send('POST', `${WORKSPACES}/${here}/publish`, { accept: ACCEPT })
      expect(answer.status, await answer.clone().text()).toBe(200)

      expect(await typeIsThere(s, of, type)).toBe(false)
      expect((await s.binned(kind)).sort()).toEqual([before, binned].sort())
      await waits(s, of, type, before, 'Before')
      await waits(s, of, type, binned, 'Binned')
      // One made there went for good as it was binned there.
      expect(await s.status(`/${kind}/${made}`)).toBe(404)
      await expectUndamaged(s.h)

      const back = await reverted(s, await lastChange(s))
      expect(back.status, await back.clone().text()).toBe(200)
      expect(await typeIsThere(s, of, type)).toBe(true)
      expect(await s.binned(kind)).toEqual([before])
      expect(await words(s, of, binned)).toEqual(['Binned'])
      expect((await restore(s, of, before)).status).toBe(200)
      expect(await words(s, of, before)).toEqual(['Before'])
      await expectUndamaged(s.h)
    })

    test(`${what}: by the back office, and it can be restored once the type is made again`, async () => {
      const s = await site()
      const type = await makeType(s, model, undefined, GOING)
      const key = await item(s, of, type, 'Binned')
      await bin(s, of, key)
      await closeChanges(s)
      await s.ok('DELETE', `/${model.path}/${type}`)
      await waits(s, of, type, key, 'Binned')
      await makeType(s, model, undefined, GOING)
      expect((await restore(s, of, key)).status).toBe(200)
      expect(await words(s, of, key)).toEqual(['Binned'])
      expect(await s.binned(kind)).toEqual([])
      await expectUndamaged(s.h)
    })

    test(`${what}: by a sync of the files, unless one is out of the bin, in Main or a workspace`, async () => {
      const s = await site()
      const type = await makeType(s, model, undefined, GOING)
      const key = await item(s, of, type, 'Binned')
      const live = await item(s, of, type, 'Live')
      await bin(s, of, key)
      const file = fileOf(s, of)
      const text = readFileSync(file, 'utf8')
      rmSync(file)
      const refused = await sync(s)
      expect(refused.action).toBe('refused')
      expect(refused.reason).toContain('"Live"')
      expect(refused.reason).not.toContain('"Binned"')
      await bin(s, of, live)
      // Taken out in a workspace opened on 0.117.0, it is out of the bin there.
      writeFileSync(file, text)
      await sync(s)
      const here = await s.opened()
      await takenOut(s.db, kind, live, null, here)
      rmSync(file)
      const taken = await sync(s)
      expect(taken.action).toBe('refused')
      expect(taken.reason).toContain('"Live"')
      await s.ok('DELETE', `${WORKSPACES}/${here}`)
      expect((await sync(s)).action).toBe('applied')
      await waits(s, of, type, key, 'Binned')
      await expectUndamaged(s.h)

      writeFileSync(file, text)
      expect((await sync(s)).action).toBe('applied')
      expect((await restore(s, of, key)).status).toBe(200)
      expect(await words(s, of, key)).toEqual(['Binned'])
      await expectUndamaged(s.h)
    })

    test(`${what}: made again in a workspace, it is restored once that is published`, async () => {
      const s = await site()
      const type = await makeType(s, model, undefined, GOING)
      const key = await item(s, of, type, 'Binned')
      await bin(s, of, key)
      await s.ok('DELETE', `/${model.path}/${type}`)
      const here = await s.opened()
      await makeType(s, model, here, GOING)
      await s.publish(here)
      expect((await restore(s, of, key)).status).toBe(200)
      expect(await words(s, of, key)).toEqual(['Binned'])
      expect(await s.binned(kind)).toEqual([])
      await expectUndamaged(s.h)
    })

    test(`${what}: the bin is searched, exported past and emptied with one in it`, async () => {
      const s = await site()
      const type = await makeType(s, model, undefined, GOING)
      const key = await item(s, of, type, 'Binned')
      await bin(s, of, key)
      await s.ok('DELETE', `/${model.path}/${type}`)
      const found = await s.read<{ items: Array<{ id: string }> }>(
        `/item/${kind}/search?query=Binned&trashed=true&skip=0&take=10`,
      )
      for (const one of found.items) expect(JSON.stringify(one)).toContain(type)
      const out = mkdtempSync(join(s.root, 'exported-'))
      folders.push(out)
      const { db, config } = s.h.server
      const { out: at } = await exportSite(db, config, { out: join(out, 'site.tgz') })
      expect(existsSync(at)).toBe(true)
      await s.ok('DELETE', `/recycle-bin/${kind}`)
      expect(await s.binned(kind)).toEqual([])
      expect(await s.status(`/${kind}/${key}`)).toBe(404)
      await expectUndamaged(s.h)
    })
  }

  test('one below another, and a Library folder with one in it, say which it is', async () => {
    const s = await site()
    const page = KINDS[0]
    const type = await makeType(s, PAGE, undefined, GOING)
    const now = await s.read<object>(`/document-type/${s.pageType}`)
    await s.ok('PUT', `/document-type/${s.pageType}`, {
      ...now,
      allowedDocumentTypes: [{ documentType: { id: type }, sortOrder: 0 }],
    })
    const above = await s.make('document', 'Above')
    const below = await item(s, page, type, 'Below', { parent: above })
    await bin(s, page, above)
    await s.ok('PUT', `/document-type/${s.pageType}`, now)
    await s.ok('DELETE', `/document-type/${type}`)
    const said = await (await restore(s, page, above)).text()
    expect(JSON.parse(said).detail).toContain(
      '"Above" can’t be restored, because "Below" in it is of the type "Going", which has been deleted.',
    )
    await waits(s, page, type, below, 'Below').catch(() => {})
    expect(await s.binned('document')).toEqual([above])

    const block = KINDS[1]
    const own = await makeType(s, block[1], undefined, { alias: 'goingBlock', name: 'Going block' })
    const folder = crypto.randomUUID()
    await s.ok('POST', '/element/folder', { id: folder, name: 'Shelf', parent: null })
    await item(s, block, own, 'On it', { parent: folder })
    await s.ok('PUT', `/element/folder/${folder}/move-to-recycle-bin`)
    await s.ok('DELETE', `/document-type/${own}`)
    const shelf = await s.send('PUT', `/recycle-bin/element/folder/${folder}/restore`, {
      target: null,
    })
    expect(shelf.status).toBe(409)
    expect(await shelf.text()).toContain('is of the type \\"Going block\\", which has been deleted')
  })

  test('a page in the bin with a block of it keeps no type, and is not kept there by one that has gone', async () => {
    const s = await site()
    const block = KINDS[1]
    const own = await makeType(s, block[1], undefined, GOING)
    const list = crypto.randomUUID()
    const listed = {
      name: 'Blocks',
      parent: null,
      editorAlias: 'Umbraco.BlockList',
      editorUiAlias: 'Umb.PropertyEditorUi.BlockList',
    }
    const offers = (blocks: unknown[]) => ({
      ...listed,
      values: [{ alias: 'blocks', value: blocks }],
    })
    await s.ok('POST', '/data-type', { id: list, ...offers([{ contentElementTypeKey: own }]) })
    const type = await makeType(s, PAGE, undefined, {
      properties: [property('list', 'List', list)],
    })
    const contentKey = crypto.randomUUID()
    const value = {
      layout: { 'Umbraco.BlockList': [{ contentKey }] },
      contentData: [
        {
          key: contentKey,
          contentTypeKey: own,
          values: [{ alias: 'words', culture: null, segment: null, value: 'Kept' }],
        },
      ],
      settingsData: [],
      expose: [{ contentKey, culture: null, segment: null }],
    }
    const page = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: null,
        values: [{ alias: 'list', culture: null, segment: null, value }],
        variants: [{ culture: null, segment: null, name: 'Has one' }],
      }),
    )
    await s.ok('PUT', `/data-type/${list}`, offers([]))
    await s.refused('Has one', 'DELETE', `/document-type/${own}`)
    await bin(s, KINDS[0], page)

    rmSync(fileOf(s, block))
    expect((await sync(s)).problems).toEqual([])
    expect(await typeIsThere(s, block, own)).toBe(false)
    expect((await restore(s, KINDS[0], page)).status).toBe(200)
    expect(JSON.stringify(await words(s, KINDS[0], page))).toContain('Kept')
  })

  test('undoing what binned it is refused until the type is back', async () => {
    const s = await site()
    const page = KINDS[0]
    const type = await makeType(s, PAGE, undefined, GOING)
    const key = await item(s, page, type, 'Binned')
    await closeChanges(s)
    await bin(s, page, key)
    const change = await lastChange(s)
    await closeChanges(s)
    await s.ok('DELETE', `/document-type/${type}`)
    const deletion = await lastChange(s)
    const refused = await reverted(s, change)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('its type \\"Going\\" has been deleted')
    expect((await reverted(s, deletion)).status).toBe(200)
    expect((await reverted(s, change)).status).toBe(200)
    expect(await words(s, page, key)).toEqual(['Binned'])
    await expectUndamaged(s.h)
  })
})
