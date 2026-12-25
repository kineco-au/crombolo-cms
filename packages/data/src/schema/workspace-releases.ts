/**
 * Migration 168 — releases (story 790): workspaces that go live together, by name, with the time a
 * release goes live. Every group with Content is given Releases, the section they are in.
 * docs/workspaces.md, "Releases".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_SCHEDULED_CLASHES } from './scheduled-clashes.ts'

export const STATE_WORKSPACE_RELEASES = '{2f8a6d15-0168-4c97-b3e4-7a1c9d5e0168}'

export const workspaceReleasesMigration: Migration = {
  from: STATE_SCHEDULED_CLASHES,
  to: STATE_WORKSPACE_RELEASES,
  name: 'AddWorkspaceReleases',
  kind: 'expand',
  release: '0.111.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('workspace_release')
      .addColumn('id', raw(t.identity))
      .addColumn('key', raw(t.uuid), (c) => c.notNull())
      .addColumn('name', raw(t.varchar(255)), (c) => c.notNull())
      // Its name while it is open, as two are told apart: null once it is published.
      .addColumn('open_name', raw(t.varchar(255)))
      .addColumn('state', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('created_by', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('created_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('published_by', raw(t.varchar(64)))
      .addColumn('published_at', raw(t.timestamp))
      .addColumn('change_key', raw(t.varchar(64)))
      .addColumn('go_live_at', raw(t.timestamp))
      .addColumn('go_live_state', raw(t.varchar(16)))
      .addColumn('go_live_by', raw(t.varchar(64)))
      .addColumn('go_live_set_at', raw(t.timestamp))
      .addColumn('go_live_token', raw(t.varchar(64)))
      .addColumn('go_live_reason', raw(t.text))
      .addColumn('go_live_about', raw(t.text))
      .addColumn('go_live_told', raw(t.text))
      .addColumn('go_live_trial', raw(t.varchar(16)))
      .addColumn('go_live_checked_at', raw(t.timestamp))
      .addColumn('go_live_claim', raw(t.varchar(64)))
      .addColumn('go_live_claimed_at', raw(t.timestamp))
      .execute()
    await db.q.schema
      .createIndex('ux_workspace_release_key')
      .unique()
      .on('workspace_release')
      .column('key')
      .execute()
    await db.q.schema
      .createIndex('ux_workspace_release_open_name')
      .unique()
      .on('workspace_release')
      .column('open_name')
      .execute()
    // On the workspace's own row, so it is in one release at most.
    const ops = schemaOps(db)
    await ops.addColumn('workspace', 'release_id', t.integer)
    await ops.addColumn('workspace', 'release_added_at', t.timestamp)
    await db.q
      .insertInto('user_group_section')
      .columns(['user_group_id', 'app_alias'])
      .expression((eb) =>
        eb
          .selectFrom('user_group_section as held')
          .select(['held.user_group_id', eb.val('releases').as('app_alias')])
          .where('held.app_alias', '=', 'site')
          .where((w) =>
            w.not(
              w.exists(
                w
                  .selectFrom('user_group_section as has')
                  .select('has.app_alias')
                  .whereRef('has.user_group_id', '=', 'held.user_group_id')
                  .where('has.app_alias', '=', 'releases'),
              ),
            ),
          ),
      )
      .execute()
  },
}
