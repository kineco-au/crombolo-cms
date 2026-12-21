/**
 * Migration 151 — every webhook is kept in its environment's database (story 708). A webhook
 * keeps the payload it asks for (`payload`), and its `env:` headers apart from its typed-in
 * secrets (`header_references`), so they need no key to read. An open workspace's copy of a
 * file in `schema/webhooks/` goes from its list, since no workspace holds a webhook;
 * `crombolo upgrade check` names each first (`webhookChangesInWorkspaces`). The step leaves
 * word that `schema/webhooks/` is to be moved in, which the server does once the migrations
 * have run, since only it knows where the site's files are. docs/webhooks.md.
 *
 * Statements only, never a read, so an upgrade can be planned before it runs.
 */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_MERGE_CHOICES } from './merge-choices.ts'

export const STATE_WEBHOOKS_IN_DATABASE = '{3c8e1f4d-0151-4b2a-9d7e-5a1c6b8f0151}'

/** Set by the step, cleared once `schema/webhooks/` has been moved into the database. */
export const WEBHOOK_FILES_TO_MOVE = 'Crombolo.Webhooks.FilesToMove'

const WEBHOOK_FILES = 'schema/webhooks/%'

export const webhooksInDatabaseMigration: Migration = {
  from: STATE_MERGE_CHOICES,
  to: STATE_WEBHOOKS_IN_DATABASE,
  name: 'KeepWebhooksInTheDatabase',
  kind: 'expand',
  release: '0.107.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    await ops.addColumn('webhook', 'payload', db.dialect.types.varchar(16))
    await ops.addColumn('webhook', 'header_references', db.dialect.types.text)
    await db.q
      .deleteFrom('workspace_file')
      .where('path', 'like', WEBHOOK_FILES)
      .where('workspace_id', 'in', (eb) =>
        eb.selectFrom('workspace').select('id').where('state', '=', 'open'),
      )
      .execute()
    await db.q.deleteFrom('key_value').where('key', '=', WEBHOOK_FILES_TO_MOVE).execute()
    await db.q
      .insertInto('key_value')
      .values({ key: WEBHOOK_FILES_TO_MOVE, value: '1', update_date: DbDate.toDb(new Date()) })
      .execute()
  },
}

/** Each open workspace with a change to a webhook file, and the files it changed, by name. */
export async function webhookChangesInWorkspaces(
  db: Db,
): Promise<Array<{ workspace: string; files: string[] }>> {
  const rows = await db.q
    .selectFrom('workspace_file as f')
    .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
    .select(['w.name', 'f.path', 'f.base_hash', 'f.hash'])
    .where('w.state', '=', 'open')
    .where('f.path', 'like', WEBHOOK_FILES)
    .orderBy('w.name')
    .orderBy('f.path')
    .execute()
    .catch(() => [])
  const out = new Map<string, string[]>()
  for (const row of rows) {
    if ((row.base_hash ?? null) === (row.hash ?? null)) continue
    const name = String(row.name)
    out.set(name, [...(out.get(name) ?? []), String(row.path)])
  }
  return [...out].map(([workspace, files]) => ({ workspace, files }))
}
