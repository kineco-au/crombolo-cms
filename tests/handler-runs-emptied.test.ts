/**
 * Story 752: no table holds a copy of an entry's answers but the entries' own. Migration 160
 * deletes what forms' handlers were run with.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  type Db,
  FormEntryRepository,
  MIGRATION_STATE_KEY,
  MigrationPlan,
  migrate,
  STATE_ENTRY_ANSWERS_MARKED,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoHandlerRunsEmptied } from './support/db.ts'
import { tablesHolding } from './support/every-table.ts'
import { queueHandlerRun } from './support/handler-runs.ts'

const open: Db[] = []
afterEach(async () => {
  for (const db of open.splice(0)) await db.close().catch(() => {})
})

const SECRET = 'Zanzibar-752'
const PAYLOAD = JSON.stringify([{ fieldAlias: 'health', values: [SECRET], sensitive: true }])

const holding = tablesHolding

describe(`the runs of forms' handlers (${dialectUnderTest}, story 752)`, () => {
  test('are deleted once finished, so that an answer is in the entries alone', async () => {
    const db = await migratedDb()
    open.push(db)
    await undoHandlerRunsEmptied(db)
    await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
      STATE_ENTRY_ANSWERS_MARKED,
      MIGRATION_STATE_KEY,
    ])
    await new FormEntryRepository(db).create({
      formKey: 'apply',
      formAlias: 'apply',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'health', values: [SECRET], sensitive: true }],
    })
    for (const state of ['done', 'failed'] as const)
      await queueHandlerRun(db, { state, payload: PAYLOAD })
    const waiting = await queueHandlerRun(db, { handler: 'Waiting' })
    const running = await queueHandlerRun(db, { handler: 'Running', state: 'running' })
    expect(await holding(db, SECRET)).toEqual(['form_entry_value', 'form_handler_run'])

    // 162 refuses the two still to finish: the plan here ends before it.
    const before162 = new MigrationPlan(
      cromboloPlan.migrations.slice(
        0,
        cromboloPlan.migrations.findIndex(({ name }) => name === 'DropOldForms'),
      ),
    )
    expect((await migrate(db, before162)).applied).toEqual(['EmptyFormHandlerRuns', 'AddEntryWork'])
    expect(await holding(db, SECRET)).toEqual(['form_entry_value'])
    expect((await db.query('SELECT id FROM form_handler_run')).map(({ id }) => id).sort()).toEqual(
      [waiting, running].sort(),
    )
  })
})
