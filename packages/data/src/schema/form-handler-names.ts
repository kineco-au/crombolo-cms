/**
 * Migration 117 — a form's workflows are its handlers (story 511), so its queue and its
 * secret headers are named for them: `form_workflow_run` becomes `form_handler_run`, and
 * `form_workflow_secret` becomes `form_handler_secret`, with their columns. The rows
 * carry over, so a run queued before the upgrade still runs after it.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_SITE_FILES } from './site-files.ts'

export const STATE_FORM_HANDLER_NAMES = '{8b2e4c61-0117-4d3a-9f72-1c5e8a4d0117}'

export const formHandlerNamesMigration: Migration = {
  from: STATE_SITE_FILES,
  to: STATE_FORM_HANDLER_NAMES,
  name: 'RenameFormWorkflowsToHandlers',
  kind: 'expand',
  release: '0.92.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    // Dropped and made again: SQLite cannot rename an index, nor drop a column one holds.
    await db.exec('DROP INDEX ix_form_workflow_run_due')
    await db.exec('DROP INDEX ix_form_workflow_run_form')
    await ops.renameTable('form_workflow_run', 'form_handler_run')
    await ops.renameColumn('form_handler_run', 'workflow_name', 'handler_name')
    await ops.renameColumn('form_handler_run', 'workflow_type', 'handler_type')
    await db.exec('CREATE INDEX ix_form_handler_run_due ON form_handler_run (state, run_after)')
    await db.exec('CREATE INDEX ix_form_handler_run_form ON form_handler_run (form_key)')
    await ops.renameTable('form_workflow_secret', 'form_handler_secret')
    await ops.renameColumn('form_handler_secret', 'workflow_key', 'handler_key')
    if (db.dialect.name === 'postgres')
      await db.exec(
        'ALTER TABLE form_handler_secret RENAME CONSTRAINT form_workflow_secret_pk TO form_handler_secret_pk',
      )
  },
}
