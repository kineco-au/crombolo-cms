/**
 * Migration 154 — a job knows where it was queued from (story 725): `preview` and `workspace`
 * of the post that queued it, so an operation it wraps in `interceptable` is intercepted as it
 * would have been in the post. A job queued on the live site, or by nothing, has neither, and
 * performs. docs/rendering.md, "Performed only on the live site".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_WORKSPACE_ACTIONS } from './workspace-actions.ts'

export const STATE_JOB_PLACES = '{3c7f2a95-0154-4d8e-b1a6-5e9d0c2f0154}'

export const jobPlacesMigration: Migration = {
  from: STATE_WORKSPACE_ACTIONS,
  to: STATE_JOB_PLACES,
  name: 'AddJobPlaces',
  kind: 'expand',
  release: '0.108.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    const postgres = db.dialect.name === 'postgres'
    await ops.addColumn(
      'job',
      'preview',
      `${db.dialect.types.boolean} NOT NULL DEFAULT ${postgres ? 'FALSE' : '0'}`,
    )
    await ops.addColumn('job', 'workspace', db.dialect.types.text)
  },
}
