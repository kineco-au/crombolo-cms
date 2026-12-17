/**
 * Migration 130 — pages whose type started varying by language before story 628, which were
 * left in no language. Each is given the default one: its name, and live in it where it was
 * live. One with another language since, whose default one was lost, gets its name back as a
 * draft, as the site has been without it. It only adds rows.
 */
import { ContentVariation, ENVIRONMENT_VARIATION } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_SITE_SEARCH_PHRASES } from './site-search-phrases.ts'

export const STATE_DEFAULT_LANGUAGE_PAGES = '{4d8f1b36-0130-4a7e-b2c5-9e3f5d7a0130}'

const BY_LANGUAGE = [ContentVariation.Culture, ContentVariation.CultureAndSegment].flatMap(
  (flags) => [flags, flags | ENVIRONMENT_VARIATION],
)

export const defaultLanguagePagesMigration: Migration = {
  from: STATE_SITE_SEARCH_PHRASES,
  to: STATE_DEFAULT_LANGUAGE_PAGES,
  name: 'AddDefaultLanguagePages',
  kind: 'expand',
  release: '0.103.0',
  async up(db: Db) {
    const yes = db.dialect.boolValue(true) as boolean
    const no = db.dialect.boolValue(false) as boolean

    /** Pages that vary by language, with their newest version and the default language. */
    const pages = db.q
      .selectFrom('document as d')
      .innerJoin('content as c', 'c.node_id', 'd.node_id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .innerJoin('language as l', (join) => join.on('l.is_default', '=', yes))
      .innerJoin(
        (eb) =>
          eb
            .selectFrom('content_version as v')
            .innerJoin('document_version as dv', 'dv.id', 'v.id')
            .select((e) => ['v.node_id', e.fn.max('v.id').as('id')])
            .where('v.workspace_id', 'is', null)
            .groupBy('v.node_id')
            .as('newest'),
        (join) => join.onRef('newest.node_id', '=', 'd.node_id'),
      )
      .innerJoin('content_version as head', 'head.id', 'newest.id')
      .leftJoin(
        (eb) =>
          eb
            .selectFrom('content_version as v')
            .innerJoin('document_version as dv', 'dv.id', 'v.id')
            .innerJoin('document as of', 'of.node_id', 'v.node_id')
            .select((e) => ['v.node_id', e.fn.max('v.id').as('id')])
            .where('v.workspace_id', 'is', null)
            .where('dv.published', '=', yes)
            .where('of.published', '=', yes)
            .groupBy('v.node_id')
            .as('served'),
        (join) => join.onRef('served.node_id', '=', 'd.node_id'),
      )
      .leftJoin('content_version as live', 'live.id', 'served.id')
      .where('ct.variations', 'in', BY_LANGUAGE)

    const inNone = pages.where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom('document_culture_variation as held')
            .select('held.id')
            .whereRef('held.node_id', '=', 'd.node_id'),
        ),
      ),
    )
    // Its versions first: the page's own row, written last, is what ends `inNone`.
    await db.q
      .insertInto('content_version_language')
      .columns(['version_id', 'language_id'])
      .expression(
        inNone
          .where('live.id', 'is not', null)
          .select((eb) => [eb.ref('live.id').$notNull().as('version_id'), 'l.id as language_id']),
      )
      .onConflict((conflict) => conflict.columns(['version_id', 'language_id']).doNothing())
      .execute()
    for (const version of ['live', 'head'] as const)
      await db.q
        .insertInto('content_version_culture_variation')
        .columns(['version_id', 'language_id', 'name', 'date'])
        .expression(
          inNone
            .where(`${version}.id`, 'is not', null)
            .where(({ not, exists, selectFrom }) =>
              not(
                exists(
                  selectFrom('content_version_culture_variation as named')
                    .select('named.id')
                    .whereRef('named.version_id', '=', `${version}.id`),
                ),
              ),
            )
            .select((eb) => [
              eb.ref(`${version}.id`).$notNull().as('version_id'),
              'l.id as language_id',
              eb.fn.coalesce(`${version}.text`, eb.val('')).as('name'),
              eb.ref(`${version}.version_date`).$notNull().as('date'),
            ]),
        )
        .execute()
    await db.q
      .insertInto('document_culture_variation')
      .columns([
        'node_id',
        'language_id',
        'name',
        'available',
        'edited',
        'published',
        'published_event_id',
        'published_name',
      ])
      .expression(
        inNone.select((eb) => [
          'd.node_id',
          'l.id as language_id',
          'head.text as name',
          eb.val(yes).as('available'),
          'd.edited',
          'd.published',
          'live.id as published_event_id',
          'live.text as published_name',
        ]),
      )
      .execute()

    // Put in another language since: it was written in none once, and has text in the default one.
    await db.q
      .insertInto('document_culture_variation')
      .columns(['node_id', 'language_id', 'name', 'available', 'edited', 'published'])
      .expression(
        pages
          .innerJoin(
            (eb) =>
              eb
                .selectFrom('content_version as v')
                .innerJoin('document_version as dv', 'dv.id', 'v.id')
                .select((e) => ['v.node_id', e.fn.max('v.id').as('id')])
                .where('v.workspace_id', 'is', null)
                .where(({ not, exists, selectFrom }) =>
                  not(
                    exists(
                      selectFrom('content_version_culture_variation as named')
                        .select('named.id')
                        .whereRef('named.version_id', '=', 'v.id'),
                    ),
                  ),
                )
                .groupBy('v.node_id')
                .as('unnamed'),
            (join) => join.onRef('unnamed.node_id', '=', 'd.node_id'),
          )
          .innerJoin('content_version as was', 'was.id', 'unnamed.id')
          .where(({ not, exists, selectFrom }) =>
            not(
              exists(
                selectFrom('document_culture_variation as held')
                  .select('held.id')
                  .whereRef('held.node_id', '=', 'd.node_id')
                  .whereRef('held.language_id', '=', 'l.id'),
              ),
            ),
          )
          .where(({ exists, selectFrom }) =>
            exists(
              selectFrom('property_value as pv')
                .select('pv.id')
                .whereRef('pv.node_id', '=', 'd.node_id')
                .whereRef('pv.language_id', '=', 'l.id')
                .where('pv.workspace_id', 'is', null)
                .where('pv.is_current', '=', yes),
            ),
          )
          .select((eb) => [
            'd.node_id',
            'l.id as language_id',
            'was.text as name',
            eb.val(yes).as('available'),
            eb.val(yes).as('edited'),
            eb.val(no).as('published'),
          ]),
      )
      .execute()
  },
}
