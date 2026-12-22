/**
 * Story 725, decision 2: a job takes the place of the post that queued it. The runner records
 * where it was queued from, a job it queues takes the same, a schedule's is the live site's, and
 * each runs its handler there, so a job with no post behind it performs what it wraps.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { InterceptPlace } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'
import { type Db, JobRepository } from '@crombolo/data'
import { interceptionScope } from '@crombolo/render'
import { createJobRunner, type JobOwner } from '@crombolo/server'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

const PREVIEW: InterceptPlace = { preview: true, workspace: undefined }
const WORKSPACE: InterceptPlace = { preview: false, workspace: 'Spring sale' }

describe(`a job's place (story 725, ${dialectUnderTest})`, () => {
  test('is the queuing request’s, passes to the jobs it queues, and decides what it performs', async () => {
    const db = await migratedDb()
    dbs.push(db)
    const said: string[] = []
    const charge = async () =>
      said.push(
        await interceptable('Charge a card', async () => 'charged', {
          whenIntercepted: ({ preview, workspace }) =>
            `intercepted ${preview} ${workspace ?? 'main'}`,
        }),
      )
    const owner: JobOwner = {
      id: 'site',
      handlers: new Map<
        string,
        JobOwner['handlers'] extends ReadonlyMap<string, infer H> ? H : never
      >([
        ['shop.charge', charge],
        [
          'shop.then',
          async (_payload, context: { job: { enqueue(name: string): Promise<string> } }) => {
            await context.job.enqueue('shop.charge')
          },
        ],
      ]),
      schedules: [{ job: 'shop.charge', cron: '* * * * *' }],
      context: () => ({}),
      on: () => true,
    }
    const runner = createJobRunner({ db, nodeId: 'a', owners: () => [owner] })
    const jobs = new JobRepository(db)

    const fromWorkspace = await interceptionScope({ place: WORKSPACE, intercepted: [] }, () =>
      runner.jobsFor('site', 'a visitor').enqueue('shop.then'),
    )
    const fromLive = await runner.jobsFor('site', null).enqueue('shop.charge')
    // Told where, as a content event's delivery is, whatever the request around it.
    const told = await interceptionScope({ place: WORKSPACE, intercepted: [] }, () =>
      runner.jobsFor('site', 'an event', PREVIEW).enqueue('shop.charge'),
    )
    expect(await jobs.get(fromWorkspace)).toMatchObject({
      preview: false,
      workspace: 'Spring sale',
    })
    expect(await jobs.get(fromLive)).toMatchObject({ preview: false, workspace: null })
    expect(await jobs.get(told)).toMatchObject({ preview: true, workspace: null })

    // A schedule falling due while a preview's request runs is still the live site's.
    expect(await runner.runSchedules(new Date())).toBe(0)
    const scheduled = await interceptionScope({ place: PREVIEW, intercepted: [] }, () =>
      runner.runSchedules(new Date(Date.now() + 120_000)),
    )
    expect(scheduled).toBe(1)

    // Run inside a preview's request, as a wake from one would: each in its own place.
    await interceptionScope({ place: PREVIEW, intercepted: [] }, () => runner.runDue())
    const all = (await jobs.list({ owner: 'site' })).items
    const queuedBy = (id: string) => all.find((job) => job.queuedBy === `job ${id}`)
    expect(queuedBy(fromWorkspace)).toMatchObject({ preview: false, workspace: 'Spring sale' })
    await runner.runDue()
    expect(said.sort()).toEqual([
      'charged',
      'charged',
      'intercepted false Spring sale',
      'intercepted true main',
    ])
  })
})
