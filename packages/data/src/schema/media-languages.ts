/**
 * Migration 172 — media that varies by language (story 581). A media type may say an item
 * missing from a language is left out there; `media_file` holds each file an item is
 * answerable for in any language, while `content.file_url` stays the one it always was.
 *
 * Only a type that already said it varies has anything written here: the files its items hold,
 * and the default language's name for one named in none. docs/data-model.md, "Media by language".
 */
import { ContentVariation, ENVIRONMENT_VARIATION, fileAddress, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { inChunks } from '../read-ahead.ts'
import { STATE_EXTENSION_JOBS } from './extension-jobs.ts'

export const STATE_MEDIA_LANGUAGES = '{e41c7a92-0172-4b5d-9f08-3d6a5c1e0172}'

const BY_LANGUAGE = [ContentVariation.Culture, ContentVariation.CultureAndSegment].flatMap(
  (flags) => [flags, flags | ENVIRONMENT_VARIATION],
)

export const mediaLanguagesMigration: Migration = {
  from: STATE_EXTENSION_JOBS,
  to: STATE_MEDIA_LANGUAGES,
  name: 'AddMediaLanguages',
  kind: 'expand',
  release: '0.113.0',
  async up(db: Db) {
    const raw = (type: string) => sql.raw(type)
    const no = db.dialect.boolValue(false) as boolean
    await db.q.schema
      .alterTable('content_type')
      .addColumn('leave_out_where_missing', raw(db.dialect.types.boolean), (c) =>
        c.notNull().defaultTo(sql.raw(db.dialect.name === 'postgres' ? 'FALSE' : '0')),
      )
      .execute()
    await db.q.schema
      .createTable('media_file')
      .addColumn('node_id', raw(db.dialect.types.integer), (c) =>
        c.notNull().references('node.id').onDelete('cascade'),
      )
      .addColumn('url', raw(db.dialect.types.text), (c) => c.notNull())
      .execute()
    for (const column of ['node_id', 'url'] as const)
      await db.q.schema
        .createIndex(`ix_media_file_${column}`)
        .on('media_file')
        .column(column)
        .execute()
    await keepFiles(db)
    await nameInDefault(db, no)
  },
}

/** Every file the items of a type that already varied hold now, whichever language it is for. */
async function keepFiles(db: Db): Promise<void> {
  const held = await db.q
    .selectFrom('property_value as v')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .innerJoin('content as c', 'c.node_id', 'v.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .select(['v.node_id', 'v.varchar_value', 'v.text_value'])
    .where('n.node_object_type', '=', ObjectTypes.Media)
    .where('ct.variations', 'in', BY_LANGUAGE)
    .where('p.alias', '=', 'umbracoFile')
    .where('v.is_current', '=', db.dialect.boolValue(true) as boolean)
    .execute()
  const rows = new Map<string, { node_id: number; url: string }>()
  for (const row of held) {
    const url = fileAddress(row.text_value ?? row.varchar_value)
    if (url) rows.set(`${row.node_id} ${url}`, { node_id: Number(row.node_id), url })
  }
  for (const some of inChunks([...rows.values()]))
    await db.q.insertInto('media_file').values(some).execute()
}

/** An item named in no language is the default language's, as it has been shown until now. */
async function nameInDefault(db: Db, no: boolean): Promise<void> {
  const yes = db.dialect.boolValue(true) as boolean
  const unnamed = db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .innerJoin('language as l', (join) => join.on('l.is_default', '=', yes))
    .where('n.node_object_type', '=', ObjectTypes.Media)
    .where('n.workspace_id', 'is', null)
    .where('ct.variations', 'in', BY_LANGUAGE)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom('document_culture_variation as held')
            .select('held.id')
            .whereRef('held.node_id', '=', 'c.node_id'),
        ),
      ),
    )
  // Its versions first: its own row, written last, is what ends `unnamed`.
  await db.q
    .insertInto('content_version_culture_variation')
    .columns(['version_id', 'language_id', 'name', 'date'])
    .expression(
      unnamed
        .innerJoin('content_version as v', (join) =>
          join.onRef('v.node_id', '=', 'c.node_id').on('v.current', '=', yes),
        )
        .where(({ not, exists, selectFrom }) =>
          not(
            exists(
              selectFrom('content_version_culture_variation as named')
                .select('named.id')
                .whereRef('named.version_id', '=', 'v.id'),
            ),
          ),
        )
        .select((eb) => [
          eb.ref('v.id').$notNull().as('version_id'),
          'l.id as language_id',
          eb.fn.coalesce('v.text', eb.val('')).as('name'),
          eb.ref('v.version_date').$notNull().as('date'),
        ]),
    )
    .execute()
  await db.q
    .insertInto('document_culture_variation')
    .columns(['node_id', 'language_id', 'name', 'available', 'edited', 'published'])
    .expression(
      unnamed.select((eb) => [
        'c.node_id',
        'l.id as language_id',
        'n.text as name',
        eb.lit(yes).as('available'),
        eb.lit(no).as('edited'),
        eb.lit(no).as('published'),
      ]),
    )
    .execute()
}
