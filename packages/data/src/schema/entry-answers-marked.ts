/**
 * Migration 159 — a form entry's answers marked as sensitive as they are stored (story 744), so
 * that one is still held back once its field, its form or its type is gone. Null in an entry
 * from before, where nothing says. docs/forms.md, "Entries".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_FORM_TYPES } from './form-types.ts'

export const STATE_ENTRY_ANSWERS_MARKED = '{4c7f2b95-0159-4d3a-b8e6-9a1d5f3c0159}'

export const entryAnswersMarkedMigration: Migration = {
  from: STATE_FORM_TYPES,
  to: STATE_ENTRY_ANSWERS_MARKED,
  name: 'MarkSensitiveAnswers',
  kind: 'expand',
  release: '0.109.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('form_entry_value', 'sensitive', db.dialect.types.boolean)
  },
}
