/**
 * Story 752: no table holds a copy of an entry's answers but the entries' own. Migration 160
 * deletes what forms' handlers were run with, and the clean-up what a server on the release before
 * finishes after it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  type Db,
  FormEntryRepository,
  FormHandlerRunRepository,
  MIGRATION_STATE_KEY,
  migrate,
  STATE_ENTRY_ANSWERS_MARKED,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoHandlerRunsEmptied } from './support/db.ts'
import { queueHandlerRun } from './support/handler-runs.ts'
import { type Harness, signedInServer } from './support/harness.ts'

const open: Db[] = []
const sites: Harness[] = []
afterEach(async () => {
  for (const h of sites.splice(0)) await h.db.close().catch(() => {})
  for (const db of open.splice(0)) await db.close().catch(() => {})
})

const SECRET = 'Zanzibar-752'
const PAYLOAD = JSON.stringify([{ fieldAlias: 'health', values: [SECRET], sensitive: true }])

/** Every table that holds the text, in any of its columns. */
async function holding(db: Db, text: string): Promise<string[]> {
  const tables = await db.query<{ name: string }>(
    dialectUnderTest === 'postgres'
      ? 'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema()'
      : "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%_fts%'",
  )
  const found: string[] = []
  for (const { name } of tables)
    if (JSON.stringify(await db.query(`SELECT * FROM "${name}"`)).includes(text)) found.push(name)
  return found.sort()
}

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

    expect((await migrate(db, cromboloPlan)).applied).toEqual(['EmptyFormHandlerRuns'])
    expect(await holding(db, SECRET)).toEqual(['form_entry_value'])
    // One still to finish is the server's that queued it, on the release before.
    expect(
      (await new FormHandlerRunRepository(db).unfinished()).map(({ id }) => id).sort(),
    ).toEqual([waiting, running].sort())
  })

  test('one a server on the release before adds after it is left to that server, then deleted', async () => {
    const h = await signedInServer()
    sites.push(h)
    const { db, jobs } = h.server
    const id = await queueHandlerRun(db, { payload: PAYLOAD })
    await jobs.runHandlerRunsUpkeep()
    expect(await new FormHandlerRunRepository(db).byPrefix(id)).toMatchObject([
      { state: 'pending' },
    ])
    await db.exec("UPDATE form_handler_run SET state = 'done' WHERE id = ?", [id])
    await jobs.runHandlerRunsUpkeep()
    expect(await new FormHandlerRunRepository(db).byPrefix(id)).toEqual([])
    expect(await holding(db, SECRET)).toEqual([])
  })
})
