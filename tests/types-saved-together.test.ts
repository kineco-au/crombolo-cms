/**
 * Story 1101: many types saved together are stored just as each saved on its own, and one is left
 * alone only where a save of it would change nothing. docs/performance.md, "Saving and publishing a type".
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ContentTypeAggregate, DataTypeModel } from '@crombolo/core'
import {
  type ContentTypeKind,
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  type WorkspaceScope,
} from '@crombolo/data'
import { dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { closeManyTypes, manyTypesSite } from './support/many-types.ts'

afterEach(closeManyTypes, 60_000)
afterAll(dropBesides, 60_000)

type Row = Record<string, unknown>
const KINDS: ContentTypeKind[] = ['document', 'media']

/** A workspace's copies as their rows are, each id and key said by what it stands for. */
async function copiesIn(db: Db, workspace: WorkspaceScope) {
  const all = async (table: string) =>
    (await db.query<Row>(`SELECT * FROM ${table}`)) as Array<Record<string, unknown>>
  const [nodes, types, dataTypes, groups, properties, composed, allowed] = await Promise.all(
    [
      'node',
      'content_type',
      'data_type',
      'property_type_group',
      'property_type',
      'content_type_composition',
      'content_type_allowed_child',
    ].map(all),
  )
  const own = [...(types ?? []), ...(dataTypes ?? [])].filter(
    (row) => Number(row.workspace_id) === workspace.id,
  )
  const ids = new Set(own.map((row) => Number(row.node_id)))
  const node = new Map((nodes ?? []).map((row) => [Number(row.id), row]))
  const origin = new Map(own.map((row) => [Number(row.node_id), `copy of ${row.origin_key}`]))
  const named = (id: unknown) =>
    id === null ? null : (origin.get(Number(id)) ?? `Main's ${node.get(Number(id))?.unique_id}`)
  const group = new Map((groups ?? []).map((row) => [Number(row.id), String(row.origin_key)]))
  const less = (row: Row, ...columns: string[]) =>
    Object.fromEntries(Object.entries(row).filter(([column]) => !columns.includes(column)))
  const said = [
    ...own.map((row) => {
      const {
        path,
        sort_order: _,
        ...at
      } = less(node.get(Number(row.node_id)) as Row, 'id', 'unique_id', 'create_date')
      expect(String(path).endsWith(`,${row.node_id}`)).toBe(true)
      return { ...less(row, 'node_id', 'workspace_id'), at }
    }),
    ...(groups ?? [])
      .filter((row) => ids.has(Number(row.content_type_node_id)))
      .map((row) => ({
        ...less(row, 'id', 'unique_id'),
        content_type_node_id: named(row.content_type_node_id),
        parent_id: row.parent_id === null ? null : group.get(Number(row.parent_id)),
      })),
    ...(properties ?? [])
      .filter((row) => ids.has(Number(row.content_type_id)))
      .map((row) => ({
        ...less(row, 'id', 'unique_id'),
        content_type_id: named(row.content_type_id),
        data_type_id: named(row.data_type_id),
        property_type_group_id:
          row.property_type_group_id === null
            ? null
            : group.get(Number(row.property_type_group_id)),
      })),
    ...(composed ?? [])
      .filter((row) => ids.has(Number(row.child_content_type_id)))
      .map((row) => ({
        ...row,
        child_content_type_id: named(row.child_content_type_id),
        parent_content_type_id: named(row.parent_content_type_id),
      })),
    ...(allowed ?? [])
      .filter((row) => ids.has(Number(row.content_type_id)))
      .map((row) => ({
        ...row,
        content_type_id: named(row.content_type_id),
        allowed_content_type_id: named(row.allowed_content_type_id),
      })),
  ]
  return said
    .map((row) => JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))))
    .sort()
}

