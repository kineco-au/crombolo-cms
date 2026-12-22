/**
 * Migration 153 — every open workspace holds Main's actions (story 722): its rows under
 * `components/actions/` go, a copy hidden since story 645 among them, changed or not, and
 * Main's are listed in their place from the site's list where it is kept. Where it is not, the
 * workspace follows Main's on its next request. A workspace holding a staged change keeps the
 * change's own. docs/workspaces.md.
 */
import type { ExpressionBuilder } from 'kysely'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_PAGE_REQUESTS_REMOVED } from './page-requests-removed.ts'

export const STATE_WORKSPACE_ACTIONS = '{8b3e61d4-0153-4c2a-9f7e-2d5a0c8e0153}'

/** An action module's key, as `isActionPath` reads one. */
const isActionModule =
  (column: 'path' | 's.path') =>
  // biome-ignore lint/suspicious/noExplicitAny: one filter for both tables' path column
  (eb: ExpressionBuilder<any, any>) =>
    eb.and([
      eb(column, 'like', 'components/actions/%'),
      eb(column, 'not like', '%.d.ts'),
      eb.or(['.ts', '.tsx', '.js', '.jsx'].map((e) => eb(column, 'like', `%${e}`))),
    ])

/** The open workspaces a migration gives Main's actions: none holding a staged change. */
const openWorkspaces = (db: Db) =>
  db.q
    .selectFrom('workspace')
    .select('id')
    .where('state', '=', 'open')
    .where('staged_changes', 'is', null)

export const workspaceActionsMigration: Migration = {
  from: STATE_PAGE_REQUESTS_REMOVED,
  to: STATE_WORKSPACE_ACTIONS,
  name: 'GiveWorkspacesMainsActions',
  kind: 'expand',
  release: '0.108.0',
  async up(db: Db) {
    await db.q
      .deleteFrom('workspace_file')
      .where('workspace_id', 'in', openWorkspaces(db))
      .where(isActionModule('path'))
      .execute()
    await db.q
      .insertInto('workspace_file')
      .columns(['workspace_id', 'path', 'base_hash', 'hash'])
      .expression(
        db.q
          .selectFrom(['workspace as w', 'site_file as s'])
          .select(['w.id', 's.path', 's.hash as base_hash', 's.hash'])
          .where('w.id', 'in', openWorkspaces(db))
          .where(isActionModule('s.path')),
      )
      .execute()
  },
}
