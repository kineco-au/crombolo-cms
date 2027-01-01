/**
 * Story 936: what a type is composed of has an order, its files' own, and a site's definitions are
 * written in it every time, wherever its database happens to keep the rows.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  compositionOrderMigration,
  cromboloPlan,
  currentSchemaState,
  MIGRATION_STATE_KEY,
  migrate,
  updateSchemaStateHash,
} from '@crombolo/data'
import {
  askedFields,
  describeFileChange,
  exportSchemaSet,
  hashSchemaSet,
  loadSchemaDirectory,
} from '@crombolo/schema'
import { syncSchemaDirectory } from '@crombolo/server'
import { giveSchemaFiles, schemaOfDatabase } from '../packages/server/src/site-schema.ts'
import { COMPOSITION_ORDER_REWIND, dialectUnderTest } from './support/db.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

let s: OperationsSite
beforeAll(async () => {
  // Not watching its files: a sync of its own could come between a test's steps.
  s = await operationsSite({ config: { development: false } })
})
afterAll(() => s.close())

interface Type {
  alias: string
  name: string
  compositions: Array<{ documentType: { id: string }; compositionType: string }>
  allowedDocumentTypes: Array<{ documentType: { id: string }; sortOrder: number }>
}
const typeAt = (key: string, workspace?: string) => s.read<Type>(`/document-type/${key}`, workspace)
const composedOf = async (key: string, workspace?: string) =>
  (await typeAt(key, workspace)).compositions.map((c) => c.documentType.id)
const fileOf = (alias: string) => {
  const at = join(s.root, 'components')
  const file = readdirSync(at, { recursive: true })
    .map(String)
    .find((f) => f.endsWith(`/${alias}.type.ts`))
  return join(at, file as string)
}
/** The types a definition's text says it is composed of. */
const namesIn = (text: string) =>
  /compositions: \[([^\]]*)\]/
    .exec(text)?.[1]
    ?.split(',')
    .map((name) => name.trim())
    .filter(Boolean)
const said = (alias: string) => namesIn(readFileSync(fileOf(alias), 'utf8'))
const aliases = async (keys: readonly string[]) => {
  const out: string[] = []
  for (const key of keys) out.push((await typeAt(key)).alias)
  return out
}
const dirs = () => ({ componentsDir: join(s.root, 'components') })
/** What a start does, of the files as they are. */
const sync = async (options: { dryRun?: boolean } = {}) => {
  const { config, db, schema } = s.h.server
  const node = {
    nodeId: config.nodeId,
    revision: config.schemaRevision,
    state: schema.nodeState,
  }
  const report = await syncSchemaDirectory(db, config, node, options)
  expect(report.problems).toEqual([])
  return report.action
}
/** The rows of a table written again, first to last: Postgres keeps each elsewhere after. */
const moved = async (table: 'content_type_composition' | 'content_type_allowed_child') => {
  const by =
    table === 'content_type_composition' ? 'parent_content_type_id' : 'allowed_content_type_id'
  const rows = await s.db.query<Record<string, number>>(`SELECT ${by} AS id FROM ${table}`)
  for (const id of rows.map((row) => Number(row.id)).sort((a, b) => a - b))
    await s.db.exec(`UPDATE ${table} SET ${by} = ${by} WHERE ${by} = ${id}`)
}
const part = (alias: string) =>
  makeType(s, PAGE, undefined, { properties: [property(alias, alias)], allowedAsRoot: false })
/** Two types made in one order, and a third composed of them in the other. */
const composed = async () => {
  const [first, second] = [await part('one'), await part('two')]
  const compositions = [second, first].map((id) => ({
    documentType: { id },
    compositionType: 'Composition',
  }))
  const type = await makeType(s, PAGE, undefined, { compositions })
  return { type, order: [second, first] }
}

