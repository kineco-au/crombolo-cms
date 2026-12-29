/** Story 1026: a type renamed in a workspace is published with its items, and a move is somebody's change. */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { changesOf, closeChanges, reverted } from './support/operation-site.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { makeType, PAGE, property, type TypeKind } from './support/workspace-definition-tries.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

const TREE = `${BACKOFFICE}/crombolo/api/types`
const ELEMENT: TypeKind = { ...PAGE, element: true }
const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const KINDS = [
  ['page', PAGE, 'document'],
  ['block', ELEMENT, 'element'],
  ['media', MEDIA, 'media'],
] as const

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const s of sites.splice(0)) await s.close().catch(() => {})
})
const site = async () => {
  const s = await operationsSite()
  sites.push(s)
  return s
}
type Model = Record<string, unknown> & { alias: string; name: string }

const item = async (
  s: OperationsSite,
  of: TypeKind,
  kind: string,
  type: string,
  name: string,
  workspace?: string,
) =>
  s.keyOf(
    await s.ok(
      'POST',
      `/${kind}`,
      {
        [of.ref]: { id: type },
        parent: null,
        values: [{ alias: 'words', culture: null, segment: null, value: name }],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    ),
  )
const words = async (s: OperationsSite, kind: string, key: string, workspace?: string) =>
  (
    await s.read<{ values: Array<{ alias: string; value: unknown }> }>(`/${kind}/${key}`, workspace)
  ).values.map((v) => `${v.alias}: ${v.value}`)
const lastChange = async (s: OperationsSite) => (await changesOf(s))[0] as string

describe(`renamed in a workspace and published (${dialectUnderTest}, story 1026)`, () => {
  for (const [what, of, kind] of KINDS)
    test(`a ${what} type, with items in Main, in the workspace and in the bin, and undone`, async () => {
      const s = await site()
      const type = await makeType(s, of, undefined, { alias: 'early', name: 'Early' })
      const inMain = await item(s, of, kind, type, 'In Main')
      const binned = await item(s, of, kind, type, 'In the bin')
      await s.ok('PUT', `/${kind}/${binned}/move-to-recycle-bin`)
      await closeChanges(s)
      const here = await s.opened()
      const now = await s.read<Model>(`/${of.path}/${type}`, here)
      await s.ok('PUT', `/${of.path}/${type}`, { ...now, alias: 'later', name: 'Later' }, here)
      const there = await item(s, of, kind, type, 'There', here)
      await s.publish(here, ['type-renamed:early'])
      expect(await s.read<Model>(`/${of.path}/${type}`)).toMatchObject({ alias: 'later' })
      for (const [key, name] of [
        [inMain, 'In Main'],
        [there, 'There'],
        [binned, 'In the bin'],
      ] as const)
        expect(await words(s, kind, key)).toEqual([`words: ${name}`])
      await expectUndamaged(s.h)

      const back = await reverted(s, await lastChange(s))
      expect(back.status, await back.clone().text()).toBe(200)
      expect(await s.read<Model>(`/${of.path}/${type}`)).toMatchObject({ alias: 'early' })
      expect(await words(s, kind, inMain)).toEqual(['words: In Main'])
      expect(await words(s, kind, binned)).toEqual(['words: In the bin'])
      await expectUndamaged(s.h)
    })

  test('a data type, with a type and pages that use it, and undone', async () => {
    const s = await site()
    const made = (name: string) => ({
      name,
      editorAlias: 'Umbraco.TextBox',
      editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
      values: [],
    })
    const data = s.keyOf(await s.ok('POST', '/data-type', made('Early words')))
    const type = await makeType(s, PAGE, undefined, {
      alias: 'early',
      name: 'Early',
      properties: [property('words', 'Words', data)],
    })
    const page = await item(s, PAGE, 'document', type, 'In Main')
    await closeChanges(s)
    const here = await s.opened()
    const now = await s.read<Model>(`/data-type/${data}`, here)
    await s.ok('PUT', `/data-type/${data}`, { ...now, name: 'Later words' }, here)
    const there = await item(s, PAGE, 'document', type, 'There', here)
    await s.publish(here)
    expect((await s.read<Model>(`/data-type/${data}`)).name).toBe('Later words')
    expect(await words(s, 'document', page)).toEqual(['words: In Main'])
    expect(await words(s, 'document', there)).toEqual(['words: There'])
    const back = await reverted(s, await lastChange(s))
    expect(back.status, await back.clone().text()).toBe(200)
    expect((await s.read<Model>(`/data-type/${data}`)).name).toBe('Early words')
    expect(await words(s, 'document', page)).toEqual(['words: In Main'])
    await expectUndamaged(s.h)
  })
})

const FOLDERS = [
  ['page', 'document-type', 'components/content-types', { kind: 'pages' }],
  ['media', 'media-type', 'components/media-types', { kind: 'media', of: 'media' }],
  ['member', 'member-type', 'schema/member-types', { kind: 'member', of: 'member' }],
  ['data', 'data-type', 'components/data-types', { kind: 'data', of: 'data' }],
] as const

const definition = async (s: OperationsSite, path: string) =>
  s.keyOf(
    await s.ok(
      'POST',
      `/${path}`,
      path === 'data-type'
        ? {
            name: 'Moved',
            editorAlias: 'Umbraco.TextBox',
            editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
            values: [],
          }
        : {
            alias: 'moved',
            name: 'Moved',
            icon: 'icon-document',
            properties: [property('words', 'Words')],
            containers: [],
            compositions: [],
          },
    ),
  )
const folder = async (s: OperationsSite, path: string, name: string) =>
  s.keyOf(await s.ok('POST', `/${path}/folder`, { name, parent: null }))

describe(`moved through the Management API (${dialectUnderTest}, story 1026)`, () => {
  for (const [what, path, dir] of FOLDERS)
    test(`a ${what} type and a folder of them: whose change it is, and undone`, async () => {
      const s = await site()
      const file = (at: string) => existsSync(join(s.h.server.config.siteDir, dir, at))
      const key = await definition(s, path)
      const [shop, other] = [await folder(s, path, 'Shop'), await folder(s, path, 'Other')]
      const steps: Array<[string, string, unknown, string, string]> = [
        [
          `/${path}/${key}/move`,
          'moved.type.ts',
          { target: { id: shop } },
          'Shop/moved.type.ts',
          'a type moved',
        ],
        [
          `/${path}/folder/${shop}`,
          'Shop/moved.type.ts',
          { name: 'Store' },
          'Store/moved.type.ts',
          'a folder renamed',
        ],
        [
          `/${path}/folder/${shop}/move`,
          'Store/moved.type.ts',
          { target: { id: other } },
          'Other/Store/moved.type.ts',
          'a folder moved',
        ],
      ]
      for (const [address, from, body, to, says] of steps) {
        await closeChanges(s)
        const had = await changesOf(s)
        await s.ok('PUT', address, body)
        expect(file(to), says).toBe(true)
        const [change, ...more] = (await changesOf(s)).filter((c) => !had.includes(c))
        expect([says, change !== undefined, more]).toEqual([says, true, []])
        await closeChanges(s)
        const back = await reverted(s, change as string)
        expect(back.status, await back.clone().text()).toBe(200)
        expect([says, file(from), file(to)]).toEqual([says, true, false])
        await closeChanges(s)
        await s.ok('PUT', address, body)
      }
    })
})

describe(`a folder leaves nothing behind (${dialectUnderTest}, story 1026)`, () => {
  for (const [what, path, , kind] of FOLDERS)
    test(`renamed and moved in Settings, with a ${what} type in a folder in it`, async () => {
      const s = await site()
      await definition(s, path)
      const act = (method: string, action: string, body: object) =>
        s.ok(method, `${TREE}/${action}`, { ...kind, ...body })
      await act('POST', 'tree-move', { alias: 'moved', folder: 'Shop/Inside' })
      const folders = async () =>
        (
          await s.db.query<{ text: string; parent: string | null }>(
            `SELECT n.text AS text, p.text AS parent FROM node n
             LEFT JOIN node p ON p.id = n.parent_id
             WHERE n.text IN ('Shop', 'Inside', 'Store', 'Other', 'Empty')`,
          )
        )
          .map((row) => `${row.parent ?? ''}/${row.text}`)
          .sort()
      const top = (await folders()).find((one) => one.endsWith('/Shop'))?.replace('/Shop', '')
      const under = (...names: string[]) =>
        names.map((n) => (n.includes('/') ? n : `${top}/${n}`)).sort()
      expect(await folders()).toEqual(under('Shop', 'Shop/Inside'))
      await closeChanges(s)
      await act('POST', 'tree-folders', { path: 'Shop/Empty' })
      await act('PUT', 'tree-folders', { from: 'Shop', to: 'Store' })
      const renamed = (await folders()).filter((one) => !one.endsWith('/Empty'))
      expect(renamed).toEqual(under('Store', 'Store/Inside'))
      await act('PUT', 'tree-folders', { from: 'Store', to: 'Other/Store' })
      const moved = (await folders()).filter((one) => !one.endsWith('/Empty'))
      expect(moved).toEqual(under('Other', 'Other/Store', 'Store/Inside'))
      await closeChanges(s)
      const back = await reverted(s, await lastChange(s))
      expect(back.status, await back.clone().text()).toBe(200)
      if (path === 'member-type') return
      await closeChanges(s)
      const before = await folders()
      const here = await s.opened()
      const at = 'Shop'
      expect(before).toEqual(expect.arrayContaining(under('Shop', 'Shop/Inside')))
      await s.ok('PUT', `${TREE}/tree-folders`, { ...kind, from: at, to: 'Renamed' }, here)
      expect(await folders()).toEqual(before)
      await s.publish(here)
      expect((await folders()).filter((one) => one.includes(at))).toEqual([])
      const undone = await reverted(s, await lastChange(s))
      expect(undone.status, await undone.clone().text()).toBe(200)
      expect(await folders()).toEqual(before)
    })
})

describe(`a type deleted with its items (${dialectUnderTest}, story 1026)`, () => {
  /** Items of a type that is gone, of Main's. */
  const typeless = async (s: OperationsSite) =>
    Number(
      (
        await s.db.query<{ n: number }>(
          `SELECT count(*) AS n FROM node n JOIN content c ON c.node_id = n.id
           JOIN content_type ct ON ct.node_id = c.content_type_id
           WHERE n.workspace_id IS NULL AND ct.retired_at IS NOT NULL`,
        )
      )[0]?.n,
    )
  const publish = (s: OperationsSite, here: string, accept: readonly string[] = ACCEPT) =>
    s.send('POST', `${WORKSPACES}/${here}/publish`, { accept })

  for (const [what, of, kind] of KINDS)
    test(`${what}: binned there with one made there, deleted for good with it, and undone`, async () => {
      const s = await site()
      const type = await makeType(s, of, undefined, { alias: 'going', name: 'Going' })
      const key = await item(s, of, kind, type, 'Binned')
      const here = await s.opened()
      const made = await item(s, of, kind, type, 'Made and binned', here)
      for (const one of [key, made])
        await s.ok('PUT', `/${kind}/${one}/move-to-recycle-bin`, undefined, here)
      await s.ok('DELETE', `/${of.path}/${type}`, undefined, here)
      const asked = await (await publish(s, here, [])).text()
      expect(asked).toContain('\\"Binned\\" is deleted for good, as its type is deleted')
      const answer = await publish(s, here)
      expect(answer.status, await answer.clone().text()).toBe(200)
      expect(await typeless(s)).toBe(0)
      expect(await s.status(`/${kind}/${key}`)).toBe(404)
      expect(await s.binned(kind)).toEqual([])
      await expectUndamaged(s.h)

      const back = await reverted(s, await lastChange(s))
      expect(back.status, await back.clone().text()).toBe(200)
      expect(await words(s, kind, key)).toEqual(['words: Binned'])
      expect(await s.status(`/${of.path}/${type}`)).toBe(200)
      expect(await typeless(s)).toBe(0)
      await expectUndamaged(s.h)
    })

  test('one below a page of another type goes, and that page is in the bin', async () => {
    const s = await site()
    const type = await makeType(s, PAGE, undefined, { alias: 'going', name: 'Going' })
    const page = await s.read<Model>(`/document-type/${s.pageType}`)
    await s.ok('PUT', `/document-type/${s.pageType}`, {
      ...page,
      allowedDocumentTypes: [{ documentType: { id: type }, sortOrder: 0 }],
    })
    const above = await s.make('document', 'Above')
    const below = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: { id: above },
        values: [{ alias: 'words', culture: null, segment: null, value: 'Below' }],
        variants: [{ culture: null, segment: null, name: 'Below' }],
      }),
    )
    await closeChanges(s)
    const here = await s.opened()
    await s.ok('PUT', `/document/${above}/move-to-recycle-bin`, undefined, here)
    const now = await s.read<Model>(`/document-type/${s.pageType}`, here)
    await s.ok('PUT', `/document-type/${s.pageType}`, { ...now, allowedDocumentTypes: [] }, here)
    await s.ok('DELETE', `/document-type/${type}`, undefined, here)
    const answer = await publish(s, here)
    expect(answer.status, await answer.clone().text()).toBe(200)
    expect(await typeless(s)).toBe(0)
    expect(await s.binned('document')).toEqual([above])
    const back = await reverted(s, await lastChange(s))
    expect(back.status, await back.clone().text()).toBe(200)
    expect(await words(s, 'document', below)).toEqual(['words: Below'])
    await expectUndamaged(s.h)
  })

  test('one moved out of what is binned stays, so the publish is refused naming it', async () => {
    const s = await site()
    const type = await makeType(s, PAGE, undefined, { alias: 'going', name: 'Going' })
    const now = await s.read<Model>(`/document-type/${type}`)
    await s.ok('PUT', `/document-type/${type}`, {
      ...now,
      allowedDocumentTypes: [{ documentType: { id: type }, sortOrder: 0 }],
    })
    const above = await item(s, PAGE, 'document', type, 'Above')
    const out = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: { id: above },
        values: [],
        variants: [{ culture: null, segment: null, name: 'Moved out' }],
      }),
    )
    const here = await s.opened()
    await s.ok('PUT', `/document/${out}/move`, { target: null }, here)
    await s.ok('PUT', `/document/${above}/move-to-recycle-bin`, undefined, here)
    const gone = await s.send('DELETE', `/document-type/${type}`, undefined, here)
    const answer = gone.ok ? await publish(s, here) : gone
    expect(answer.status).toBe(409)
    expect(await answer.text()).toContain('Moved out')
    expect(await typeless(s)).toBe(0)
  })
})
