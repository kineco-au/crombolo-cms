/**
 * Story 903: a type or data type that is deleted is gone, from Main and from a workspace opened
 * after: from every list, by its key and for anything new. What kept values still need is retired.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  DataTypeRepository,
  DbDate,
  ensureBuiltInDataTypes,
  NodeRepository,
} from '@crombolo/data'
import { syncSchemaDirectory } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import {
  makeData,
  makeType,
  PAGE,
  property,
  type TypeKind,
} from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const KINDS: Record<'page' | 'element' | 'media' | 'member', TypeKind> = {
  page: PAGE,
  element: { ...PAGE, element: true },
  media: { ...PAGE, path: 'media-type', ref: 'mediaType', allowed: 'allowedMediaTypes' },
  member: { ...PAGE, path: 'member-type', ref: 'memberType', allowed: 'allowedMemberTypes' },
}
type Kind = keyof typeof KINDS
type Definition = Kind | 'data'
const ITEM: Record<Kind, string> = {
  page: 'document',
  element: 'element',
  media: 'media',
  member: 'member',
}
const FOLDER: Record<Definition, string> = {
  page: 'components/content-types',
  element: 'components/content-types',
  media: 'components/media-types',
  member: 'schema/member-types',
  data: 'components/data-types',
}
/** Member types are made in Main alone. */
const IN_WORKSPACES = ['page', 'element', 'media', 'data'] as const
const EVERY = [...IN_WORKSPACES, 'member'] as const
const ACCEPT = ['type-retired', 'data-type-removed', 'property-retired']
const PAGED = 'skip=0&take=500'

let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
})
// `without` retires types by force, as `--force-retire-types` does, and their items are kept.
const forced = new Set<string>()
afterAll(() => s.close(({ kind, item }) => kind === 'type-gone' && forced.has(item.name)))

const pathOf = (what: Definition) => (what === 'data' ? 'data-type' : KINDS[what].path)
const aliasOf = (name: string) => name.toLowerCase().replaceAll(' ', '')

/** Each list and picker that has one of these, by its address. */
const lists = (what: Definition, name: string): string[] => {
  const path = pathOf(what)
  const all = [
    `/tree/${path}/root?${PAGED}`,
    `/item/${path}/search?query=${encodeURIComponent(name)}&${PAGED}`,
    `${BACKOFFICE}/crombolo/api/types`,
  ]
  if (what === 'data') all.push(`/filter/data-type?${PAGED}`)
  if (what === 'page' || what === 'media') all.push(`/${path}/allowed-at-root?${PAGED}`)
  if (what === 'element') all.push(`/document-type/allowed-in-library?${PAGED}`)
  return all
}
const listedIn = async (what: Definition, name: string, workspace?: string) => {
  const found: string[] = []
  for (const path of lists(what, name))
    if (JSON.stringify(await s.read(path, workspace)).includes(`"${name}"`)) found.push(path)
  return found
}
/** In every list that has its kind, under the key it is asked for by. */
const back = async (what: Definition, key: string, name: string) => {
  expect(await listedIn(what, name)).toEqual(lists(what, name))
  expect(await nameOf(what, key)).toBe(name)
}
const nameOf = async (what: Definition, key: string, workspace?: string) =>
  (await s.read<{ name: string }>(`/${pathOf(what)}/${key}`, workspace)).name

const itemBody = (what: Kind, type: string) => ({
  [KINDS[what].ref]: { id: type },
  parent: null,
  values: [{ alias: 'words', culture: null, segment: null, value: 'Kept' }],
  variants: [{ culture: null, segment: null, name: s.fresh('Of it') }],
  ...(what === 'member'
    ? {
        email: `${crypto.randomUUID()}@example.test`,
        username: crypto.randomUUID(),
        password: 'a-long-enough-password-1',
        isApproved: true,
        groups: [],
      }
    : {}),
})
const itemOf = async (what: Kind, type: string, workspace?: string) =>
  s.keyOf(await s.ok('POST', `/${ITEM[what]}`, itemBody(what, type), workspace))