/** The site's types with something of everything a type can hold. */
async function site() {
  // Developed on, the site would soon put back what its files say of the type changed here.
  const { db, makes, opens } = await manyTypesSite(9, { development: false })
  const made = await makes('everything')
  const types = new ContentTypeRepository(db)
  const all = await types.all()
  const type = (await types.byKey(made.key)) as ContentTypeAggregate
  const tab = crypto.randomUUID()
  const group = crypto.randomUUID()
  await types.save({
    ...type,
    description: 'Holds everything',
    allowedInLibrary: true,
    seo: { title: 'title' } as ContentTypeAggregate['seo'],
    siteSearch: false,
    containers: [
      { key: group, name: 'Inside', alias: 'inside', type: 'Group', sortOrder: 0, parentKey: tab },
      { key: tab, name: 'Outside', alias: 'outside', type: 'Tab', sortOrder: 1, parentKey: null },
    ],
    properties: type.properties.map((p, i) => ({
      ...p,
      containerKey: i === 0 ? group : tab,
      description: `Field ${i}`,
      regEx: '^a',
      regExMessage: 'Begin with a',
      labelOnTop: true,
      searchable: i === 0,
      siteSearch: 'high',
    })),
    compositions: all
      .filter((t) => t.alias === 'shared')
      .map((t) => ({ contentTypeKey: t.key, compositionType: 'Composition' as const })),
    allowedContentTypes: [
      { contentTypeKey: made.key, sortOrder: 0 },
      ...all
        .filter((t) => t.alias === 'page2')
        .map((t) => ({ contentTypeKey: t.key, sortOrder: 1 })),
    ],
  })
  const scope = async (name: string): Promise<WorkspaceScope> => {
    const key = await opens(name)
    const row = await db.q
      .selectFrom('workspace')
      .select(['id', 'key'])
      .where('key', '=', key)
      .executeTakeFirstOrThrow()
    return { id: Number(row.id), key: String(row.key) }
  }
  return { db, scope, key: made.key }
}

test(`a workspace's first copies made together are those made one by one (${dialectUnderTest})`, async () => {
  const { db, scope } = await site()
  const [one, many] = [await scope('One by one'), await scope('Together')]
  const dataTypes = await new DataTypeRepository(db).all()
  for (const model of dataTypes) await new DataTypeRepository(db, { workspace: one }).save(model)
  await new DataTypeRepository(db, { workspace: many }).saveAll(dataTypes, () => {
    throw new Error('none of them is saved on its own')
  })
  for (const kind of KINDS) {
    const types = await new ContentTypeRepository(db, { kind }).all()
    const alone = new ContentTypeRepository(db, { kind, workspace: one })
    const ordered = types.toSorted((a, b) => a.compositions.length - b.compositions.length)
    for (const type of ordered) await alone.save({ ...type, allowedContentTypes: [] })
    for (const type of ordered) await alone.save(type)
    await new ContentTypeRepository(db, { kind, workspace: many }).saveAll(
      ordered,
      {},
      ({ alias }) => {
        throw new Error(`${alias} is saved on its own`)
      },
    )
  }
  const copies = await copiesIn(db, many)
  expect(copies.length).toBeGreaterThan(60)
  expect(copies).toEqual(await copiesIn(db, one))
}, 60_000)

test(`a workspace built again, its types naming what it has only now, is as made one by one (${dialectUnderTest})`, async () => {
  const { db, scope } = await site()
  const [one, many] = [await scope('One by one'), await scope('Together')]
  const [dataTypes, types] = [
    await new DataTypeRepository(db).all(),
    await new ContentTypeRepository(db).all(),
  ]
  // What ships has no file until a site changes it, so its first copy comes after those naming it.
  const later = new Set(['textstring', 'shared', 'page2', 'seoFields'])
  const first = <T extends { alias?: string | null }>(all: readonly T[]) =>
    all.filter(({ alias }) => !later.has(alias as string))
  const ordered = types.toSorted((a, b) => a.compositions.length - b.compositions.length)
  const again = ordered.map((type) =>
    later.has(type.alias) ? { ...type, description: 'Changed there' } : type,
  )
  const dataAgain = dataTypes.map((model) =>
    later.has(model.alias as string) ? { ...model, name: 'Changed there' } : model,
  )
  const alone = [
    new DataTypeRepository(db, { workspace: one }),
    new ContentTypeRepository(db, { workspace: one }),
  ] as const
  const together = [
    new DataTypeRepository(db, { workspace: many }),
    new ContentTypeRepository(db, { workspace: many }),
  ] as const
  for (const [models, saved] of [
    [first(dataTypes), first(ordered)],
    [dataAgain, again],
  ] as const) {
    for (const model of models) await alone[0].save(model)
    for (const type of saved) await alone[1].save({ ...type, allowedContentTypes: [] })
    for (const type of saved) await alone[1].save(type)
    await together[0].saveAll(models, (_, save) => save())
    await together[1].saveAll(saved, {}, (_, save) => save())
    expect(await copiesIn(db, many)).toEqual(await copiesIn(db, one))
  }
}, 60_000)

