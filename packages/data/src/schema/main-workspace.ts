/**
 * Migration 137 — the site's own workspace is called Main (story 642), with the key `main`: the
 * page errors kept under its old key `shared` move to it, and a workspace someone named Main, in
 * any case, is renamed "Main (2)", or the next number free.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_TRANSLATION_SERVICE } from './translation-service.ts'

export const STATE_MAIN_WORKSPACE = '{5e1b7d24-0137-4a6c-b93f-2c8d4f6e0137}'

export const mainWorkspaceMigration: Migration = {
  from: STATE_TRANSLATION_SERVICE,
  to: STATE_MAIN_WORKSPACE,
  name: 'RenameWorkspacesCalledMain',
  kind: 'expand',
  release: '0.104.0',
  async up(db: Db) {
    await db.q
      .updateTable('workspace_error')
      .set({ workspace_key: 'main' })
      .where('workspace_key', '=', 'shared')
      .execute()
    const rows = await db.q.selectFrom('workspace').select(['id', 'name']).orderBy('id').execute()
    const taken = new Set(rows.map((row) => row.name.toLowerCase()))
    let next = 2
    for (const row of rows) {
      if (row.name.trim().toLowerCase() !== 'main') continue
      while (taken.has(`main (${next})`)) next++
      const name = `Main (${next})`
      taken.add(name.toLowerCase())
      await db.q.updateTable('workspace').set({ name }).where('id', '=', row.id).execute()
    }
  },
}