const nothingIsMade = async (what: Kind, key: string, workspace?: string) => {
  const made = await s.send('POST', `/${ITEM[what]}`, itemBody(what, key), workspace)
  expect(`${made.status} ${await made.text()}`).toMatch(
    what === 'member'
      ? /^40[04] .*(has been deleted|could not be found)/s
      : /^400 .*has been deleted/s,
  )
  if (workspace || (what !== 'page' && what !== 'element')) return
  const live = { ...itemBody(what, key), cultures: [] }
  await s.refused('has been deleted', 'POST', `/${ITEM[what]}/create-and-publish`, live)
}
const makeOne = (what: Definition, name: string, workspace?: string) =>
  what === 'data'
    ? makeData(s, workspace, name)
    : makeType(s, KINDS[what], workspace, { name, alias: aliasOf(name) })

/** In no list, not found by its key, and nothing can be made of it. */
async function gone(what: Definition, key: string, name: string, workspace?: string) {
  expect(await listedIn(what, name, workspace)).toEqual([])
  expect(await s.status(`/${pathOf(what)}/${key}`, workspace)).toBe(404)
  expect(await s.read<unknown[]>(`/item/${pathOf(what)}?id=${key}`, workspace)).toEqual([])
  if (what !== 'data' && !(what === 'member' && workspace))
    await nothingIsMade(what, key, workspace)
}
const goneEverywhere = async (what: Definition, key: string, name: string) => {
  for (const workspace of [undefined, await s.opened()]) await gone(what, key, name, workspace)
}
/** What was edited in Main until now is a change of its own, as ten minutes later. */
const later = () =>
  s.db.q
    .updateTable('content_transfer_run')
    .set({ closed_at: DbDate.toDb(new Date()) })
    .where('change_kind', '=', 'edit')
    .where('closed_at', 'is', null)
    .execute()
const undoLast = async (workspace?: string) => {
  const last = await s.db.q
    .selectFrom('content_transfer_run')
    .select('id')
    .where('change_kind', '=', 'edit')
    .where('closed_at', 'is', null)
    .executeTakeFirst()
  const { items } = await s.read<{ items: Array<{ id: string; workspaceKey?: string }> }>(
    `${BACKOFFICE}/crombolo/api/changes?${PAGED}`,
  )
  const id = workspace ? items.find((c) => c.workspaceKey === workspace)?.id : last?.id
  await s.ok('POST', `${BACKOFFICE}/crombolo/api/changes/${id}/revert`, {})
}

