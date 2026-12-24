/**
 * Migration 150 — an extension's choices on a merge (story 696): what the person merging
 * chose, defaults included, on the change the merge makes (`choices`), and on a workspace
 * sent for approval the answers given so far and who changed them last, carried to its merge.
 * Nothing reads or writes either since story 786; servers of the release before still do.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_ANALYTICS_FIGURES } from './analytics-figures.ts'

export const STATE_MERGE_CHOICES = '{8a1d5e72-0150-4c3b-9f6e-1b7d2c9e0150}'

export const mergeChoicesMigration: Migration = {
  from: STATE_ANALYTICS_FIGURES,
  to: STATE_MERGE_CHOICES,
  name: 'AddMergeChoices',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    await ops.addColumn('content_transfer_run', 'choices', db.dialect.types.json)
    await ops.addColumn('workspace_request', 'choices', db.dialect.types.json)
  },
}
