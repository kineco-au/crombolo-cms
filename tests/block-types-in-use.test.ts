/** Story 1063: a type that is only used in blocks is kept, as one with items of its own is. */

import { afterEach, describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ExtensionItemRepository } from '@crombolo/data'
import type { SyncOptions, SyncReport } from '@crombolo/schema'
import { checkSchemaDirectory, sweepExtensionTypes, syncSchemaDirectory } from '@crombolo/server'
import { typeKeptTold } from '../packages/server/src/openable.ts'
import { aboutMain } from './support/about-main.ts'
import { someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { changesOf, closeChanges, reverted } from './support/operation-site.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { makeType, PAGE, property, type TypeKind } from './support/workspace-definition-tries.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

const BLOCK: TypeKind = { ...PAGE, element: true }
const GOING = { alias: 'going', name: 'Going' }

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const s of sites.splice(0)) await s.close().catch(() => {})
})

interface At {
  s: OperationsSite
  going: string
  /** A block editor that offers it, and the page and Library types with a field of that. */
  list: string
  page: string
  shelf: string
}
const offers = (keys: string[]) => ({
  name: 'Blocks',
  parent: null,
  editorAlias: 'Umbraco.BlockList',
  editorUiAlias: 'Umb.PropertyEditorUi.BlockList',
  values: [
    { alias: 'blocks', value: keys.map((contentElementTypeKey) => ({ contentElementTypeKey })) },
  ],
})
async function site(development = false): Promise<At> {
  // Nothing but `removed` reads the files again.
  const s = await operationsSite({ config: { development } })
  sites.push(s)
  const going = await makeType(s, BLOCK, undefined, GOING)
  const list = crypto.randomUUID()
  await s.ok('POST', '/data-type', { id: list, ...offers([going]) })
  const properties = () => [property('list', 'List', list)]
  const page = await makeType(s, PAGE, undefined, { properties: properties() })
  const shelf = await makeType(s, BLOCK, undefined, { properties: properties() })
  await s.ok('PUT', `/data-type/${list}`, offers([going, shelf]))
  return { s, going, list, page, shelf }
}
const blocks = (type: string, values: unknown[]) => {
  const contentKey = crypto.randomUUID()
  return {
    layout: { 'Umbraco.BlockList': [{ contentKey }] },
    contentData: [{ key: contentKey, contentTypeKey: type, values }],
    settingsData: [],
    expose: [{ contentKey, culture: null, segment: null }],
  }
}
const words = [{ alias: 'words', culture: null, segment: null, value: 'Kept' }]
const values = (value: unknown) => [{ alias: 'list', culture: null, segment: null, value }]
const make = async (
  { s, page, shelf }: At,
  name: string,
  value: unknown,
  { kind = 'document', workspace }: { kind?: 'document' | 'element'; workspace?: string } = {},
) =>
  s.keyOf(
    await s.ok(
      'POST',
      `/${kind}`,
      {
        documentType: { id: kind === 'document' ? page : shelf },
        parent: null,
        values: values(value),
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    ),
  )
const publishPage = (s: OperationsSite, key: string) =>
  s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
const put = async (s: OperationsSite, key: string, value: unknown, workspace?: string) =>
  s.ok(
    'PUT',
    `/document/${key}`,
    { ...(await s.read<object>(`/document/${key}`, workspace)), values: values(value) },
    workspace,
  )
const offersNone = ({ s, list, shelf }: At, workspace?: string) =>
  s.ok('PUT', `/data-type/${list}`, offers([shelf]), workspace)

/** What `crombolo types sync` and a start do once the type's file is gone. */
async function removed(
  { s }: At,
  options: Partial<SyncOptions> = {},
): Promise<{ report: SyncReport; check: string[] }> {
  const at = join(s.root, 'components', 'content-types')
  for (const name of readdirSync(at, { recursive: true }).map(String))
    if (name.endsWith('going.type.ts')) rmSync(join(at, name))
  const file = join(s.root, 'schema', 'schema.ts')
  const text = readFileSync(file, 'utf8')
  const major = Number(/version: '(\d+)\./.exec(text)?.[1])
  writeFileSync(file, text.replace(/version: '[^']+'/, `version: '${major + 1}.0.0'`))
  const { config, db, schema } = s.h.server
  const node = { nodeId: config.nodeId, revision: config.schemaRevision, state: schema.nodeState }
  const { findings } = await checkSchemaDirectory(db, config, node)
  const report = await syncSchemaDirectory(db, config, node, options)
  return { report, check: findings.map(({ code, message }) => `${code}: ${message}`) }
}
const isThere = async ({ s, going }: At) =>
  JSON.stringify(await s.read('/tree/document-type/root?skip=0&take=500')).includes(going)

/** The files without the type are refused by name, the check says so first, and it is still there. */
async function kept(at: At, ...names: string[]) {
  const { report, check } = await removed(at)
  expect(report.action, report.reason).toBe('refused')
  for (const name of names) expect(report.reason).toContain(`"${name}"`)
  expect(report.reason).toContain('--force-retire-types')
  expect(check.join('\n')).toMatch(/type-removed-with-content: .*"going" was removed/)
  expect(await isThere(at)).toBe(true)
}

describe(`a sync of files without a type that blocks use (${dialectUnderTest})`, () => {
  test('is refused naming the page that has one, live, and forced it goes and is back with its blocks', async () => {
    const at = await site()
    const { s } = at
    const key = await make(at, 'Live one', blocks(at.going, words))
    await publishPage(s, key)
    await offersNone(at)
    await kept(at, 'Live one')
    const { report } = await removed(at, { forceRetireTypes: true })
    expect(report.action, report.reason).toBe('applied')
    expect(await isThere(at)).toBe(false)
    expect(JSON.stringify(await s.read(`/document/${key}`))).toContain('Kept')
    await makeType(s, BLOCK, undefined, GOING)
    expect(await isThere(at)).toBe(true)
    await s.ok('PUT', `/data-type/${at.list}`, offers([at.going, at.shelf]))
    await expectUndamaged(s.h)
  })

  test('counts what is live though its draft has none, and not what only an old version has', async () => {
    aboutMain('1123')
    const at = await site()
    const { s } = at
    const key = await make(at, 'Live still', blocks(at.going, words))
    await publishPage(s, key)
    await put(s, key, null)
    await offersNone(at)
    await kept(at, 'Live still')
    await publishPage(s, key)
    expect((await removed(at)).report.action).toBe('applied')
  })

  test('counts an open workspace’s, a Library item’s and one inside another block', async () => {
    const at = await site()
    const { s } = at
    await make(at, 'On the shelf', blocks(at.going, words), { kind: 'element' })
    await make(at, 'Nested', blocks(at.shelf, values(blocks(at.going, words))))
    const here = await s.opened()
    await make(at, 'Only there', blocks(at.going, words), { workspace: here })
    await offersNone(at)
    await kept(at, 'On the shelf', 'Nested', 'Only there')
  })
})

test(`a type an extension left stays while a page has blocks of it, and holds up no other (${dialectUnderTest})`, async () => {
  const at = await site(true)
  const { s } = at
  const other = await makeType(s, BLOCK, undefined, { alias: 'otherLeft', name: 'Other left' })
  const key = await make(at, 'Has theirs', blocks(at.going, words))
  await publishPage(s, key)
  await offersNone(at)
  const items = new ExtensionItemRepository(s.db)
  const left = [
    { kind: 'content-type' as const, key: at.going, alias: 'going' },
    { kind: 'content-type' as const, key: other, alias: 'otherLeft' },
  ]
  const owner = { id: 'gone-extension', name: 'Gone', packageName: 'gone-extension' }
  await items.record(owner, left, ['content-type'])
  await items.remove('gone-extension')
  expect(await sweepExtensionTypes(s.db, s.h.server.config)).toEqual(['otherLeft'])
  expect(await isThere(at)).toBe(true)
})

describe(`what no longer keeps a type (${dialectUnderTest})`, () => {
  test('a page in the recycle bin doesn’t, by a sync or *Settings*, and it comes back with its blocks kept', async () => {
    for (const settings of [false, true]) {
      const at = await site()
      const { s } = at
      const key = await make(at, 'Binned', blocks(at.going, words))
      await publishPage(s, key)
      await offersNone(at)
      await s.ok('PUT', `/document/${key}/move-to-recycle-bin`)
      if (settings) await s.ok('DELETE', `/document-type/${at.going}`)
      else {
        const { report, check } = await removed(at)
        expect(report.action, report.reason).toBe('applied')
        expect(check.join('\n')).toMatch(
          /type-removed-from-binned: .*1 item\(s\) in the recycle bin have blocks of it/,
        )
      }
      expect(await isThere(at)).toBe(false)
      await s.ok('PUT', `/recycle-bin/document/${key}/restore`, { target: null })
      expect(JSON.stringify(await s.read(`/document/${key}`))).toContain('Kept')
    }
  })

  test('a field that goes with it doesn’t, by a sync or a workspace’s publish', async () => {
    const at = await site()
    const { s } = at
    await publishPage(s, await make(at, 'Loses the field', blocks(at.going, words)))
    const here = await s.opened()
    for (const type of [at.page, at.shelf])
      await s.ok(
        'PUT',
        `/document-type/${type}`,
        { ...(await s.read<object>(`/document-type/${type}`, here)), properties: [] },
        here,
      )
    await offersNone(at, here)
    await s.ok('DELETE', `/document-type/${at.going}`, undefined, here)
    await s.publishing(here, ['property-editor-changed', 'publishes-shared-draft'])
    expect(await isThere(at)).toBe(false)
  })
})

describe(`a workspace’s publish that deletes a type blocks use (${dialectUnderTest})`, () => {
  const without = async (at: At) => {
    const here = await at.s.opened()
    await offersNone(at, here)
    await at.s.ok('DELETE', `/document-type/${at.going}`, undefined, here)
    return here
  }
  const publishing = async (s: OperationsSite, here: string) => {
    const answer = await s.send('POST', `${WORKSPACES}/${here}/publish`, {
      accept: [...ACCEPT, 'property-editor-changed', 'publishes-shared-draft'],
    })
    return `${answer.status} ${await answer.text()}`
  }

  test('is refused naming the page given one in Main since', async () => {
    const at = await site()
    const here = await without(at)
    const key = await make(at, 'Since', blocks(at.going, words))
    await publishPage(at.s, key)
    expect(await publishing(at.s, here)).toMatch(/^409 .*1 item\(s\) have blocks of it: .*Since/s)
    expect(await isThere(at)).toBe(true)
    const rows = await at.s.db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', key)
      .execute()
    const items = rows.map((row) => ({ id: Number(row.id), name: 'Since' }))
    const told = (person: ReturnType<typeof someone>) =>
      typeKeptTold(at.s.db, person, { type: 'going', items, blocks: true })
    expect(await told(someone())).toContain('"Since"')
    const closed = await told(someone({ sections: ['settings'] }))
    expect(closed).toContain('1 item(s) have blocks of it: 1 item you may not open')
    expect(closed).not.toContain('Since')
  })

  test('an undo that takes out a type a page has blocks of since is refused naming it', async () => {
    const s = await operationsSite()
    sites.push(s)
    const here = await s.opened()
    const going = await makeType(s, BLOCK, here, GOING)
    expect(await publishing(s, here)).toMatch(/^200 /)
    await closeChanges(s)
    const brought = (await changesOf(s))[0] as string
    const list = crypto.randomUUID()
    await s.ok('POST', '/data-type', { id: list, ...offers([going]) })
    const page = await makeType(s, PAGE, undefined, {
      properties: [property('list', 'List', list)],
    })
    const at = { s, going, list, page, shelf: page }
    await make(at, 'Has one since', blocks(going, words))
    await s.ok('PUT', `/data-type/${list}`, offers([]))
    const undone = await reverted(s, brought)
    expect(`${undone.status} ${await undone.text()}`).toMatch(/^409 .*Has one since/s)
    expect(await isThere(at)).toBe(true)
  })

  test('goes ahead where it takes the blocks away itself, and undoing it brings both back', async () => {
    const at = await site()
    const { s } = at
    const key = await make(at, 'Cleared', blocks(at.going, words))
    await publishPage(s, key)
    const gone = await make(at, 'Deleted', blocks(at.going, words))
    const here = await s.opened()
    await put(s, key, null, here)
    await s.ok('DELETE', `/document/${gone}`, undefined, here)
    await offersNone(at, here)
    await s.ok('DELETE', `/document-type/${at.going}`, undefined, here)
    await closeChanges(s)
    expect(await publishing(s, here)).toMatch(/^200 /)
    expect(await isThere(at)).toBe(false)
    await closeChanges(s)
    const undone = await reverted(s, (await changesOf(s))[0] as string)
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await isThere(at)).toBe(true)
    expect(JSON.stringify(await s.read(`/document/${key}`))).toContain('Kept')
    await expectUndamaged(s.h)
  })

  test('undoing one that brought the type and a page with a block of it takes both out', async () => {
    const s = await operationsSite()
    sites.push(s)
    const here = await s.opened()
    const going = await makeType(s, BLOCK, here, GOING)
    const list = crypto.randomUUID()
    await s.ok('POST', '/data-type', { id: list, ...offers([going]) }, here)
    const page = await makeType(s, PAGE, here, { properties: [property('list', 'List', list)] })
    const at = { s, going, list, page, shelf: page }
    await make(at, 'Brought', blocks(going, words), { workspace: here })
    expect(await publishing(s, here)).toMatch(/^200 /)
    expect(await isThere(at)).toBe(true)
    await closeChanges(s)
    const undone = await reverted(s, (await changesOf(s))[0] as string)
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await isThere(at)).toBe(false)
  })
})
