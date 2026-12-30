/**
 * Story 832's measurement: counting what a plan takes from pages, on a site of
 * CROMBOLO_BENCH_PAGES pages (100,000 by default) in three languages, half of them holding blocks.
 * Its rows are written straight into the tables. docs/testing.md holds the figures.
 */
import { expect, test } from 'bun:test'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  countAffected,
  type Db,
  DbDate,
  type TakenAway,
} from '@crombolo/data'
import { dialectUnderTest } from '../support/db.ts'
import { signedInServer, V1 } from '../support/harness.ts'
import { countingQueries } from '../support/query-count.ts'

const PAGES = Number(Bun.env.CROMBOLO_BENCH_PAGES ?? 100_000)
const LANGUAGES = ['en-US', 'da-DK', 'de-DE']
const BLOCKS = 12
/** How long, and how much memory, the slowest count may take on this many pages. */
const BUDGET_MS = 30_000
const BUDGET_MB = 200

const PROSE = 'The harbour wakes before the town does, and the boats are out by five. '.repeat(8)

async function inserted(db: Db, table: string, rows: Array<Record<string, unknown>>) {
  for (let i = 0; i < rows.length; i += 500)
    await db.q
      .insertInto(table as 'node')
      .values(rows.slice(i, i + 500) as never)
      .execute()
}

