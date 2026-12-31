/**
 * Story 725: migration 154 gives each job where it was queued from, `preview` and
 * `workspace`. A job queued before it has neither, and performs what it wraps, as it did.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  compositionOrderMigration,
  cromboloPlan,
  type Db,
  entryAnswersMarkedMigration,
  entryWorkMigration,
  formsTablesDroppedMigration,
  formTypesMigration,
  handlerRunsEmptiedMigration,
  JobRepository,
  jobPlacesMigration,
  linkedWorkspacesMigration,
  migrate,
  personPicturesMigration,
  publishRequestsMigration,
  rejectionThreadsMigration,
  scheduledClashesMigration,
  scratchRecordPeopleMigration,
  scratchRecordsMigration,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  workspaceActionsMigration,
  workspaceHoldsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoJobPlaces } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

describe('migration 154', () => {
  test('is an expand step in this release, after 153', () => {
    expect(jobPlacesMigration).toMatchObject({
      name: 'AddJobPlaces',
      kind: 'expand',
      release: '0.108.0',
      from: workspaceActionsMigration.to,
    })
  })
})

describe(`migration 154, before and after (${dialectUnderTest})`, () => {
  test('a job queued before it is the live site’s; one queued after says where', async () => {
    const db = await migratedDb()
    dbs.push(db)
    await undoJobPlaces(db)
    await db.exec(
      'UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        workspaceActionsMigration.to,
        jobPlacesMigration.to,
        scratchRecordsMigration.to,
        scratchRecordPeopleMigration.to,
        linkedWorkspacesMigration.to,
        formTypesMigration.to,
        entryAnswersMarkedMigration.to,
        handlerRunsEmptiedMigration.to,
        entryWorkMigration.to,
        formsTablesDroppedMigration.to,
        workspaceHoldsMigration.to,
        scheduledClashesMigration.to,
        rejectionThreadsMigration.to,
        personPicturesMigration.to,
        userHandlesMigration.to,
        compositionOrderMigration.to,
        valuesAsTheyAreMigration.to,
        workspaceUntilMigration.to,
        publishRequestsMigration.to,
      ],
    )
    const now = new Date().toISOString()
    const stamp = db.dialect.name === 'postgres' ? now : now.replace('T', ' ').slice(0, 19)
    await db.exec(
      `INSERT INTO job (id, owner, name, payload, state, attempts, max_attempts, next_attempt_at, created_at)
       VALUES (?, 'site', 'notes.ping', 'null', 'queued', 0, 5, ?, ?)`,
      ['0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0154', stamp, stamp],
    )
    await migrate(db, cromboloPlan, { by: 'test' })

    const jobs = new JobRepository(db)
    expect(await jobs.get('0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0154')).toMatchObject({
      preview: false,
      workspace: null,
    })
    const queued = async (place?: { preview: boolean; workspace?: string }) =>
      jobs.get(
        await jobs.enqueue({
          owner: 'site',
          name: 'notes.ping',
          payload: 'null',
          maxAttempts: 5,
          queuedBy: null,
          ...(place ? { place } : {}),
        }),
      )
    expect(await queued()).toMatchObject({ preview: false, workspace: null })
    expect(await queued({ preview: true })).toMatchObject({ preview: true, workspace: null })
    expect(await queued({ preview: false, workspace: 'Spring sale' })).toMatchObject({
      preview: false,
      workspace: 'Spring sale',
    })
  })
})
