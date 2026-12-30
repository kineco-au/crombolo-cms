/**
 * Story 973: the blocks in a grid's areas stay in them. A page names an area by its key, so the key
 * goes with the definition through a sync, a deploy, a rename and a workspace, and a page left with
 * a key the grid no longer has is read by the area it can only be.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { derivedKey } from '@crombolo/core'
import { DataTypeRepository, ensureBuiltInDataTypes, storedDamage } from '@crombolo/data'
import { loadSchemaDirectory, renameType, syncSchema } from '@crombolo/schema'
import { syncSchemaDirectory } from '@crombolo/server'
import { dialectUnderTest, migratedSqlite } from './support/db.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const BLOCK = { ...PAGE, element: true }
const GRID = 'Umbraco.BlockGrid'

let s: OperationsSite
beforeAll(async () => {
  // No watcher: it would sync a file changed here in the middle of a test, which `synced` does itself.
  s = await operationsSite({ config: { development: false } })
})
afterAll(() => s.close())

interface Area {
  key: string
  alias: string
  [setting: string]: unknown
}
interface Layout {
  contentKey: string
  areas: Array<{ key: string; items: Layout[] }>
}
interface Grid {
  layout: Record<string, Layout[]>
  contentData: Array<{ key: string; contentTypeKey: string; values: unknown[] }>
  settingsData: unknown[]
  expose: unknown[]
}

const block = (contentTypeKey: string, text?: string) => ({
  key: crypto.randomUUID(),
  contentTypeKey,
  values:
    text === undefined
      ? []
      : [
          {
            alias: 'words',
            culture: null,
            segment: null,
            value: text,
            editorAlias: 'Umbraco.TextBox',
          },
        ],
})
/** A row with a block in each area, each saying which it was put in. */
const rowOf = (
  row: string,
  quote: string,
  areas: ReadonlyArray<readonly [string, string]>,
): Grid => {
  const holder = block(row)
  const inside = areas.map(([, text]) => block(quote, text))
  const contentData = [holder, ...inside]
  return {
    layout: {
      [GRID]: [
        {
          contentKey: holder.key,
          areas: areas.map(([key], i) => ({
            key,
            items: [{ contentKey: inside[i]?.key as string, areas: [] }],
          })),
        },
      ],
    },
    contentData,
    settingsData: [],
    expose: contentData.map((c) => ({ contentKey: c.key, culture: null, segment: null })),
  }
}

/** A row type with two areas in a grid, made as the back office makes them, and a page of it. */
async function grid(workspace?: string, aliases: readonly string[] = ['left', 'right']) {
  const quote = await makeType(s, BLOCK, workspace)
  const rowName = s.fresh('Row')
  const rowAlias = rowName.toLowerCase().replaceAll(' ', '')
  const row = await makeType(s, BLOCK, workspace, {
    name: rowName,
    alias: rowAlias,
    properties: [],
  })
  const areas: Area[] = aliases.map((alias) => ({
    key: crypto.randomUUID(),
    alias,
    columnSpan: 6,
    rowSpan: 1,
  }))
  const id = crypto.randomUUID()
  const name = s.fresh('Grid')
  const alias = name.toLowerCase().replaceAll(' ', '')
  const model = {
    id,
    name,
    parent: null,
    editorAlias: GRID,
    editorUiAlias: 'Umb.PropertyEditorUi.BlockGrid',
    values: [
      { alias: 'gridColumns', value: 12 },
      {
        alias: 'blocks',
        value: [
          { contentElementTypeKey: row, allowAtRoot: true, areas },
          { contentElementTypeKey: quote, allowAtRoot: true, allowInAreas: true },
        ],
      },
    ],
  }
  await s.ok('POST', '/data-type', model, workspace)
  const type = await makeType(s, PAGE, workspace, { properties: [property('grid', 'Grid', id)] })
  const value = rowOf(
    row,
    quote,
    areas.map((a) => [a.key, `in ${a.alias}`] as const),
  )
  const page = s.keyOf(
    await s.ok(
      'POST',
      '/document',
      {
        documentType: { id: type },
        parent: null,
        values: [{ alias: 'grid', culture: null, segment: null, value }],
        variants: [{ culture: null, segment: null, name: s.fresh('With a grid') }],
      },
      workspace,
    ),
  )
  return { quote, row, rowAlias, areas, id, alias, model, type, page }
}
type Made = Awaited<ReturnType<typeof grid>>