describe(`the order of a site's definitions (${dialectUnderTest})`, () => {
  test('a type is composed in the order it was saved in', async () => {
    const { type, order } = await composed()
    expect(await composedOf(type)).toEqual(order)
    await moved('content_type_composition')
    expect(await composedOf(type)).toEqual(order)
  })

  test('its file has that order, and keeps it when something else is saved', async () => {
    const { type, order } = await composed()
    const { alias, ...whole } = await typeAt(type)
    const names = await aliases(order)
    expect(said(alias)).toEqual(names)
    await moved('content_type_composition')
    const now = await typeAt(type)
    await s.ok('PUT', `/document-type/${type}`, { ...whole, ...now, name: s.fresh('Renamed') })
    expect(said(alias)).toEqual(names)
  })

  test('a workspace has the same order', async () => {
    const { type, order } = await composed()
    const here = await s.opened()
    expect(await composedOf(type, here)).toEqual(order)
    await s.ok('PUT', `/document-type/${type}`, await typeAt(type, here), here)
    await moved('content_type_composition')
    expect(await composedOf(type, here)).toEqual(order)
  })

  test('the database’s own definitions are the ones its files gave it', async () => {
    const { type } = await composed()
    const hash = async () =>
      hashSchemaSet(await exportSchemaSet(s.db, (await currentSchemaState(s.db)).version))
    const before = await hash()
    await moved('content_type_composition')
    await moved('content_type_allowed_child')
    expect(await hash()).toBe(before)
    expect(await new ContentTypeRepository(s.db).byKey(type)).toBeDefined()
  })

  test('types allowed beneath, given one place, keep one order', async () => {
    const ids = [await makeType(s, PAGE), await makeType(s, PAGE), await makeType(s, PAGE)]
    const allowed = [...ids].reverse().map((id) => ({ documentType: { id }, sortOrder: 0 }))
    const type = await makeType(s, PAGE, undefined, { allowedDocumentTypes: allowed })
    const order = async () =>
      (await typeAt(type)).allowedDocumentTypes.map((a) => a.documentType.id)
    const before = await order()
    await s.db.exec(
      `UPDATE content_type_allowed_child SET sort_order = sort_order WHERE allowed_content_type_id = (SELECT id FROM node WHERE unique_id = '${before[0]}')`,
    )
    expect(await order()).toEqual(before)
  })

  test('a change of the order alone is one: the version moves, and its file has it', async () => {
    const { type, order } = await composed()
    const whole = await typeAt(type)
    const version = () => loadSchemaDirectory(join(s.root, 'schema'), dirs()).set.version
    const before = version()
    const compositions = [...whole.compositions].reverse()
    await s.ok('PUT', `/document-type/${type}`, { ...whole, compositions })
    expect(await composedOf(type)).toEqual([...order].reverse())
    expect(said(whole.alias)).toEqual(await aliases([...order].reverse()))
    expect(version()).not.toBe(before)
  })

  test('a workspace that changes the order alone has a change, which is published', async () => {
    const { type, order } = await composed()
    const here = await s.opened()
    const whole = await typeAt(type, here)
    const compositions = [...whole.compositions].reverse()
    await s.ok('PUT', `/document-type/${type}`, { ...whole, compositions }, here)
    expect(await composedOf(type, here)).toEqual([...order].reverse())
    expect(await composedOf(type)).toEqual(order)
    // Main changes something else of it meanwhile.
    const name = s.fresh('Renamed')
    await s.ok('PUT', `/document-type/${type}`, { ...(await typeAt(type)), name })
    const { files } = await s.read<{
      files: Array<{ path: string; base: string; mine: string }>
    }>(`${WORKSPACES}/${here}/diff`)
    const file = files.find((f) => f.path.endsWith(`/${whole.alias}.type.ts`))
    const items = describeFileChange(file?.path ?? '', file?.base ?? null, file?.mine ?? null)
    expect(items.map((item) => item.kind)).toEqual(['type-described'])
    await s.publish(here)
    expect(await composedOf(type)).toEqual([...order].reverse())
    expect((await typeAt(type)).name).toBe(name)
    expect(said(whole.alias)).toEqual(await aliases([...order].reverse()))
  })

  test('a type’s export, and what is made from it, have the order', async () => {
    const { type, order } = await composed()
    const udt = await (await s.ok('GET', `/document-type/${type}/export`)).text()
    const names = await aliases(order)
    const listed = [...udt.matchAll(/<Composition>([^<]+)<\/Composition>/g)].map((m) => m[1])
    // Written in two places, for the releases that read each.
    expect(listed.slice(0, 2)).toEqual(names)
    const { alias } = await typeAt(type)
    const id = await s.uploaded(udt.replaceAll(alias, `${alias}Again`))
    const made = s.keyOf(await s.ok('POST', '/document-type/import', { file: { id } }))
    expect(await composedOf(made)).toEqual(order)
    const files = await schemaOfDatabase(s.db)
    const text = [...(files as Map<string, string>)].find(([path]) =>
      path.endsWith(`/${alias}.type.ts`),
    )?.[1]
    expect(namesIn(text as string)).toEqual(names)
  })

  test('a form asks its fields in that order', async () => {
    const { type } = await composed()
    const { alias } = await typeAt(type)
    const set = await exportSchemaSet(s.db, '1.0.0')
    const asked = askedFields(set, set.contentTypes.find((t) => t.alias === alias) as never)
    expect(asked.map((field) => field.alias)).toEqual(['two', 'one', 'words'])
  })
})

