/**
 * Migration 181 — a number, a yes or no, or a date of a data type made in the back office is kept
 * as one, not as text (story 975). One with a value that isn't is left for `types check` to name.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { settleStorage } from '../repositories/recast-fields.ts'
import { STATE_COMPOSITION_ORDER } from './composition-order.ts'

export const STATE_VALUES_AS_THEY_ARE = '{7e2b94d1-0181-4c6a-9d53-b18f6c2e0181}'

export const valuesAsTheyAreMigration: Migration = {
  from: STATE_COMPOSITION_ORDER,
  to: STATE_VALUES_AS_THEY_ARE,
  name: 'KeepValuesAsTheyAre',
  kind: 'expand',
  release: '0.117.0',
  async up() {},
  async backfill(db: Db) {
    await settleStorage(db)
  },
}