const fileOf = (made: Made) => join(s.root, 'components', 'data-types', `${made.alias}.type.ts`)
const areasNow = async (made: Made, workspace?: string): Promise<Area[]> => {
  const { values } = await s.read<{ values: Array<{ alias: string; value: unknown }> }>(
    `/data-type/${made.id}`,
    workspace,
  )
  const blocks = values.find((v) => v.alias === 'blocks')?.value as Array<{ areas?: Area[] }>
  return blocks[0]?.areas ?? []
}
const gridOf = async (page: string, workspace?: string) =>
  (
    await s.read<{ values: Array<{ alias: string; value: Grid }> }>(`/document/${page}`, workspace)
  ).values.find((v) => v.alias === 'grid')?.value as Grid

/** What the editor shows in each area of a row: the text of the blocks whose key the grid has. */
const shownIn = (value: Grid, areas: readonly Area[], row = value.layout[GRID]?.[0]) =>
  Object.fromEntries(
    areas.map(({ key, alias }) => [
      alias,
      (row?.areas ?? [])
        .filter((a) => a.key.toLowerCase() === key.toLowerCase())
        .flatMap((a) => a.items)
        .map(({ contentKey }) => {
          const held = value.contentData.find((c) => c.key === contentKey)
          return (held?.values[0] as { value?: string } | undefined)?.value
        }),
    ]),
  )
const inPlace = { left: ['in left'], right: ['in right'] }
const shown = async (made: Made, workspace?: string) =>
  shownIn(await gridOf(made.page, workspace), await areasNow(made, workspace))