describe(`an order not kept before (${dialectUnderTest})`, () => {
  /** What an earlier server beside this one leaves, and Postgres from before the upgrade. */
  const forgotten = () => s.db.exec('UPDATE content_type_composition SET sort_order = 0')

  test('is one order always, and its files’ at the next sync, which leaves them as they are', async () => {
    const { type, order } = await composed()
    const { alias } = await typeAt(type)
    const here = await s.opened()
    await s.ok('PUT', `/document-type/${type}`, await typeAt(type, here), here)
    await sync()
    await forgotten()
    const byId = [...order].reverse()
    expect([await composedOf(type), await composedOf(type, here)]).toEqual([byId, byId])
    await moved('content_type_composition')
    expect(await composedOf(type)).toEqual(byId)
    const [text, state] = [readFileSync(fileOf(alias), 'utf8'), await currentSchemaState(s.db)]
    expect(await sync({ dryRun: true })).toBe('skipped-same')
    expect(await composedOf(type)).toEqual(byId)
    expect(await sync()).toBe('skipped-same')
    expect([await composedOf(type), await composedOf(type, here)]).toEqual([order, order])
    expect(readFileSync(fileOf(alias), 'utf8')).toBe(text)
    expect(await currentSchemaState(s.db)).toEqual(state)
  })

  test('files an earlier release wrote in the database’s order are taken as they are', async () => {
    const { type, order } = await composed()
    const { alias } = await typeAt(type)
    const byId = [...order].reverse()
    const file = fileOf(alias)
    const names = await aliases(byId)
    const text = readFileSync(file, 'utf8').replace(
      /compositions: \[[^\]]*\]/,
      `compositions: [${names.join(', ')}]`,
    )
    writeFileSync(file, text)
    await sync()
    const loaded = loadSchemaDirectory(join(s.root, 'schema'), dirs())
    await updateSchemaStateHash(
      s.db,
      (await currentSchemaState(s.db)).id,
      hashSchemaSet(loaded.set),
    )
    await forgotten()
    expect(await sync()).toBe('skipped-same')
    expect(await composedOf(type)).toEqual(byId)
    expect(readFileSync(file, 'utf8')).toBe(text)
  })

  test('the migration keeps what SQLite has, and a sync gives Postgres its files’', async () => {
    const { type, order } = await composed()
    await sync()
    for (const statement of COMPOSITION_ORDER_REWIND) await s.db.exec(statement)
    await s.db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
      compositionOrderMigration.from,
      MIGRATION_STATE_KEY,
    ])
    expect((await migrate(s.db, cromboloPlan, { by: 'test' })).applied).toEqual([
      'AddCompositionOrder',
      'KeepValuesAsTheyAre',
      'AddChangesOnly',
      'AddWorkspaceUntil',
      'AddMovedFromMain',
      'AddPublishRequests',
      'AddUnfinishedWork',
      'AddServerPlace',
      'AddPublicBlobs',
      'AddChangeJobs',
      'AddKeptPlaces',
    ])
    const kept = dialectUnderTest === 'sqlite' ? order : [...order].reverse()
    expect(await composedOf(type)).toEqual(kept)
    expect(await sync()).toBe('skipped-same')
    expect(await composedOf(type)).toEqual(order)
  })
})

describe(`a site whose files are gone (${dialectUnderTest})`, () => {
  beforeEach(async () => {
    await s.close()
    s = await operationsSite({ config: { development: false } })
  })

  /** A type, and a site whose files are all its database's own, then taken away. */
  const gone = async () => {
    const { type } = await composed()
    const { alias } = await typeAt(type)
    const { config } = s.h.server
    const given = async () =>
      giveSchemaFiles(s.db, config, (await schemaOfDatabase(s.db)) as Map<string, string>)
    const away = () => {
      for (const dir of [config.schemaDir, config.componentsDir]) {
        rmSync(dir, { recursive: true, force: true })
        mkdirSync(dir)
      }
    }
    const names = said(alias)
    away()
    await s.db.exec('UPDATE schema_state SET hash = NULL')
    expect(await given()).toEqual({ given: true })
    expect(said(alias)).toEqual(names)
    away()
    return { type, alias, names, given }
  }

  test('is given them again from its database, in the order they had', async () => {
    const { alias, names, given } = await gone()
    await moved('content_type_composition')
    expect(await given()).toEqual({ given: true })
    expect(said(alias)).toEqual(names)
    expect(await sync()).toBe('skipped-same')
  })

  test('is left as it is where its database never kept that order, and says why', async () => {
    const { type, given } = await gone()
    await s.db.exec('UPDATE content_type_composition SET sort_order = 0')
    expect(await given()).toMatchObject({
      given: false,
      why: expect.stringContaining('does not have'),
    })
    expect(await composedOf(type)).toHaveLength(2)
  })
})