test(`what a plan takes from ${PAGES} pages (${dialectUnderTest})`, async () => {
  const h = await signedInServer({ eachPublished: true })
  const { db } = h.server
  for (const isoCode of LANGUAGES.slice(1))
    expect(
      (
        await h.post(`${V1}/language`, {
          isoCode,
          name: isoCode,
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        })
      ).status,
    ).toBe(201)
  const dataType = async (editor: string) =>
    (
      await db.q
        .selectFrom('data_type as d')
        .innerJoin('node as n', 'n.id', 'd.node_id')
        .select('n.unique_id')
        .where('d.editor_alias', '=', editor)
        .executeTakeFirstOrThrow()
    ).unique_id
  const textbox = await dataType('Umbraco.TextBox')
  const property = (alias: string, type: string, sortOrder: number) => ({
    id: crypto.randomUUID(),
    container: null,
    sortOrder,
    alias,
    name: alias,
    description: null,
    dataType: { id: type },
    variesByCulture: alias === 'title',
    variesBySegment: false,
    validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
    appearance: { labelOnTop: false },
  })
  const type = async (alias: string, isElement: boolean, properties: unknown[]) => {
    const key = crypto.randomUUID()
    const made = await h.post(`${V1}/document-type`, {
      id: key,
      alias,
      name: alias,
      description: null,
      icon: 'icon-document',
      allowedAsRoot: !isElement,
      variesByCulture: !isElement,
      variesBySegment: false,
      isElement,
      containers: [],
      allowedTemplates: [],
      defaultTemplate: null,
      cleanup: { preventCleanup: false },
      allowedDocumentTypes: [],
      compositions: [],
      collection: null,
      properties,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return key
  }
  const richText = await dataType('Umbraco.RichText')
  const quote = await type('quote', true, [
    property('words', textbox, 0),
    property('source', textbox, 1),
  ])
  await type('unusedBlock', true, [property('words', textbox, 0)])
  const page = await type('measured', false, [
    property('title', textbox, 0),
    property('summary', textbox, 1),
    property('body', richText, 2),
  ])
  const aggregate = await new ContentTypeRepository(db).byKey(page)
  expect(aggregate).toBeDefined()
  const typeId = Number(
    (
      await db.q
        .selectFrom('node')
        .select('id')
        .where('unique_id', '=', page)
        .executeTakeFirstOrThrow()
    ).id,
  )
  const ids = new Map(
    (
      await db.q
        .selectFrom('property_type')
        .select(['id', 'alias'])
        .where('content_type_id', '=', typeId)
        .execute()
    ).map((p) => [String(p.alias), Number(p.id)]),
  )
  const languageIds = (await db.q.selectFrom('language').select('id').execute()).map((l) =>
    Number(l.id),
  )
  const stateId = Number(
    (
      await db.q
        .selectFrom('schema_state')
        .select((eb) => eb.fn.max('id').as('id'))
        .executeTakeFirstOrThrow()
    ).id,
  )
  const [yes, no] = [true, false].map((v) => db.dialect.boolValue(v)) as [boolean, boolean]
  const date = DbDate.toDb(new Date())
  const body = (n: number) => {
    const contentData = Array.from({ length: BLOCKS }, (_, i) => ({
      key: crypto.randomUUID(),
      contentTypeKey: quote,
      values: [
        {
          alias: 'words',
          culture: null,
          segment: null,
          editorAlias: 'Umbraco.TextBox',
          value: PROSE,
        },
        ...(n % 4 === 1 && i === BLOCKS - 1
          ? [
              {
                alias: 'source',
                culture: null,
                segment: null,
                editorAlias: 'Umbraco.TextBox',
                value: 'Ada',
              },
            ]
          : []),
      ],
    }))
    return JSON.stringify({
      markup: '<p></p>',
      blocks: {
        layout: { 'Umbraco.RichText': contentData.map((c) => ({ contentKey: c.key })) },
        contentData,
        settingsData: [],
        expose: contentData.map((c) => ({ contentKey: c.key, culture: null, segment: null })),
      },
    })
  }
  const first =
    Number(
      (
        await db.q
          .selectFrom('node')
          .select((eb) => eb.fn.max('id').as('id'))
          .executeTakeFirstOrThrow()
      ).id,
    ) + 1
  for (let at = 0; at < PAGES; at += 1000) {
    const some = Array.from({ length: Math.min(1000, PAGES - at) }, (_, i) => first + at + i)
    await db.transaction(async (tx) => {
      await inserted(
        tx,
        'node',
        some.map((id) => ({
          id,
          unique_id: crypto.randomUUID(),
          parent_id: -1,
          level: 1,
          path: `-1,${id}`,
          sort_order: id,
          trashed: no,
          text: `Page ${id}`,
          node_object_type: ObjectTypes.Document,
          create_date: date,
        })),
      )
      await inserted(
        tx,
        'content',
        some.map((id) => ({ node_id: id, content_type_id: typeId })),
      )
      await inserted(
        tx,
        'document',
        some.map((id) => ({ node_id: id, published: id % 3 ? yes : no, edited: no })),
      )
      await inserted(
        tx,
        'content_version',
        some.map((id) => ({
          id,
          node_id: id,
          version_date: date,
          current: yes,
          text: `Page ${id}`,
          prevent_cleanup: no,
        })),
      )
      const row = (id: number, alias: string, held: Record<string, unknown>) => ({
        node_id: id,
        property_type_id: ids.get(alias),
        language_id: null,
        event_id: id,
        schema_state_id: stateId,
        is_current: yes,
        varchar_value: null,
        text_value: null,
        ...held,
      })
      await inserted(
        tx,
        'property_value',
        some.flatMap((id) => [
          ...languageIds.flatMap((language_id) =>
            // Two versions before the current one.
            [no, no, yes].map((is_current, n) =>
              row(id, 'title', { language_id, is_current, varchar_value: `Page ${id} ${n}` }),
            ),
          ),
          row(id, 'summary', { varchar_value: 'A summary of the page.' }),
          ...(id % 2 ? [row(id, 'body', { text_value: body(id) })] : []),
        ]),
      )
    })
  }
  const asks: Record<string, TakenAway[]> = {
    'one field': [{ what: 'property', type: 'measured', property: 'summary' }],
    'a field that varies by language': [{ what: 'property', type: 'measured', property: 'title' }],
    'a type': [{ what: 'type', type: 'measured' }],
    'a field no longer varying': [
      { what: 'property', type: 'measured', property: 'title', losing: 'languages' },
    ],
    'a language': [{ what: 'language', language: 'da-DK' }],
    'a block’s field': [{ what: 'property', type: 'quote', property: 'source' }],
    'a block no page holds': [{ what: 'type', type: 'unusedBlock' }],
  }
  asks['all of them'] = Object.values(asks).flat()
  const measured: Record<string, unknown>[] = []
  for (const [name, asked] of Object.entries(asks)) {
    Bun.gc(true)
    const before = process.memoryUsage().rss
    let peak = before
    const watching = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss)
    }, 5)
    const started = performance.now()
    const { result, count } = await countingQueries(db, () => countAffected(db, asked))
    const ms = Math.round(performance.now() - started)
    clearInterval(watching)
    const mb = Math.round((peak - before) / 1024 ** 2)
    measured.push({ name, ms, mb, queries: count.reads, pages: result[0]?.pages })
    expect(ms, name).toBeLessThan(BUDGET_MS)
    expect(mb, name).toBeLessThan(BUDGET_MB)
  }
  console.table(measured)
}, 600_000)
