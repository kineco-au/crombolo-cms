/**
 * Story 599's measurement: saving a type whose property starts varying by language, then
 * stops, and story 628's, the type itself starting to, on a site of CROMBOLO_BENCH_PAGES pages (10,000 by default) published in three
 * languages. docs/data-model.md, "When a type changes", holds the figures.
 */
import { expect, test } from 'bun:test'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { dialectUnderTest } from '../support/db.ts'
import { signedInServer, V1 } from '../support/harness.ts'

const PAGES = Number(Bun.env.CROMBOLO_BENCH_PAGES ?? 10_000)
const LANGUAGES = ['en-US', 'da-DK', 'de-DE']

test(`a property's language setting changed on ${PAGES} pages (${dialectUnderTest})`, async () => {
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
  const dataType = (
    await db.q
      .selectFrom('data_type as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .select('n.unique_id')
      .where('d.editor_alias', '=', 'Umbraco.TextBox')
      .executeTakeFirstOrThrow()
  ).unique_id
  const key = crypto.randomUUID()
  const property = {
    id: crypto.randomUUID(),
    container: null,
    sortOrder: 0,
    alias: 'title',
    name: 'Title',
    description: null,
    dataType: { id: dataType },
    variesByCulture: false,
    variesBySegment: false,
    validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
    appearance: { labelOnTop: false },
  }
  const made = await h.post(`${V1}/document-type`, {
    id: key,
    alias: 'measured',
    name: 'Measured',
    description: null,
    icon: 'icon-document',
    allowedAsRoot: true,
    variesByCulture: true,
    variesBySegment: false,
    isElement: false,
    containers: [],
    allowedTemplates: [],
    defaultTemplate: null,
    cleanup: { preventCleanup: false },
    allowedDocumentTypes: [],
    compositions: [],
    collection: null,
    properties: [property],
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const docs = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  for (let at = 0; at < PAGES; at += 100)
    await docs.atomically(async (repo) => {
      for (let i = at; i < Math.min(PAGES, at + 100); i++) {
        const page = await repo.create({
          key: crypto.randomUUID(),
          contentTypeKey: key,
          parentKey: null,
          componentKey: null,
          variants: LANGUAGES.map((culture) => ({ culture, segment: null, name: `Page ${i}` })),
          values: [{ alias: 'title', culture: null, segment: null, value: `Title ${i}` }],
        })
        await repo.publish(page.key, LANGUAGES)
      }
    })
  const types = new ContentTypeRepository(db)
  const change = async (variesByCulture: boolean, typeVaries = true) => {
    const type = await types.byKey(key)
    if (!type) throw new Error('no type')
    const started = performance.now()
    await types.save({
      ...type,
      variesByCulture: typeVaries,
      properties: type.properties.map((p) => ({ ...p, variesByCulture })),
    })
    return Math.round(performance.now() - started)
  }
  const current = async () =>
    Number(
      (
        await db.q
          .selectFrom('property_value')
          .select((eb) => eb.fn.countAll().as('n'))
          .where('is_current', '=', db.dialect.boolValue(true) as boolean)
          .executeTakeFirst()
      )?.n,
    )
  const varying = await change(true)
  expect(await current()).toBe(PAGES * LANGUAGES.length)
  const shared = await change(false)
  expect(await current()).toBe(PAGES)
  await change(false, false)
  await db.q.deleteFrom('document_culture_variation').execute()
  await db.q.deleteFrom('content_version_culture_variation').execute()
  const started = await change(true)
  const live = await db.q
    .selectFrom('document_culture_variation')
    .select('id')
    .where('published', '=', db.dialect.boolValue(true) as boolean)
    .execute()
  expect(live.length).toBe(PAGES)
  console.log(
    `${dialectUnderTest}: by language ${varying} ms, shared ${shared} ms, the type itself ${started} ms`,
  )
  await db.close()
}, 600_000)
