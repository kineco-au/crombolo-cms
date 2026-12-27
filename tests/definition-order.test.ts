/**
 * Story 936: what a type is composed of has an order, its files' own, and a site's definitions are
 * written in it every time, wherever its database happens to keep the rows.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, currentSchemaState } from '@crombolo/data'
import { exportSchemaSet, hashSchemaSet } from '@crombolo/schema'
import { dialectUnderTest } from './support/db.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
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
/** The rows of a table written again, first to last: Postgres keeps each elsewhere after. */
const moved = async (table: 'content_type_composition' | 'content_type_allowed_child') => {
  const by =
    table === 'content_type_composition' ? 'parent_content_type_id' : 'allowed_content_type_id'
  const rows = await s.db.query<Record<string, number>>(`SELECT ${by} AS id FROM ${table}`)
  for (const id of rows.map((row) => Number(row.id)).sort((a, b) => a - b))
    await s.db.exec(`UPDATE ${table} SET ${by} = ${by} WHERE ${by} = ${id}`)
}
const part = (alias: string) =>
  makeType(s, PAGE, undefined, { properties: [property(alias, alias)] })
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
    const names = await Promise.all(order.map(async (id) => (await typeAt(id)).alias))
    const said = () =>
      /compositions: \[([^\]]*)\]/
        .exec(readFileSync(fileOf(alias), 'utf8'))?.[1]
        ?.split(',')
        .map((name) => name.trim())
        .filter(Boolean)
    expect(said()).toEqual(names)
    await moved('content_type_composition')
    const now = await typeAt(type)
    await s.ok('PUT', `/document-type/${type}`, { ...whole, ...now, name: s.fresh('Renamed') })
    expect(said()).toEqual(names)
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
})
