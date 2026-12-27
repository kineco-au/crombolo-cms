/**
 * Story 799: migration 169 and a developer's reports. Each is its own person's alone, for five
 * minutes, and among their newest twenty.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  type Db,
  DEVELOPER_REPORT_LASTS_MS,
  DEVELOPER_REPORTS_KEPT,
  developerReport,
  developerReportsMigration,
  keepDeveloperReport,
  keptBasesMigration,
  migrate,
  sweepDeveloperReports,
  userHandlesMigration,
  workspaceReleasesMigration,
} from '@crombolo/data'
import {
  DEVELOPER_REPORTS_REWIND,
  dialectUnderTest,
  EXTENSION_JOBS_REWIND,
  MEDIA_LANGUAGES_REWIND,
  migratedDb,
  SESSION_SIGNED_IN_WITH_REWIND,
} from './support/db.ts'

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

const ADA = '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0001'
const GRACE = '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0002'

describe(`migration 169 (${dialectUnderTest})`, () => {
  test('only adds a table, after 168', async () => {
    expect(developerReportsMigration).toMatchObject({
      name: 'AddDeveloperReports',
      kind: 'expand',
      release: '0.112.0',
      from: workspaceReleasesMigration.to,
    })
    const db = await fresh()
    for (const statement of [
      ...MEDIA_LANGUAGES_REWIND,
      ...EXTENSION_JOBS_REWIND,
      ...SESSION_SIGNED_IN_WITH_REWIND,
      ...DEVELOPER_REPORTS_REWIND,
    ])
      await db.exec(statement)
    await db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      workspaceReleasesMigration.to,
      userHandlesMigration.to,
      keptBasesMigration.to,
    ])
    await migrate(db, cromboloPlan, { by: 'test' })
    expect(await db.query('SELECT * FROM developer_report')).toEqual([])
  })
})

describe(`a developer's reports (${dialectUnderTest})`, () => {
  test('are read by their own person alone, in any case, until their time is up', async () => {
    const db = await fresh()
    const now = Date.now()
    const report = { id: crypto.randomUUID(), components: [] }
    await keepDeveloperReport(db, ADA.toUpperCase(), report, now)
    expect(await developerReport<typeof report>(db, ADA, report.id.toUpperCase(), now)).toEqual(
      report,
    )
    expect(await developerReport(db, GRACE, report.id, now)).toBeUndefined()
    const later = now + DEVELOPER_REPORT_LASTS_MS
    expect(await developerReport(db, ADA, report.id, later - 1000)).toBeDefined()
    expect(await developerReport(db, ADA, report.id, later + 1000)).toBeUndefined()
    expect(await sweepDeveloperReports(db, later - 1000)).toBe(0)
    expect(await sweepDeveloperReports(db, later + 1000)).toBe(1)
  })

  test("are a person's newest twenty, and nobody else's go for them", async () => {
    const db = await fresh()
    const theirs = { id: crypto.randomUUID() }
    await keepDeveloperReport(db, GRACE, theirs)
    const mine = Array.from({ length: DEVELOPER_REPORTS_KEPT + 2 }, () => ({
      id: crypto.randomUUID(),
    }))
    for (const report of mine) await keepDeveloperReport(db, ADA, report)
    const kept = []
    for (const { id } of mine) kept.push((await developerReport(db, ADA, id)) !== undefined)
    expect(kept).toEqual([false, false, ...Array(DEVELOPER_REPORTS_KEPT).fill(true)])
    expect(await developerReport(db, GRACE, theirs.id)).toBeDefined()
  })
})
