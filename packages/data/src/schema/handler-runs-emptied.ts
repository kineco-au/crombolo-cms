/**
 * Migration 160 — the copies of entries' answers that forms' handlers were queued with, deleted
 * (story 752). One still to run stays, for the server on the release before that will run it. The
 * table goes with migration 162. docs/packaging-and-upgrades.md, "Forms as they were before".
 */
import type { Kysely } from 'kysely'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_ENTRY_ANSWERS_MARKED } from './entry-answers-marked.ts'

export const STATE_HANDLER_RUNS_EMPTIED = '{8e2a5c91-0160-4f7b-9d34-6c1b7e4a0160}'

export const handlerRunsEmptiedMigration: Migration = {
  from: STATE_ENTRY_ANSWERS_MARKED,
  to: STATE_HANDLER_RUNS_EMPTIED,
  name: 'EmptyFormHandlerRuns',
  kind: 'expand',
  release: '0.109.0',
  async up(db: Db) {
    // Untyped: the table goes in migration 162.
    await (db.q as unknown as Kysely<Record<string, Record<string, unknown>>>)
      .deleteFrom('form_handler_run')
      .where('state', 'not in', ['pending', 'running'])
      .execute()
  },
}
