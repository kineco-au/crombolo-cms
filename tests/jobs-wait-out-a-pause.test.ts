/** Story 1028: a job that meets a pause on editing waits until it is over, and it is no try. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import {
  createMediaOperations,
  MEDIA_JOBS,
  type MediaOperations,
  mediaJobHandlers,
  systemActor,
} from '@crombolo/content'
import {
  assertNodeMayWrite,
  JobRepository,
  NodeRepository,
  pauseWrites,
  resumeWrites,
} from '@crombolo/data'
import { createMediaEventSink } from '../packages/server/src/content-events.ts'
import {
  CORE_JOB_OWNER,
  createJobRunner,
  type JobHandler,
  type JobRunner,
} from '../packages/server/src/owner-jobs.ts'
import { dialectUnderTest } from './support/db.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const actor = systemActor('editor')
let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
}, 120_000)
beforeEach(() => resumeWrites(s.db))
afterAll(() => s?.close())

/** A server's media, every branch of which is large, and the runner of its jobs. */
function server(own: Record<string, JobHandler> = {}) {
  const queue: { runner?: JobRunner } = {}
  const media: MediaOperations = createMediaOperations({
    db: s.db,
    repository: { nodeState: s.h.server.schema.nodeState },
    events: createMediaEventSink({}),
    largeBranch: 0,
    background: (by) => (queue.runner as JobRunner).jobsFor(CORE_JOB_OWNER, by),
  })
  const handlers = new Map<string, JobHandler>([
    ...(mediaJobHandlers(media) as Map<string, JobHandler>),
    ...Object.entries(own),
  ])
  const runner = createJobRunner({
    db: s.db,
    nodeId: 'jobs',
    failsCodeless: false,
    owners: () => [
      { id: CORE_JOB_OWNER, handlers, schedules: [], context: () => ({}), on: () => true },
    ],
  })
  queue.runner = runner
  return { media, runner }
}
const trashed = async (key: string) => (await new NodeRepository(s.db).byKey(key))?.trashed
const jobOf = async (id: string | undefined) => new JobRepository(s.db).get(id as string)
const idOf = (result: Awaited<ReturnType<MediaOperations['trash']>>) => {
  if (!result.ok || !result.queued) throw new Error('It was not queued.')
  return result.queued
}

describe(`jobs while editing is paused (${dialectUnderTest}, story 1028)`, () => {
  /** What each job does, to an item that is in the bin where it needs to be. */
  const JOBS: Record<
    string,
    {
      binned?: true
      does(media: MediaOperations, key: string): Promise<string>
      after: boolean | undefined
    }
  > = {
    trash: { does: async (media, key) => idOf(await media.trash(actor, key)), after: true },
    move: {
      does: async (media, key) =>
        idOf(await media.move(actor, key, await s.make('media', s.fresh('Into'), null))),
      after: false,
    },
    delete: { does: async (media, key) => idOf(await media.delete(actor, key)), after: undefined },
    restore: {
      binned: true,
      does: async (media, key) => idOf(await media.restore(actor, key, null)),
      after: false,
    },
    'empty the bin': {
      binned: true,
      does: async (media) => {
        const result = await media.emptyBin(actor)
        if (!result.ok || !result.queued) throw new Error('It was not queued.')
        return result.queued
      },
      after: undefined,
    },
  }
  for (const [name, { binned, does, after }] of Object.entries(JOBS))
    test(`${name}: waits, however long, and is done once editing resumes`, async () => {
      const { media, runner } = server()
      const key = await s.make('media', s.fresh('Item'), null)
      if (binned) expect((await media.trashMany(actor, [key], { inline: true })).ok).toBe(true)
      const before = await new NodeRepository(s.db).byKey(key)
      const id = await does(media, key)
      await pauseWrites(s.db, { reason: 'a restore' })
      for (let n = 0; n < 7; n++) await runner.runDue()
      expect(await new NodeRepository(s.db).byKey(key)).toEqual(before)
      expect(await jobOf(id)).toMatchObject({ state: 'queued', attempts: 0 })
      await resumeWrites(s.db)
      await runner.runDue()
      expect(await jobOf(id)).toMatchObject({ state: 'succeeded', attempts: 1 })
      expect(await trashed(key)).toBe(after)
    }, 60_000)

  test('none is queued while editing is paused', async () => {
    const { media } = server()
    const key = await s.make('media', s.fresh('Item'), null)
    await pauseWrites(s.db, { reason: 'a restore' })
    expect(await media.trash(actor, key)).toMatchObject({ ok: false, status: 409 })
  }, 60_000)

  test('one that meets a pause is begun once in it, and holds up no other', async () => {
    let begun = 0
    let other = 0
    const { runner } = server({
      writes: async () => {
        begun++
        await assertNodeMayWrite(s.db, s.h.server.schema.nodeState)
      },
      other: async () => {
        other++
      },
    })
    await pauseWrites(s.db, { reason: 'a restore' })
    const jobs = runner.jobsFor(CORE_JOB_OWNER, null)
    const id = await jobs.enqueue('writes')
    await jobs.enqueue('other')
    for (let n = 0; n < 3; n++) await runner.runDue()
    expect([begun, other]).toEqual([1, 1])
    await resumeWrites(s.db)
    await runner.runDue()
    expect(begun).toBe(2)
    expect(await jobOf(id)).toMatchObject({ state: 'succeeded', attempts: 1 })
  }, 60_000)

  test('one that fails for a reason of its own is still a try', async () => {
    const { runner } = server({
      breaks: async () => {
        throw new Error('no')
      },
    })
    await pauseWrites(s.db, { reason: 'a restore' })
    const id = await runner.jobsFor(CORE_JOB_OWNER, null).enqueue('breaks')
    await runner.runDue()
    expect(await jobOf(id)).toMatchObject({ state: 'queued', attempts: 1, lastError: 'no' })
  }, 60_000)

  test('the media jobs are all tried', () => {
    expect(Object.keys(MEDIA_JOBS)).toHaveLength(Object.keys(JOBS).length)
  })
})
