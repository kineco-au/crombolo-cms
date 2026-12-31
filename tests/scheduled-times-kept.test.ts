/** Story 962: what waits is kept until it is done, whatever stops it, and done once. */
import { afterEach, expect, test } from 'bun:test'
import { join } from 'node:path'
import { MEDIA_JOBS } from '@crombolo/content'
import { appendSchemaState, currentSchemaState, DbDate, JobRepository } from '@crombolo/data'
import { CORE_JOB_OWNER } from '../packages/server/src/owner-jobs.ts'
import { dialectUnderTest } from './support/db.ts'
import { another, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const HOUR = 3_600_000
const at = new Date(Date.now() + HOUR)
const due = new Date(at.getTime() + 1000)

test(`a server behind the database leaves the background jobs (${dialectUnderTest}, story 962)`, async () => {
  const s = await site({ sqliteFile: 'site.sqlite' })
  const { backgroundJobs } = s.admin.server
  const by = { name: 'editor', userKey: null }
  const id = await backgroundJobs
    .jobsFor(CORE_JOB_OWNER, 'editor')
    .enqueue(MEDIA_JOBS.emptyBin, { by })
  const { version, revision } = await currentSchemaState(s.db)
  const state = { version, revision: `${revision}.1`, status: 'current' as const }
  const newer = await appendSchemaState(s.db, state)
  expect(await backgroundJobs.runDue()).toBe(0)
  const jobs = new JobRepository(s.db)
  expect(await jobs.get(id)).toMatchObject({ state: 'queued', attempts: 0 })
  await s.db.q.deleteFrom('schema_state').where('id', '=', newer.id).execute()
  await backgroundJobs.runDue()
  expect(await jobs.get(id)).toMatchObject({ state: 'succeeded' })
}, 90_000)

test(`a workspace whose publish takes long is claimed once (${dialectUnderTest}, story 962)`, async () => {
  const s = await site({ sqliteFile: 'site.sqlite' })
  const beside = await another(s.root, join(s.root, 'site.sqlite'))
  const memo = await s.page('note', 'Memo')
  const key = await s.workspace('Sale', [[memo, 'Memo new']])
  await s.ok(
    await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/publish`, { at: at.toISOString() }),
  )
  // Its publish waits here, on a claim that would be another's by now, and a minute is a moment.
  const { locks } = s.db
  const { withLock } = locks
  const { setInterval: every } = globalThis
  let go = () => {}
  const held = new Promise<void>((resolve) => {
    go = resolve
  })
  let arrive = () => {}
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve
  })
  try {
    globalThis.setInterval = ((work: () => void, ms: number) =>
      every(work, ms === 60_000 ? 20 : ms)) as never
    locks.withLock = async (id, work) => {
      arrive()
      await held
      return withLock.call(locks, id, work) as never
    }
    const publishing = s.admin.server.runScheduledWorkspaces(due)
    await arrived
    await s.db.q
      .updateTable('workspace')
      .set({ go_live_claimed_at: DbDate.toDb(new Date(Date.now() - HOUR)) })
      .where('go_live_claim', 'is not', null)
      .execute()
    await Bun.sleep(300)
    const other = await beside.server.runScheduledWorkspaces(due)
    locks.withLock = withLock
    go()
    expect(other.published).toEqual([])
    expect((await publishing).published).toEqual([key])
  } finally {
    globalThis.setInterval = every
    locks.withLock = withLock
    go()
  }
  expect((await s.inMain(memo)).body).toBe('Memo new')
}, 90_000)
