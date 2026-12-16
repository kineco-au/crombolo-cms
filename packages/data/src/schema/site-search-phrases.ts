/**
 * Migration 129 — what visitors search for (story 603): a count for each phrase, language
 * and day. Every group with Content is given Insights, the section the list is in.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_COMMERCE_ID_TOKENS } from './commerce-id-tokens.ts'

export const STATE_SITE_SEARCH_PHRASES = '{7b2d4e68-0129-4c5a-9f13-8e6a1d3c0129}'

export const siteSearchPhrasesMigration: Migration = {
  from: STATE_COMMERCE_ID_TOKENS,
  to: STATE_SITE_SEARCH_PHRASES,
  name: 'AddSiteSearchPhrases',
  kind: 'expand',
  release: '0.103.0',
  async up(db: Db) {
    const t = db.dialect.types
    const count = sql.raw(t.integer)
    await db.q.schema
      .createTable('site_search_phrase')
      .addColumn('day', sql.raw(t.varchar(10)), (c) => c.notNull())
      .addColumn('culture', sql.raw(t.varchar(35)), (c) => c.notNull())
      .addColumn('phrase', sql.raw(t.varchar(100)), (c) => c.notNull())
      .addColumn('typed', sql.raw(t.varchar(100)), (c) => c.notNull())
      .addColumn('searched', count, (c) => c.notNull())
      .addColumn('results', count, (c) => c.notNull())
      .addColumn('nothing', count, (c) => c.notNull())
      .addColumn('nothing_filtered', count, (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_site_search_phrase', ['day', 'culture', 'phrase'])
      .execute()
    await db.q
      .insertInto('user_group_section')
      .columns(['user_group_id', 'app_alias'])
      .expression((eb) =>
        eb
          .selectFrom('user_group_section as held')
          .select(['held.user_group_id', eb.val('insights').as('app_alias')])
          .where('held.app_alias', '=', 'content')
          .where((w) =>
            w.not(
              w.exists(
                w
                  .selectFrom('user_group_section as has')
                  .select('has.app_alias')
                  .whereRef('has.user_group_id', '=', 'held.user_group_id')
                  .where('has.app_alias', '=', 'insights'),
              ),
            ),
          ),
      )
      .execute()
  },
}
