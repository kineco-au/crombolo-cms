/**
 * Story 726: migration 155 and the scratch store's rows. What a wrapped action wrote off the
 * live site is kept by the tester's visit and the workspace it was in, never in the live
 * tables; another visit finds none of it; it lasts an hour after the visit's last request,
 * and goes with its visit or its workspace.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  clearScratchVisit,
  clearScratchWorkspace,
  cromboloPlan,
  type Db,
  holdsScratch,
  jobPlacesMigration,
  keepScratchRecord,
  migrate,
  SCRATCH_LASTS_MS,
  scratchMemberBy,
  scratchRecord,
  scratchRecordPeopleMigration,
  scratchRecords,
  scratchRecordsMigration,
  sweepScratchRecords,
  touchScratchVisit,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb, undoScratchRecords } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

async function fresh() {
  const db = await migratedDb()
  dbs.push(db)
  return db
}

const ADA = { visit: '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0001', workspace: 'spring' }
const GRACE = { visit: '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0002', workspace: 'spring' }
const PAGE = 'A1B2C3D4-0000-4000-8000-000000000155'

describe('migration 155', () => {
  test('is an expand step in this release, after 154', () => {
    expect(scratchRecordsMigration).toMatchObject({
      name: 'AddScratchRecords',
      kind: 'expand',
      release: '0.108.0',
      from: jobPlacesMigration.to,
    })
  })
})

describe(`migration 155, before and after (${dialectUnderTest})`, () => {
  test('makes the table, and nothing is in it', async () => {
    const db = await fresh()
    await undoScratchRecords(db)
    await db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      jobPlacesMigration.to,
      scratchRecordPeopleMigration.to,
    ])
    await expect(db.query('SELECT * FROM scratch_record')).rejects.toThrow()
    await migrate(db, cromboloPlan, { by: 'test' })
    expect(await db.query('SELECT * FROM scratch_record')).toEqual([])
  })
})

describe(`the scratch store's rows (${dialectUnderTest})`, () => {
  test("a record is the visit's in its workspace, by key, and kept again as it changes", async () => {
    const db = await fresh()
    await keepScratchRecord(db, ADA, { kind: 'page', key: PAGE, data: { price: '90' } })
    await keepScratchRecord(db, ADA, { kind: 'page', key: PAGE, data: { price: '80' } })
    expect(await scratchRecords(db, ADA)).toMatchObject([
      { kind: 'page', key: PAGE.toLowerCase(), data: { price: '80' } },
    ])
    expect((await scratchRecord(db, ADA, 'page', PAGE))?.data).toEqual({ price: '80' })
    expect(await scratchRecord(db, ADA, 'member', PAGE)).toBeUndefined()
    expect(await scratchRecords(db, GRACE)).toEqual([])
    expect(await scratchRecords(db, { ...ADA, workspace: 'summer' })).toEqual([])
    expect(await scratchRecords(db, { ...ADA, workspace: '' })).toEqual([])
  })

  test('a member is found by e-mail or sign-in name, in any case', async () => {
    const db = await fresh()
    await keepScratchRecord(db, ADA, {
      kind: 'member',
      key: PAGE,
      email: 'Ada@Example.test',
      username: 'Ada',
      data: { name: 'Ada' },
    })
    expect((await scratchMemberBy(db, ADA, 'email', 'ada@example.TEST'))?.data).toEqual({
      name: 'Ada',
    })
    expect((await scratchMemberBy(db, ADA, 'username', 'ADA'))?.key).toBe(PAGE.toLowerCase())
    expect(await scratchMemberBy(db, GRACE, 'email', 'ada@example.test')).toBeUndefined()
  })

  test('lasts an hour after its last request, which a request moves on', async () => {
    const db = await fresh()
    const start = Date.now()
    await keepScratchRecord(db, ADA, { kind: 'page', key: PAGE, data: {} }, start)
    const later = start + SCRATCH_LASTS_MS - 60_000
    expect(await scratchRecords(db, ADA, 'page', later)).toHaveLength(1)
    await touchScratchVisit(db, ADA.visit, later)
    const pastFirstHour = start + SCRATCH_LASTS_MS + 60_000
    expect(await scratchRecords(db, ADA, 'page', pastFirstHour)).toHaveLength(1)
    const lapsed = later + SCRATCH_LASTS_MS + 1_000
    expect(await scratchRecords(db, ADA, 'page', lapsed)).toEqual([])
    expect(await holdsScratch(db, ADA.visit, lapsed)).toBe(false)
    await touchScratchVisit(db, ADA.visit, lapsed)
    expect(await scratchRecords(db, ADA, 'page', lapsed)).toEqual([])
    await sweepScratchRecords(db, lapsed)
    expect(await db.query('SELECT * FROM scratch_record')).toEqual([])
  })

  test('the sweep leaves a visit seen within the hour', async () => {
    const db = await fresh()
    const now = Date.now()
    await keepScratchRecord(db, ADA, { kind: 'page', key: PAGE, data: {} }, now)
    await keepScratchRecord(
      db,
      GRACE,
      { kind: 'page', key: PAGE, data: {} },
      now - 2 * SCRATCH_LASTS_MS,
    )
    await sweepScratchRecords(db, now)
    expect(await holdsScratch(db, ADA.visit, now)).toBe(true)
    expect((await db.query('SELECT * FROM scratch_record')).length).toBe(1)
  })

  test('goes with its visit, or with its workspace', async () => {
    const db = await fresh()
    await keepScratchRecord(db, ADA, { kind: 'page', key: PAGE, data: {} })
    await keepScratchRecord(db, { ...ADA, workspace: '' }, { kind: 'page', key: PAGE, data: {} })
    await keepScratchRecord(db, GRACE, { kind: 'page', key: PAGE, data: {} })
    await clearScratchWorkspace(db, 'spring')
    expect((await db.query('SELECT * FROM scratch_record')).length).toBe(1)
    expect(await holdsScratch(db, ADA.visit)).toBe(true)
    await clearScratchVisit(db, ADA.visit)
    expect(await holdsScratch(db, ADA.visit)).toBe(false)
  })
})
