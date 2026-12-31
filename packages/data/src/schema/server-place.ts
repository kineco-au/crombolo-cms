/**
 * Migration 187 — `server.place`: the id of the folder each server runs in, so that servers which
 * don't share one can be told (story 1220). docs/architecture.md, "Several servers".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_UNFINISHED_WORK } from './unfinished-work.ts'

export const STATE_SERVER_PLACE = '{8c5b21f7-0187-4d3e-a946-2be7d1f30187}'

export const serverPlaceMigration: Migration = {
  from: STATE_UNFINISHED_WORK,
  to: STATE_SERVER_PLACE,
  name: 'AddServerPlace',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('server', 'place', db.dialect.types.varchar(36))
  },
}
