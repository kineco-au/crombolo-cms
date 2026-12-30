/**
 * Migration 182 — a workspace that is only a change (story 1148): what was done in one step, with
 * nobody working in it. docs/changes.md, "A change with no workspace".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_VALUES_AS_THEY_ARE } from './values-as-they-are.ts'

export const STATE_CHANGES_ONLY = '{9c4e1a73-0182-4f5b-8d26-c07b3e9a0182}'

export const changesOnlyMigration: Migration = {
  from: STATE_VALUES_AS_THEY_ARE,
  to: STATE_CHANGES_ONLY,
  name: 'AddChangesOnly',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    const { boolean } = db.dialect.types
    await schemaOps(db).addColumn(
      'workspace',
      'change_only',
      `${boolean} NOT NULL DEFAULT ${db.dialect.name === 'postgres' ? 'FALSE' : '0'}`,
    )
  },
}
