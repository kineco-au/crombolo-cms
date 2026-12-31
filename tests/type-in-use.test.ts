/**
 * Story 972: a type something is built from is not deleted from under it, whoever asks and from
 * where: refused with what uses it, by name.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { exportSchemaSet, loadSchemaDirectory } from '@crombolo/schema'
import { syncSchemaDirectory, typeUses, usesSaid, usesTold } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { resumed, V1 } from './support/harness.ts'
import { localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { secondServer } from './support/second-server.ts'
import { makeType, PAGE, property, type TypeKind } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(300_000)

const BLOCK: TypeKind = { ...PAGE, element: true }
const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const MEMBER: TypeKind = {
  ...PAGE,
  path: 'member-type',
  ref: 'memberType',
  allowed: 'allowedMemberTypes',
}
const LIST = 'Umbraco.BlockList'

let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
})
afterAll(() => s.close())

const nameOf = async (of: TypeKind, key: string, workspace?: string) =>
  (await s.read<{ name: string }>(`/${of.path}/${key}`, workspace)).name
const composedOf = (of: TypeKind, key: string) => ({
  compositions: [{ [of.ref]: { id: key }, compositionType: 'Composition' }],
})
const problems = () =>
  loadSchemaDirectory(join(s.root, 'schema'), { componentsDir: join(s.root, 'components') })
    .problems

const ITEM = { 'document-type': 'document', 'media-type': 'media', 'member-type': 'member' }
/** An item with a text in a field of what its type is composed of. */
const itemOf = async (of: TypeKind, type: string, alias: string, value: unknown) => {
  const name = s.fresh('Uses it')
  const key = s.keyOf(
    await s.ok('POST', `/${ITEM[of.path]}`, {
      [of.ref]: { id: type },
      parent: null,
      values: [{ alias, culture: null, segment: null, value }],
      variants: [{ culture: null, segment: null, name }],
      ...(of.path === 'member-type'
        ? {
            email: `${crypto.randomUUID()}@example.test`,
            username: crypto.randomUUID(),
            password: 'a-long-enough-password-1',
            isApproved: true,
            groups: [],
          }
        : {}),
    }),
  )
  return { key, name }
}
const storedIn = async (of: TypeKind, item: string, alias: string) =>
  (
    await s.read<{ values: Array<{ alias: string; value: unknown }> }>(`/${ITEM[of.path]}/${item}`)
  ).values.find((v) => v.alias === alias)?.value

/** A data type listing a block type, a page type with it, and a page with one of the blocks. */
async function withBlocks(block: string) {
  const list = crypto.randomUUID()
  const listName = s.fresh('Blocks')
  await s.ok('POST', '/data-type', {
    id: list,
    name: listName,
    parent: null,
    editorAlias: LIST,
    editorUiAlias: 'Umb.PropertyEditorUi.BlockList',
    values: [{ alias: 'blocks', value: [{ contentElementTypeKey: block }] }],
  })
  const type = await makeType(s, PAGE, undefined, { properties: [property('list', 'List', list)] })
  const contentKey = crypto.randomUUID()
  const page = await itemOf(PAGE, type, 'list', {
    layout: { [LIST]: [{ contentKey }] },
    contentData: [
      {
        key: contentKey,
        contentTypeKey: block,
        values: [{ alias: 'words', culture: null, segment: null, value: 'Kept' }],
      },
    ],
    settingsData: [],
    expose: [{ contentKey, culture: null, segment: null }],
  })
  return { list, listName, type, page }
}
/** Its list offers the block type no more: only the page still has one. */
const offeredNoMore = async (list: string) => {
  const now = await s.read<Record<string, unknown>>(`/data-type/${list}`)
  await s.ok('PUT', `/data-type/${list}`, { ...now, values: [{ alias: 'blocks', value: [] }] })
}

