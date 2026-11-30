/**
 * Migration 115 — a publish keeps a page's name in each language (story 470). A publish
 * wrote its version without them, so a workspace begun on it read every name as empty and
 * took a rename for a conflict, and search found no name in another language. Each such
 * version is given the names of the latest version before it that has them, which are the
 * names it published: names change only when a page is saved. One statement, so the plan
 * can show it; it only adds rows.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_PUSH_DECISION_COMMENTS } from './push-decision-comments.ts'

export const STATE_PUBLISH_VERSION_NAMES = '{5c2a8e71-0115-4b3d-9f46-7d1e0a2c0115}'

export const publishVersionNamesMigration: Migration = {
  from: STATE_PUSH_DECISION_COMMENTS,
  to: STATE_PUBLISH_VERSION_NAMES,
  name: 'AddPublishVersionNames',
  kind: 'expand',
  release: '0.88.0',
  async up(db: Db) {
    await db.q
      .insertInto('content_version_culture_variation')
      .columns(['version_id', 'language_id', 'name', 'date', 'available_user_id'])
      .expression(
        db.q
          .selectFrom('content_version as p')
          .innerJoin('content_version_culture_variation as src', (join) =>
            join.on((eb) =>
              eb(
                'src.version_id',
                '=',
                eb
                  .selectFrom('content_version as before')
                  .select((b) => b.fn.max('before.id').as('id'))
                  .whereRef('before.node_id', '=', 'p.node_id')
                  .where('before.workspace_id', 'is', null)
                  .whereRef('before.id', '<', 'p.id')
                  .where(({ exists, selectFrom }) =>
                    exists(
                      selectFrom('content_version_culture_variation as named')
                        .select('named.id')
                        .whereRef('named.version_id', '=', 'before.id'),
                    ),
                  ),
              ),
            ),
          )
          .where('p.workspace_id', 'is', null)
          .where('p.kind', '=', 'publish')
          .where(({ not, exists, selectFrom }) =>
            not(
              exists(
                selectFrom('content_version_culture_variation as own')
                  .select('own.id')
                  .whereRef('own.version_id', '=', 'p.id'),
              ),
            ),
          )
          .select([
            'p.id as version_id',
            'src.language_id',
            'src.name',
            'src.date',
            'src.available_user_id',
          ]),
      )
      .execute()
  },
}