/** A sync that has something to apply. */
async function synced() {
  const settings = join(s.root, 'schema', 'schema.ts')
  const text = readFileSync(settings, 'utf8')
  const major = Number(/version: '(\d+)\./.exec(text)?.[1])
  writeFileSync(settings, text.replace(/version: '[^']+'/, `version: '${major + 1}.0.0'`))
  const { config, db, schema } = s.h.server
  const report = await syncSchemaDirectory(db, config, {
    nodeId: config.nodeId,
    revision: config.schemaRevision,
  })
  expect(report.problems).toEqual([])
  expect(['applied', 'skipped-same']).toContain(report.action)
  if (report.state?.version) schema.nodeState.version = report.state.version
}
/** The file as a release before this one wrote it: its areas without their keys. */
const withoutKeys = (made: Made) => {
  let text = readFileSync(fileOf(made), 'utf8')
  for (const { key } of made.areas) text = text.replace(new RegExp(`\\s*key: '${key}',?`, 'i'), '')
  writeFileSync(fileOf(made), text)
}
const derived = (made: Made, area: string, row = made.rowAlias) => derivedKey(made.id, row, area)
/** The grid as a sync of an earlier release left it, whatever the pages name. */
async function rekeyed(made: Made, areas: ReadonlyArray<Partial<Area> & { alias: string }>) {
  withoutKeys(made)
  const { db } = s.h.server
  const node = await db.q
    .selectFrom('node')
    .select('id')
    .where('unique_id', '=', made.id)
    .executeTakeFirstOrThrow()
  const row = await db.q
    .selectFrom('data_type')
    .select('config')
    .where('node_id', '=', Number(node.id))
    .executeTakeFirstOrThrow()
  const config = JSON.parse(String(row.config)) as { blocks: Array<{ areas?: unknown }> }
  const first = config.blocks[0] as { areas?: unknown }
  first.areas = areas.map((a) => ({
    key: derived(made, a.alias),
    columnSpan: 6,
    rowSpan: 1,
    ...a,
  }))
  await db.q
    .updateTable('data_type')
    .set({ config: JSON.stringify(config) })
    .where('node_id', '=', Number(node.id))
    .execute()
}
const damage = async (made: Made) =>
  (await storedDamage(s.h.server.db)).filter((d) => d.item.key === made.page)

describe(`a grid's areas keep their keys (${dialectUnderTest})`, () => {
  test('one made in the back office is the same after a sync', async () => {
    const made = await grid()
    expect(await shown(made)).toEqual(inPlace)
    await synced()
    expect((await areasNow(made)).map((a) => a.key)).toEqual(made.areas.map((a) => a.key))
    expect(await shown(made)).toEqual(inPlace)
  })

  test('its file says the keys, so another site made from the files has them', async () => {
    const made = await grid()
    const text = readFileSync(fileOf(made), 'utf8')
    for (const { key } of made.areas) expect(text).toContain(key)
    const db = await migratedSqlite()
    try {
      await ensureBuiltInDataTypes(db)
      const loaded = loadSchemaDirectory(join(s.root, 'schema'), {
        componentsDir: join(s.root, 'components'),
      })
      const node = { nodeId: 'other', version: loaded.set.version, revision: 'r' }
      const report = await syncSchema(db, loaded, node, { mode: 'production' })
      expect(report.problems).toEqual([])
      const there = await new DataTypeRepository(db).byKey(made.id)
      const blocks = there?.values.find((v) => v.alias === 'blocks')?.value as Array<{
        areas: Area[]
      }>
      expect(blocks[0]?.areas.map((a) => a.key)).toEqual(made.areas.map((a) => a.key))
    } finally {
      await db.close()
    }
  })

  test('a file an earlier release wrote is given the keys the site has', async () => {
    const made = await grid()
    withoutKeys(made)
    await synced()
    expect(await shown(made)).toEqual(inPlace)
    const text = readFileSync(fileOf(made), 'utf8')
    for (const { key } of made.areas) expect(text).toContain(key)
  })

  test('one with derived keys has none in its file, and its pages follow a key the file is given', async () => {
    const made = await grid()
    await rekeyed(made, [{ alias: 'left' }, { alias: 'right' }])
    const now = await gridOf(made.page)
    const page = await s.read<{ values: unknown[] }>(`/document/${made.page}`)
    await s.ok('PUT', `/document/${made.page}`, {
      ...page,
      values: [{ alias: 'grid', culture: null, segment: null, value: now }],
    })
    await synced()
    for (const area of ['left', 'right'])
      expect(readFileSync(fileOf(made), 'utf8')).not.toContain(derived(made, area))
    // The file another site wrote, with the keys that one has.
    const text = readFileSync(fileOf(made), 'utf8')
    writeFileSync(
      fileOf(made),
      made.areas.reduce(
        (all, a) => all.replace(`alias: '${a.alias}'`, `key: '${a.key}', alias: '${a.alias}'`),
        text,
      ),
    )
    await synced()
    expect((await areasNow(made)).map((a) => a.key)).toEqual(made.areas.map((a) => a.key))
    expect(await shown(made)).toEqual(inPlace)
  })
})

describe(`a rename keeps what is in the areas (${dialectUnderTest})`, () => {
  test('of a block type, on a site made from the files too', async () => {
    const made = await grid()
    await rekeyed(made, [{ alias: 'left' }, { alias: 'right' }])
    const { set } = loadSchemaDirectory(join(s.root, 'schema'), {
      componentsDir: join(s.root, 'components'),
    })
    const renamed = renameType(set, 'document', made.rowAlias, `${made.rowAlias}New`)
    if (!renamed.ok) throw new Error(renamed.reason)
    const areas = renamed.set.dataTypes.find((d) => d.alias === made.alias)?.blocks?.[0]?.areas
    expect(areas?.map((a) => a.key)).toEqual([derived(made, 'left'), derived(made, 'right')])
  })

  test('of an area, in the back office', async () => {
    const made = await grid()
    await s.ok('PUT', `/data-type/${made.id}`, {
      ...made.model,
      values: made.model.values.map((v) =>
        v.alias === 'blocks'
          ? {
              ...v,
              value: (v.value as Array<{ areas?: Area[] }>).map((b) => ({
                ...b,
                ...(b.areas
                  ? {
                      areas: b.areas.map((a) => (a.alias === 'left' ? { ...a, alias: 'main' } : a)),
                    }
                  : {}),
              })),
            }
          : v,
      ),
    })
    await synced()
    expect(await shown(made)).toEqual({ main: ['in left'], right: ['in right'] })
  })

  test('of an area, in its file', async () => {
    const made = await grid()
    await rekeyed(made, [{ alias: 'left' }, { alias: 'right' }])
    const text = readFileSync(fileOf(made), 'utf8')
    writeFileSync(fileOf(made), text.replace("alias: 'left'", "alias: 'main'"))
    await synced()
    expect(await shown(made)).toEqual({ main: ['in left'], right: ['in right'] })
  })
})

describe(`a workspace's own copy (${dialectUnderTest})`, () => {
  test('of a grid of Main’s, and one made there, through the publish', async () => {
    const here = await s.opened()
    const main = await grid()
    const there = await grid(here)
    await s.ok('PUT', `/data-type/${main.id}`, { ...main.model, name: s.fresh('Changed') }, here)
    for (const made of [main, there]) {
      expect((await areasNow(made, here)).map((a) => a.key)).toEqual(made.areas.map((a) => a.key))
      expect(await shown(made, here)).toEqual(inPlace)
    }
    await s.publishing(here)
    await synced()
    for (const made of [main, there]) {
      expect((await areasNow(made)).map((a) => a.key)).toEqual(made.areas.map((a) => a.key))
      expect(await shown(made)).toEqual(inPlace)
    }
  })
})

describe(`a page with keys the grid no longer has (${dialectUnderTest})`, () => {
  test('gets its blocks back where a sync gave the areas other keys', async () => {
    const made = await grid()
    await rekeyed(made, [{ alias: 'left' }, { alias: 'right' }])
    expect(await shown(made)).toEqual(inPlace)
    expect(await damage(made)).toEqual([])
  })

  test('in a grid that is a field of a block too', async () => {
    const made = await grid()
    const holder = await makeType(s, BLOCK, undefined, {
      properties: [property('inner', 'Inner', made.id)],
    })
    const id = crypto.randomUUID()
    await s.ok('POST', '/data-type', {
      id,
      name: s.fresh('List'),
      parent: null,
      editorAlias: 'Umbraco.BlockList',
      editorUiAlias: 'Umb.PropertyEditorUi.BlockList',
      values: [{ alias: 'blocks', value: [{ contentElementTypeKey: holder }] }],
    })
    const type = await makeType(s, PAGE, undefined, { properties: [property('grid', 'List', id)] })
    const inner = await gridOf(made.page)
    const outer = block(holder)
    const value = {
      layout: { 'Umbraco.BlockList': [{ contentKey: outer.key }] },
      contentData: [
        {
          ...outer,
          values: [
            { alias: 'inner', culture: null, segment: null, value: inner, editorAlias: GRID },
          ],
        },
      ],
      settingsData: [],
      expose: [{ contentKey: outer.key, culture: null, segment: null }],
    }
    const page = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: null,
        values: [{ alias: 'grid', culture: null, segment: null, value }],
        variants: [{ culture: null, segment: null, name: s.fresh('With a grid within') }],
      }),
    )
    await rekeyed(made, [{ alias: 'left' }, { alias: 'right' }])
    const held = (await gridOf(page)).contentData[0]?.values[0] as { value: Grid }
    expect(shownIn(held.value, await areasNow(made))).toEqual(inPlace)
    expect((await storedDamage(s.h.server.db)).filter((d) => d.item.key === page)).toEqual([])
  })

  test('is named by the check where the area can’t be told, and its blocks are left', async () => {
    const made = await grid()
    await rekeyed(made, [{ alias: 'left' }])
    const left = await gridOf(made.page)
    expect(left.layout[GRID]?.[0]?.areas.flatMap((a) => a.items)).toHaveLength(2)
    expect((await damage(made)).map((d) => d.kind)).toEqual(['area-gone'])
    // What the other tests' look at the site would find.
    await s.ok('PUT', `/document/${made.page}/move-to-recycle-bin`)
  })
})