describe(`a type others are composed of (${dialectUnderTest})`, () => {
  for (const [what, of] of Object.entries({
    page: PAGE,
    block: BLOCK,
    media: MEDIA,
    member: MEMBER,
  }))
    test(`of a ${what} type, is refused by name, and the text stays`, async () => {
      const shared = await makeType(s, of)
      const user = await makeType(s, of, undefined, { ...composedOf(of, shared), properties: [] })
      const item = what === 'block' ? undefined : await itemOf(of, user, 'words', 'Kept')
      await s.refused(await nameOf(of, user), 'DELETE', `/${of.path}/${shared}`)
      expect(await s.status(`/${of.path}/${shared}`)).toBe(200)
      if (item) expect(await storedIn(of, item.key, 'words')).toBe('Kept')
      expect(problems()).toEqual([])
    })

  test('in a workspace, and in Main where only a workspace’s type is', async () => {
    aboutMain('1119')
    const shared = await makeType(s, PAGE)
    const here = await s.opened(s.fresh('Composing'))
    const user = await makeType(s, PAGE, here, { ...composedOf(PAGE, shared), properties: [] })
    const name = await nameOf(PAGE, user, here)
    await s.refused(name, 'DELETE', `/document-type/${shared}`, undefined, here)
    await s.refused(name, 'DELETE', `/document-type/${shared}`)
    expect(await s.status(`/document-type/${shared}`)).toBe(200)
  })

  test('is deleted once nothing is', async () => {
    const shared = await makeType(s, PAGE)
    const user = await makeType(s, PAGE, undefined, { ...composedOf(PAGE, shared), properties: [] })
    await s.ok('DELETE', `/document-type/${user}`)
    await s.ok('DELETE', `/document-type/${shared}`)
  })
})

describe(`a type named by another's definition (${dialectUnderTest})`, () => {
  test('as one allowed beneath it, is refused by name, and the site’s files still load', async () => {
    const child = await makeType(s, PAGE)
    const parent = await makeType(s, PAGE, undefined, {
      allowedDocumentTypes: [{ documentType: { id: child }, sortOrder: 0 }],
    })
    const response = await s.send('DELETE', `/document-type/${child}`)
    expect(problems()).toEqual([])
    expect(response.status).toBe(409)
    expect(await response.text()).toContain(await nameOf(PAGE, parent))
  })

  test('as a block it offers, is refused by name, and the site’s files still load', async () => {
    const block = await makeType(s, BLOCK)
    const { listName, page } = await withBlocks(block)
    await s.ok('DELETE', `/document/${page.key}`)
    const response = await s.send('DELETE', `/document-type/${block}`)
    expect(problems()).toEqual([])
    expect(response.status).toBe(409)
    expect(await response.text()).toContain(listName)
  })

  test('as one allowed beneath itself, is deleted', async () => {
    const key = await makeType(s, PAGE)
    const now = await s.read<Record<string, unknown>>(`/document-type/${key}`)
    const allowedDocumentTypes = [{ documentType: { id: key }, sortOrder: 0 }]
    await s.ok('PUT', `/document-type/${key}`, { ...now, allowedDocumentTypes })
    await s.ok('DELETE', `/document-type/${key}`)
  })
})

describe(`a block type pages have blocks of (${dialectUnderTest})`, () => {
  test('is refused, naming the page, in Main and in a workspace', async () => {
    const block = await makeType(s, BLOCK)
    const { list, page } = await withBlocks(block)
    await offeredNoMore(list)
    const here = await s.opened()
    for (const workspace of [undefined, here])
      await s.refused(page.name, 'DELETE', `/document-type/${block}`, undefined, workspace)
    await s.ok('DELETE', `/document/${page.key}`)
    await s.ok('DELETE', `/document-type/${block}`)
  })

  test('where only the published version still has one', async () => {
    aboutMain('1119')
    const block = await makeType(s, BLOCK)
    const { list, page } = await withBlocks(block)
    await s.ok('PUT', `/document/${page.key}/publish`, { publishSchedules: [{ culture: null }] })
    const now = await s.read<Record<string, unknown>>(`/document/${page.key}`)
    await s.ok('PUT', `/document/${page.key}`, { ...now, values: [] })
    await offeredNoMore(list)
    await s.refused(page.name, 'DELETE', `/document-type/${block}`)
    await s.ok('PUT', `/document/${page.key}/publish`, { publishSchedules: [{ culture: null }] })
    await s.ok('DELETE', `/document-type/${block}`)
  })
})