/** What `crombolo types sync` does with the files as they are, at the next version. */
async function sync() {
  const settings = join(s.root, 'schema', 'schema.ts')
  const text = readFileSync(settings, 'utf8')
  const major = Number(/version: '(\d+)\./.exec(text)?.[1])
  writeFileSync(settings, text.replace(/version: '[^']+'/, `version: '${major + 1}.0.0'`))
  const { config, db, schema } = s.h.server
  const report = await syncSchemaDirectory(
    db,
    config,
    { nodeId: config.nodeId, revision: config.schemaRevision },
    { forceRetireTypes: true },
  )
  expect(report.problems).toEqual([])
  // The site watches its files, and may have taken them first.
  expect(['applied', 'skipped-same']).toContain(report.action)
  if (report.state?.version) schema.nodeState.version = report.state.version
}
/** Takes a definition's file away and syncs; what puts it back is given. */
async function without(what: Definition, name: string) {
  forced.add(name)
  const folder = join(s.root, FOLDER[what])
  const found = readdirSync(folder, { recursive: true })
    .map(String)
    .find((file) => file.toLowerCase().endsWith(`${aliasOf(name)}.type.ts`))
  const file = join(folder, found as string)
  const text = readFileSync(file, 'utf8')
  rmSync(file)
  await sync()
  return async () => {
    writeFileSync(file, text)
    await sync()
  }
}

describe(`deleted in a workspace and published (${dialectUnderTest})`, () => {
  for (const what of IN_WORKSPACES)
    test(`a ${what} type is gone`, async () => {
      const name = s.fresh('Spare')
      const key = await makeOne(what, name)
      await back(what, key, name)
      const here = await s.opened()
      await s.ok('DELETE', `/${pathOf(what)}/${key}`, undefined, here)
      await s.publish(here, ACCEPT)
      await goneEverywhere(what, key, name)
    })

  test('a data type with only a removed field of it left is gone', async () => {
    const name = s.fresh('Shade')
    const key = await makeData(s, undefined, name)
    const type = await makeType(s, PAGE, undefined, {
      properties: [property('words', 'Words', key)],
    })
    const here = await s.opened()
    const now = await s.read<object>(`/document-type/${type}`, here)
    await s.ok('PUT', `/document-type/${type}`, { ...now, properties: [] }, here)
    await s.ok('DELETE', `/data-type/${key}`, undefined, here)
    await s.publish(here, ACCEPT)
    await goneEverywhere('data', key, name)
  })
})

/** A data type whose one field was taken off the type that had it, a page keeping its value. */
async function left() {
  const name = s.fresh('Shade')
  const key = await makeData(s, undefined, name)
  const type = await makeType(s, PAGE, undefined, { properties: [property('words', 'Words', key)] })
  const item = await itemOf('page', type)
  const whole = await s.read<{ properties: Array<Record<string, unknown>> }>(
    `/document-type/${type}`,
  )
  await s.ok('PUT', `/document-type/${type}`, { ...whole, properties: [] })
  return { name, key, type, item, whole }
}
/** What `crombolo types purge` does, for what was retired before so many minutes from now. */
const purge = (minutes: number) =>
  new ContentTypeRepository(s.db).purgeRetired(new Date(Date.now() + minutes * 60_000))
const kept = async (key: string) => (await new NodeRepository(s.db).byKey(key)) !== undefined
const wordsOf = async (item: string) =>
  (await s.read<{ values: Array<{ value: unknown }> }>(`/document/${item}`)).values.map(
    (v) => v.value,
  )

describe(`deleted in Main (${dialectUnderTest})`, () => {
  for (const what of EVERY)
    test(`a ${what} type is gone, and back when the delete is undone`, async () => {
      aboutMain('1119')
      const name = s.fresh('Spare')
      const key = await makeOne(what, name)
      await later()
      await s.ok('DELETE', `/${pathOf(what)}/${key}`)
      await goneEverywhere(what, key, name)
      await undoLast()
      await back(what, key, name)
    })

  test('a data type kept for a removed field goes for good with the field', async () => {
    const { key, name } = await left()
    await s.ok('DELETE', `/data-type/${key}`)
    await goneEverywhere('data', key, name)
    expect(await kept(key)).toBe(true)
    await new ContentTypeRepository(s.db).purgeRetired(new Date(Date.now() + 60_000))
    expect(await kept(key)).toBe(false)
  })

  test('or at a purge once the type that had the field is deleted', async () => {
    const { key, type, item } = await left()
    await s.ok('DELETE', `/data-type/${key}`)
    await s.ok('DELETE', `/document/${item}`)
    await s.ok('DELETE', `/document-type/${type}`)
    expect(await kept(key)).toBe(true)
    await purge(1)
    expect(await kept(key)).toBe(false)
  })

  test('and is back when the delete is undone', async () => {
    aboutMain('1119')
    const { key, name } = await left()
    await later()
    await s.ok('DELETE', `/data-type/${key}`)
    await undoLast()
    await back('data', key, name)
  })

  test('one a type uses is refused, in Main and in a workspace', async () => {
    const key = await makeData(s, undefined, s.fresh('Shade'))
    const name = s.fresh('Uses it')
    const properties = [property('words', 'Words', key)]
    await makeType(s, PAGE, undefined, { name, properties })
    const here = await s.opened()
    for (const workspace of [undefined, here]) {
      await s.refused(name, 'DELETE', `/data-type/${key}`, undefined, workspace)
      expect(await s.status(`/data-type/${key}`, workspace)).toBe(200)
    }
  })

  for (const by of ['name', 'key'] as const)
    test(`a data type kept for a removed field, made again by its ${by}, gives the field back its value`, async () => {
      const { key, name, type, item, whole } = await left()
      await s.ok('DELETE', `/data-type/${key}`)
      const model = {
        id: by === 'key' ? key : crypto.randomUUID(),
        name: by === 'key' ? s.fresh('Again') : name,
        editorAlias: 'Umbraco.TextBox',
        editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
        values: [],
        parent: null,
      }
      const again = s.keyOf(await s.ok('POST', '/data-type', model))
      await back('data', again, model.name)
      const [field] = whole.properties
      const properties = [{ ...field, dataType: { id: again } }]
      await s.ok('PUT', `/document-type/${type}`, { ...whole, properties })
      expect(await wordsOf(item)).toEqual(['Kept'])
    })
})

describe(`published away, then wanted again (${dialectUnderTest})`, () => {
  const removed = async (what: (typeof IN_WORKSPACES)[number]) => {
    const name = s.fresh('Spare')
    const key = await makeOne(what, name)
    const here = await s.opened()
    await s.ok('DELETE', `/${pathOf(what)}/${key}`, undefined, here)
    await s.publish(here, ACCEPT)
    return { name, key, here }
  }
  for (const what of IN_WORKSPACES) {
    test(`a ${what} type made again by its name in Main`, async () => {
      const { name } = await removed(what)
      const again = await makeOne(what, name)
      if (what !== 'data') await itemOf(what, again)
      await back(what, again, name)
    })

    test(`a ${what} type made again by its name in a workspace`, async () => {
      const { name } = await removed(what)
      const here = await s.opened()
      const again = await makeOne(what, name, here)
      const item = what === 'data' ? undefined : await itemOf(what, again, here)
      await s.publish(here)
      expect(await listedIn(what, name)).toEqual(lists(what, name))
      if (item && what !== 'data') expect(await s.status(`/${ITEM[what]}/${item}`)).toBe(200)
    })

    test(`a ${what} type back when the publish is undone`, async () => {
      const { name, key, here } = await removed(what)
      await undoLast(here)
      await back(what, key, name)
    })
  }

  test('its name taken by a type of another kind', async () => {
    const { name } = await removed('page')
    await back('media', await makeOne('media', name), name)
  })
})

describe(`its file gone at a sync (${dialectUnderTest})`, () => {
  for (const what of EVERY)
    test(`a ${what} type is gone, and back with its file`, async () => {
      const name = s.fresh('Spare')
      const key = await makeOne(what, name)
      const shipped = async () =>
        (await s.read<{ total: number }>(`/filter/data-type?${PAGED}`)).total
      const before = await shipped()
      const again = await without(what, name)
      await goneEverywhere(what, key, name)
      expect(await shipped()).toBe(what === 'data' ? before - 1 : before)
      await again()
      expect(await listedIn(what, name)).toEqual(lists(what, name))
      expect(await shipped()).toBe(before)
    })

  for (const what of ['page', 'element', 'media', 'member'] as const)
    test(`a ${what} type with items is retired: they open and are saved, and nothing is made of it`, async () => {
      const name = s.fresh('Kept')
      const key = await makeOne(what, name)
      const at = `/${ITEM[what]}/${await itemOf(what, key)}`
      const again = await without(what, name)
      const here = what === 'member' ? undefined : await s.opened()
      for (const workspace of [undefined, here]) {
        expect(await listedIn(what, name, workspace)).toEqual([])
        await nothingIsMade(what, key, workspace)
        // Its items' editor reads the type by its key.
        expect(await nameOf(what, key, workspace)).toBe(name)
        await s.ok('PUT', at, await s.read<object>(at, workspace), workspace)
      }
      await again()
      await back(what, key, name)
    })

  test('a page type with pages, made again by its name, is that type with its pages', async () => {
    const name = s.fresh('Kept')
    const key = await makeOne('page', name)
    const item = await itemOf('page', key)
    await without('page', name)
    expect(await makeOne('page', name)).toBe(key)
    await back('page', key, name)
    expect(await wordsOf(item)).toEqual(['Kept'])
  })

  test('a deleted type is not newly allowed under another, with items or without', async () => {
    const name = s.fresh('Kept')
    const key = await makeOne('page', name)
    await itemOf('page', key)
    await without('page', name)
    const over = await makeType(s, PAGE)
    const now = await s.read<object>(`/document-type/${over}`)
    const allowedDocumentTypes = [{ documentType: { id: key }, sortOrder: 0 }]
    for (const workspace of [undefined, await s.opened()])
      await s.refused(
        'to allow under this one',
        'PUT',
        `/document-type/${over}`,
        { ...now, allowedDocumentTypes },
        workspace,
      )
  })

  test('a purge takes a deleted type nothing is made of, and keeps one with items', async () => {
    const [spare, used] = [s.fresh('Spare'), s.fresh('Kept')]
    const keys = [await makeOne('page', spare), await makeOne('page', used)] as const
    await itemOf('page', keys[1])
    await without('page', spare)
    await without('page', used)
    const purged = await new ContentTypeRepository(s.db).purgeRetired(new Date(Date.now() + 60_000))
    const types = purged.filter((p) => p.alias === '').map((p) => p.type)
    expect(types).toContain(aliasOf(spare))
    expect(types).not.toContain(aliasOf(used))
    expect([await kept(keys[0]), await kept(keys[1])]).toEqual([false, true])
  })

  test('a folder holding only what was deleted is empty, and is deleted', async () => {
    const folder = crypto.randomUUID()
    await s.ok('POST', '/document-type/folder', { id: folder, name: s.fresh('Box'), parent: null })
    const name = s.fresh('Kept')
    const key = await makeOne('page', name)
    await itemOf('page', key)
    await s.ok('PUT', `/document-type/${key}/move`, { target: { id: folder } })
    await without('page', name)
    await s.ok('DELETE', `/document-type/folder/${folder}`)
    expect(await nameOf('page', key)).toBe(name)
  })

  test('a built-in data type deleted while kept values need it is back when the site starts', async () => {
    aboutMain('1119')
    const { items } = await s.read<{ items: Array<{ id: string; name: string }> }>(
      `/filter/data-type?${PAGED}`,
    )
    const picker = items.find((d) => d.name === 'Date Picker') ?? items.at(-1)
    const { id, name } = picker as { id: string; name: string }
    const type = await makeType(s, PAGE, undefined, {
      properties: [property('words', 'Words', id)],
    })
    const whole = await s.read<object>(`/document-type/${type}`)
    await s.ok('PUT', `/document-type/${type}`, { ...whole, properties: [] })
    await s.ok('DELETE', `/data-type/${id}`)
    await gone('data', id, name)
    await ensureBuiltInDataTypes(s.db)
    await back('data', id, name)
  })
})

describe(`a data type retired with its settings (${dialectUnderTest})`, () => {
  const settingsOf = async (key: string) =>
    (await new DataTypeRepository(s.db).byKey(key, { includeRetired: true }))?.values
  const LIMIT = [{ alias: 'maxChars', value: 40 }]
  const goes = {
    'a sync': (name: string) => without('data', name),
    'a publish': async (_name: string, key: string) => {
      const here = await s.opened()
      await s.ok('DELETE', `/data-type/${key}`, undefined, here)
      await s.publish(here, ACCEPT)
    },
  }
  for (const [by, go] of Object.entries(goes)) {
    const retired = async () => {
      const name = s.fresh('Shade')
      const key = await makeData(s, undefined, name)
      await go(name, key)
      await gone('data', key, name)
      return { name, key }
    }

    test(`by ${by}: kept whatever else is deleted, and gone at a purge once old enough`, async () => {
      aboutMain('1119')
      const { key } = await retired()
      const other = await makeData(s, undefined, s.fresh('Other'))
      await s.ok('DELETE', `/data-type/${other}`)
      expect(await kept(other)).toBe(false)
      await s.ok('DELETE', `/document-type/${await makeType(s, PAGE)}`)
      expect(await settingsOf(key)).toEqual(LIMIT)
      await purge(-60)
      expect(await settingsOf(key)).toEqual(LIMIT)
      expect(await purge(1)).toContainEqual(expect.objectContaining({ dataType: true }))
      expect(await kept(key)).toBe(false)
    })

    test(`by ${by}: made again by its name, it has its key`, async () => {
      const { name, key } = await retired()
      expect(await makeData(s, undefined, name)).toBe(key)
      await back('data', key, name)
    })
  }

  test('by a sync: its file again brings back its key and settings', async () => {
    const name = s.fresh('Shade')
    const key = await makeData(s, undefined, name)
    await (await without('data', name))()
    await back('data', key, name)
    expect(await settingsOf(key)).toEqual(LIMIT)
  })
})

describe(`a data type something uses stays (${dialectUnderTest})`, () => {
  test('the collection of a type: its delete is refused by name, in Main and in a workspace', async () => {
    const shade = s.fresh('Shade')
    const key = await makeData(s, undefined, shade)
    const name = s.fresh('Lists by it')
    const type = await makeType(s, PAGE, undefined, { name, collection: { id: key } })
    for (const workspace of [undefined, await s.opened()])
      await s.refused(name, 'DELETE', `/data-type/${key}`, undefined, workspace)
    await back('data', key, shade)
    expect((await s.read<{ collection: unknown }>(`/document-type/${type}`)).collection).toEqual({
      id: key,
    })
  })

  test('the collection of a retired type is kept at a purge while the type is', async () => {
    const shade = s.fresh('Shade')
    const key = await makeData(s, undefined, shade)
    const name = s.fresh('Lists by it')
    const more = { name, alias: aliasOf(name), collection: { id: key } }
    await itemOf('page', await makeType(s, PAGE, undefined, more))
    await without('page', name)
    await s.ok('DELETE', `/data-type/${key}`)
    await purge(1)
    expect(await kept(key)).toBe(true)
  })

  test('a field only an open workspace has: it is there still, listed and usable', async () => {
    const name = s.fresh('Shade')
    const key = await makeData(s, undefined, name)
    const here = await s.opened()
    const type = await makeType(s, PAGE, here, { properties: [property('words', 'Words', key)] })
    await without('data', name)
    const usable = async () => {
      // The tree and its search are Main's in every workspace (story 376).
      const own = lists('data', name).filter((path) => !/^\/(tree|item)\//.test(path))
      expect(await listedIn('data', name, here)).toEqual(own)
      expect(await nameOf('data', key, here)).toBe(name)
      const item = await itemOf('page', type, here)
      const { values } = await s.read<{ values: Array<{ value: unknown }> }>(
        `/document/${item}`,
        here,
      )
      expect(values.map((v) => v.value)).toEqual(['Kept'])
    }
    await usable()
    await purge(1)
    await usable()
    // What it saves is built on its own types, as Main's do not go with them (story 901).
    const body = await s.read<object>(`/document-type/${type}`, here)
    await s.ok('PUT', `/document-type/${type}`, { ...body, icon: 'icon-star' }, here)
    await makeType(s, PAGE, here)
    await usable()
    const refused = await s.send('POST', `${WORKSPACES}/${here}/publish`, { accept: ACCEPT })
    expect(`${refused.status} ${await refused.text()}`).toMatch(
      new RegExp(`^409 .*${aliasOf(name)}\\.type\\.ts, which this site does not have`, 's'),
    )
    expect(await listedIn('data', name)).toEqual([])
  })

  test('a form’s field, and a type’s: a sync without its file is refused', async () => {
    const name = s.fresh('Shade')
    const key = await makeData(s, undefined, name)
    const alias = aliasOf(name)
    const form = join(s.root, 'components/content-types', `ask${alias}.type.ts`)
    writeFileSync(
      form,
      `import { formType } from '@crombolo/crombolo/schema'
import { ${alias} } from '../data-types/${alias}.type.ts'

export const ask${alias} = formType({ name: 'Ask ${name}', properties: { a: { type: ${alias}, name: 'A' } } })
`,
    )
    await sync()
    await s.refused(`Ask ${name}`, 'DELETE', `/data-type/${key}`)
    await expect(without('data', name)).rejects.toThrow()
    await back('data', key, name)
    rmSync(form)
    await sync()
  })
})