test(`a data type given twice is kept as the last says (${dialectUnderTest})`, async () => {
  const { db, scope } = await site()
  const repo = new DataTypeRepository(db, { workspace: await scope('Twice') })
  const model = (await repo.byAlias('list1')) as DataTypeModel
  await repo.saveAll([model, { ...model, alias: 'renamed' }], (_, save) => save())
  expect(await repo.byKey(model.key)).toMatchObject({ alias: 'renamed' })
}, 60_000)

/** Each value within `value` given another, one at a time. */
function* eachChanged(value: unknown, path: string[] = []): Generator<[string, unknown]> {
  if (Array.isArray(value)) {
    if (value.length > 0) yield [path.join('.'), value.slice(1)]
    for (const [i, one] of value.entries())
      for (const [at, next] of eachChanged(one, [...path, String(i)]))
        yield [at, value.with(i, next)]
  } else if (value !== null && typeof value === 'object') {
    for (const [name, one] of Object.entries(value))
      for (const [at, next] of eachChanged(one, [...path, name]))
        yield [at, { ...value, [name]: next }]
  } else if (typeof value === 'boolean') yield [path.join('.'), !value]
  else if (typeof value === 'number') yield [path.join('.'), value + 5]
  else if (typeof value === 'string') yield [path.join('.'), `${value}x`]
  else yield [path.join('.'), 'given']
}

/** What names something else, or is worked out as it is read. */
const NAMES =
  /(^|\.)(key|parentKey|containerKey|dataTypeKey|contentTypeKey|collectionKey|type|compositionType|pending|dbType|editorAlias|memberCanEdit|memberCanView|isSensitive|siteSearch|cleanup\.keep\w+|formType|seo(\.\w+)?)$/

test(`any one thing changed in a type or data type is saved (${dialectUnderTest})`, async () => {
  const { db, key, scope } = await site()
  const workspace = await scope('Changes')
  for (const options of [{}, { workspace }]) {
    const types = new ContentTypeRepository(db, options)
    const type = (await types.byKey(key)) as ContentTypeAggregate
    if (options.workspace) await types.save(type)
    const saved: string[] = []
    const together = (one: ContentTypeAggregate) =>
      types.saveAll([one], {}, async ({ alias }, save) => {
        saved.push(alias)
        await save()
      })
    await together((await types.byKey(key)) as ContentTypeAggregate)
    expect(saved).toEqual([])
    const missed: string[] = []
    for (const [path, changed] of eachChanged(type)) {
      if (NAMES.test(path)) continue
      saved.length = 0
      await together(changed as ContentTypeAggregate)
      if (saved.length === 0) missed.push(path)
      await types.save(type)
    }
    expect(missed).toEqual([])
    const dataTypes = new DataTypeRepository(db, options)
    const model = (await dataTypes.byAlias('list1')) as DataTypeModel
    if (options.workspace) await dataTypes.save(model)
    for (const [path, changed] of [
      ['as it is', model] as const,
      ...eachChanged({ ...model, dbType: undefined }),
    ]) {
      if (NAMES.test(path)) continue
      let wrote = false
      await dataTypes.saveAll(
        [{ ...(changed as DataTypeModel), dbType: model.dbType }],
        async (_, save) => {
          wrote = true
          return save()
        },
      )
      if (wrote === (path === 'as it is')) missed.push(`data type ${path}`)
      await dataTypes.save(model)
    }
    expect(missed).toEqual([])
  }
}, 120_000)