describe(`what someone may not open (${dialectUnderTest})`, () => {
  test('is only said to be there: neither its name nor how many', async () => {
    const block = await makeType(s, BLOCK)
    const { list, page } = await withBlocks(block)
    await offeredNoMore(list)
    const shared = await makeType(s, PAGE)
    const here = await s.opened(s.fresh('Kept to a few'))
    const user = await makeType(s, PAGE, here, { ...composedOf(PAGE, shared), properties: [] })
    const set = await exportSchemaSet(s.db, '1.0.0')
    const told = async (key: string, person = someone({ sections: ['settings'] })) => {
      const { alias } = await s.read<{ alias: string }>(`/document-type/${key}`)
      return usesTold(s.db, person, await typeUses(s.db, { key, alias, kind: 'document' }, set))
    }
    const only = 'Something you may not open uses it. Change or delete what uses it first.'
    expect(await told(block)).toBe(only)
    expect(await told(block, someone())).toContain(`"${page.name}" has blocks of it`)
    expect(await told(shared)).toBe(only)
    const { id } = (await s.h.json<{ id: string }>(`${V1}/user/current`)) as { id: string }
    expect(await told(shared, { ...someone({ id }), isAdmin: true })).toContain(
      `"${await nameOf(PAGE, user, here)}" in the workspace`,
    )
  })

  test('and of many, a few are named and the rest counted', () => {
    const uses = Array.from({ length: 8 }, (_, i) => ({
      how: 'made' as const,
      name: `P${i}`,
      item: i,
    }))
    expect(usesSaid(uses)).toBe(
      '"P0", "P1", "P2", "P3", "P4" and 3 more are made of it. Change or delete what uses it first.',
    )
  })
})

/** Last on this site: its files are given a later version than the server runs. */
describe(`the name of a block type pages have blocks of (${dialectUnderTest})`, () => {
  test('is kept from another once it is taken out of the files', async () => {
    aboutMain('1119')
    const block = await makeType(s, BLOCK)
    const { alias } = await s.read<{ alias: string }>(`/document-type/${block}`)
    const { list, page } = await withBlocks(block)
    await offeredNoMore(list)
    rmSync(join(s.root, 'components', 'content-types', `${alias}.type.ts`))
    const settings = join(s.root, 'schema', 'schema.ts')
    const text = readFileSync(settings, 'utf8')
    const major = Number(/version: '(\d+)\./.exec(text)?.[1])
    writeFileSync(settings, text.replace(/version: '[^']+'/, `version: '${major + 1}.0.0'`))
    const { config } = s.h.server
    const node = { nodeId: config.nodeId, revision: config.schemaRevision }
    const forced = await syncSchemaDirectory(s.db, config, node, { forceRetireTypes: true })
    expect(forced.action).toBe('applied')
    const body = { alias, name: s.fresh('Another') }
    // The server running is behind now, and may not write until it is restarted (stories 1001, 1109).
    await expect(makeType(s, PAGE, undefined, body)).rejects.toThrow('has to be restarted to take')
    const deployed = await secondServer(s.h.server, {
      siteDir: s.root,
      schemaDir: config.schemaDir,
      componentsDir: config.componentsDir,
      componentsCacheDir: join(s.root, '.cache', 'deployed'),
      mediaDir: config.mediaDir,
    })
    const there = resumed(deployed, s.h.cookie())
    const newer: OperationsSite = {
      ...s,
      ok: async (method, path, sent) => {
        const response = await there.call(`${V1}${path}`, {
          method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(sent),
        })
        if (!response.ok) throw new Error(await response.text())
        return response
      },
    }
    await expect(makeType(newer, PAGE, undefined, body)).rejects.toThrow('already in use')
    const held = await new ContentTypeRepository(s.db).retiredByAlias(alias)
    expect(held).toMatchObject({ key: block, used: true })
    // Made again as what it was, it is that type, and the page's block with it.
    const again = await makeType(newer, BLOCK, undefined, body)
    expect(again).toBe(block)
    expect(JSON.stringify(await storedIn(PAGE, page.key, 'list'))).toContain('Kept')
    await deployed.close()
  })
})

test('the command line gives the answer the back office does', async () => {
  const folder = localSite('type-in-use')
  const site = await operationsSite({ folder })
  try {
    const shared = await makeType(site, PAGE)
    const { alias } = await site.read<{ alias: string }>(`/document-type/${shared}`)
    const user = await makeType(site, PAGE, undefined, {
      ...composedOf(PAGE, shared),
      properties: [],
    })
    const { name } = await site.read<{ name: string }>(`/document-type/${user}`)
    const answer = await site.send('DELETE', `/document-type/${shared}`)
    const { detail } = (await answer.json()) as { detail: string }
    expect(detail).toContain(name)
    const refused = cliLive(folder, ['types', 'remove', alias, '-o', 'json'])
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).toContain(JSON.stringify(detail).slice(1, -1))
    // Retiring keeps items, and never what a type is composed of.
    expect(cliLive(folder, ['types', 'remove', alias, '--retire']).code).not.toBe(0)
  } finally {
    await site.close()
  }
})
