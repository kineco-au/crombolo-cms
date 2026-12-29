/**
 * Story 964: a job, and a delivery, runs on a server that has the code for it, is changed by the
 * server that holds it alone, and is tried as often as its limit says however each try ended.
 * docs/rendering.md, "Background jobs"; docs/webhooks.md.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import {
  cromboloPlan,
  type Db,
  DbDate,
  JobRepository,
  migrate,
  WebhookDeliveryRepository,
} from '@crombolo/data'
import { createJobRunner, type JobOwner } from '@crombolo/server'
import { SITE_EVENT_JOB, siteEventJob } from '../packages/server/src/site-events.ts'
import {
  createWebhookService,
  type WebhookServiceOptions,
} from '../packages/server/src/webhooks.ts'
import { dialectUnderTest, freshDb } from './support/db.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})

async function db(): Promise<Db> {
  const d = await freshDb()
  dbs.push(d)
  await migrate(d, cromboloPlan)
  return d
}

type Handler = (payload: never, context: never) => unknown

const owner = (
  id: string,
  handlers: Record<string, Handler>,
  more: Partial<JobOwner> & { events?: readonly string[] } = {},
): JobOwner => ({
  id,
  handlers: new Map(Object.entries(handlers)) as unknown as JobOwner['handlers'],
  schedules: [],
  context: () => ({}),
  on: () => true,
  ...more,
})

const gate = () => {
  let open!: () => void
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  return { open, opened }
}

/** What a server that died held, as it stands once nobody has heard of it for `ms`. */
const silentFor = (d: Db, ms: number) =>
  d.q
    .updateTable('job')
    .set({ claimed_at: DbDate.toDb(new Date(Date.now() - ms)) })
    .where('state', '=', 'running')
    .execute()

describe(`a job a server has no code for (${dialectUnderTest})`, () => {
  test('waits for one that has, and runs there once', async () => {
    const d = await db()
    const ran: string[] = []
    const older = createJobRunner({
      db: d,
      nodeId: 'older',
      owners: () => [owner('site', { 'a.old': () => {} })],
    })
    const newer = createJobRunner({
      db: d,
      nodeId: 'newer',
      owners: () => [
        owner('site', { 'a.old': () => {}, 'a.new': () => void ran.push('site') }),
        owner('acme', { sweep: () => void ran.push('acme') }),
      ],
    })
    const ids = [
      await newer.jobsFor('site', null).enqueue('a.new'),
      await newer.jobsFor('acme', null).enqueue('sweep'),
    ]
    const theirs = await newer.jobsFor('site', null).enqueue('a.old')
    expect(await older.runDue()).toBe(1)
    const repo = new JobRepository(d)
    expect((await repo.get(theirs))?.state).toBe('succeeded')
    for (const id of ids)
      expect(await repo.get(id)).toMatchObject({ state: 'queued', attempts: 0, lastError: null })
    expect(await newer.runDue()).toBe(2)
    expect(ran.sort()).toEqual(['acme', 'site'])
  })

  test('so does an event only a newer server’s code handles', async () => {
    const d = await db()
    const heard: string[] = []
    const server = (nodeId: string, aliases: string[]) => {
      const events = Object.fromEntries(
        aliases.map((alias) => [alias, () => void heard.push(`${nodeId} ${alias}`)]),
      )
      return createJobRunner({
        db: d,
        nodeId,
        owners: () => [
          owner('site', { [SITE_EVENT_JOB]: siteEventJob(events) as Handler }, { events: aliases }),
        ],
      })
    }
    const older = server('older', ['Crombolo.ContentSaved'])
    const newer = server('newer', ['Crombolo.ContentSaved', 'Crombolo.ContentPublish'])
    for (const alias of ['Crombolo.ContentPublish', 'Crombolo.ContentSaved'])
      await newer.jobsFor('site', null).enqueue(SITE_EVENT_JOB, { alias, key: 'k' })
    await older.runDue()
    expect(heard).toEqual(['older Crombolo.ContentSaved'])
    await newer.runDue()
    expect(heard).toEqual(['older Crombolo.ContentSaved', 'newer Crombolo.ContentPublish'])
  })

  test('fails, saying so, once no server has had it for a day', async () => {
    const d = await db()
    let clock = new Date()
    const now = () => clock
    const repo = new JobRepository(d)
    const id = await repo.enqueue({
      owner: 'site',
      name: 'a.gone',
      payload: '{}',
      maxAttempts: 5,
      queuedBy: null,
    })
    const runner = (nodeId: string, owners: JobOwner[]) =>
      createJobRunner({ db: d, nodeId, owners: () => owners, now })
    const without = () => runner('without', [owner('site', { 'a.b': () => {} })])
    const later = (ms: number) => {
      clock = new Date(clock.getTime() + ms)
    }
    later(MINUTE)
    await without().runDue()
    expect((await repo.get(id))?.state).toBe('queued')
    // One that has it but may not run it now: the day starts again.
    later(23 * HOUR)
    await runner('off', [owner('site', { 'a.gone': () => {} }, { on: () => false })]).runDue()
    later(2 * HOUR)
    await without().runDue()
    expect((await repo.get(id))?.state).toBe('queued')
    later(23 * HOUR)
    await without().runDue()
    expect((await repo.get(id))?.state).toBe('queued')
    later(2 * HOUR)
    await without().runDue()
    expect(await repo.get(id)).toMatchObject({
      state: 'failed',
      attempts: 0,
      lastError: 'No server has had the code for this job for a day.',
    })
    expect(await repo.retry(id)).toBe(true)
    await without().runDue()
    expect((await repo.get(id))?.state).toBe('queued')
  })
})

describe(`a job another server took over (${dialectUnderTest})`, () => {
  /** `first` runs a job and goes quiet; `second` takes it, and both are left mid-run. */
  async function takenOver(names: [string, string] = ['first', 'second']) {
    const d = await db()
    const repo = new JobRepository(d)
    const server = (nodeId: string, fails: boolean) => {
      const begun = gate()
      const held = gate()
      let progress: () => Promise<void> = async () => {}
      const runner = createJobRunner({
        db: d,
        nodeId,
        graceMs: 20,
        owners: () => [
          owner('site', {
            'a.b': async (_: never, context: { job: { progress(n: number): Promise<void> } }) => {
              progress = () => context.job.progress(1)
              begun.open()
              await held.opened
              if (fails) throw new Error('too late')
            },
          }),
        ],
      })
      return { runner, begun, held, progress: () => progress() }
    }
    const first = server(names[0], true)
    const second = server(names[1], false)
    const id = await first.runner.jobsFor('site', null).enqueue('a.b')
    const firstRun = first.runner.runDue()
    await first.begun.opened
    await silentFor(d, 10 * MINUTE)
    const secondRun = second.runner.runDue()
    await second.begun.opened
    const held = await repo.get(id)
    expect(held).toMatchObject({ state: 'running', attempts: 2 })
    return { repo, id, held, first, second, firstRun, secondRun }
  }

  for (const [what, names] of [
    ['another server', ['first', 'second']],
    ['one of its own name, started again', ['same', 'same']],
  ] as const)
    test(`is left alone by a late failure and a late word, taken by ${what}`, async () => {
      const t = await takenOver([...names])
      await t.first.progress()
      expect((await t.repo.get(t.id))?.progress).toBeNull()
      t.first.held.open()
      await t.firstRun
      expect(await t.repo.get(t.id)).toEqual(t.held as never)
      t.second.held.open()
      await t.secondRun
      expect(await t.repo.get(t.id)).toMatchObject({ state: 'succeeded', attempts: 2 })
    })

  test('is not put back by the first one stopping', async () => {
    const t = await takenOver()
    await t.first.runner.stop()
    expect(await t.repo.get(t.id)).toEqual(t.held as never)
    t.first.held.open()
    t.second.held.open()
    await Promise.all([t.firstRun, t.secondRun])
    expect(await t.repo.get(t.id)).toMatchObject({ state: 'succeeded', attempts: 2 })
  })

  test('stays done when the first one fails after', async () => {
    const t = await takenOver()
    t.second.held.open()
    await t.secondRun
    const done = await t.repo.get(t.id)
    t.first.held.open()
    await t.firstRun
    expect(await t.repo.get(t.id)).toEqual(done as never)
    expect(done?.state).toBe('succeeded')
  })
})

describe(`a job that brings its server down (${dialectUnderTest})`, () => {
  test('is tried five times in all, then failed, saying so', async () => {
    const d = await db()
    const repo = new JobRepository(d)
    const ran: number[] = []
    const runner = () =>
      createJobRunner({
        db: d,
        nodeId: 'next',
        owners: () => [owner('site', { 'a.b': () => void ran.push(1) })],
      })
    const id = await runner().jobsFor('site', null).enqueue('a.b')
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect((await repo.claimNext(`dead-${attempt}`))?.attempts).toBe(attempt)
      await silentFor(d, 10 * MINUTE)
      if (attempt < 5) await repo.releaseStale(new Date(Date.now() - 2 * MINUTE))
    }
    expect(await runner().runDue()).toBe(0)
    expect(ran).toEqual([])
    expect(await repo.get(id)).toMatchObject({
      state: 'failed',
      attempts: 5,
      lastError: 'The server running this job stopped before it was done.',
    })
  })
})

describe(`a schedule’s occurrence (${dialectUnderTest})`, () => {
  test('is still due where the server stops before it is queued', async () => {
    const d = await db()
    const runner = () =>
      createJobRunner({
        db: d,
        nodeId: 'a',
        owners: () => [
          owner('site', { 'a.b': () => {} }, { schedules: [{ job: 'a.b', cron: '0 * * * *' }] }),
        ],
      })
    await runner().runSchedules(new Date('2026-10-30T09:30:00Z'))
    const at = new Date('2026-10-30T10:00:10Z')
    const stopped = spyOn(JobRepository.prototype, 'enqueue').mockImplementationOnce(async () => {
      throw new Error('the server stopped')
    })
    try {
      await runner()
        .runSchedules(at)
        .catch(() => {})
    } finally {
      stopped.mockRestore()
    }
    expect((await new JobRepository(d).list()).total).toBe(0)
    expect(await runner().runSchedules(at)).toBe(1)
    expect(await runner().runSchedules(at)).toBe(0)
    expect((await new JobRepository(d).list()).total).toBe(1)
  })
})

describe(`a delivery (${dialectUnderTest})`, () => {
  const PUBLISH = 'Crombolo.ContentPublish'

  async function queued(d: Db, subscriber = 'site'): Promise<string> {
    const [id] = await new WebhookDeliveryRepository(d).enqueue([
      { subscriber, eventAlias: PUBLISH, payload: { alias: PUBLISH, key: 'k' } },
    ])
    return id as string
  }

  const service = (
    d: Db,
    handles: boolean,
    deliver: () => Promise<void> = async () => {},
    more: Partial<WebhookServiceOptions> = {},
  ) =>
    createWebhookService({
      db: d,
      siteEvents: { handles: () => handles, deliver },
      ...more,
    })

  test('a server’s code doesn’t handle waits for one whose code does', async () => {
    const d = await db()
    const deliveries = new WebhookDeliveryRepository(d)
    const heard: string[] = []
    const site = await queued(d)
    const bundle = await queued(d, 'bundle:acme')
    expect(await service(d, false).runDue()).toMatchObject({ claimed: 0, failed: 0 })
    for (const id of [site, bundle])
      expect(await deliveries.byId(id)).toMatchObject({ state: 'pending', attempts: 0 })
    const newer = service(d, true, async () => void heard.push('site'), {
      bundles: [
        {
          id: 'acme',
          events: {
            [PUBLISH]: async () => {
              heard.push('acme')
              return { ok: true }
            },
          },
        },
      ],
    })
    expect(await newer.runDue()).toMatchObject({ claimed: 2, done: 2 })
    expect(heard.sort()).toEqual(['acme', 'site'])
  })

  test('one waiting so holds up nothing behind it, and fails after a day', async () => {
    const d = await db()
    const deliveries = new WebhookDeliveryRepository(d)
    const ids: string[] = []
    for (let n = 0; n < 30; n++) ids.push(await queued(d, 'bundle:gone'))
    const other = await queued(d)
    const start = Date.now()
    const at = (hours: number) => new Date(start + MINUTE + hours * HOUR)
    const without = service(d, true)
    expect(await without.runDue(at(0))).toMatchObject({ claimed: 1, done: 1, failed: 0 })
    expect((await deliveries.byId(other))?.state).toBe('done')
    expect(await without.runDue(at(23))).toMatchObject({ claimed: 0, failed: 0 })
    expect(await without.runDue(at(25))).toMatchObject({ failed: 30 })
    expect(await deliveries.byId(ids[0] as string)).toMatchObject({
      state: 'failed',
      attempts: 0,
      lastError: 'No server has had code that handles this for a day.',
    })
  })

  test('held by a server that died is let go within fifteen minutes, and tried five times in all', async () => {
    const d = await db()
    const deliveries = new WebhookDeliveryRepository(d)
    const id = await queued(d)
    const silent = (ms: number) =>
      d.q
        .updateTable('webhook_delivery')
        .set({ update_date: DbDate.toDb(new Date(Date.now() - ms)) })
        .where('state', '=', 'running')
        .execute()
    await deliveries.claim(id)
    await silent(14 * MINUTE)
    expect(await service(d, true).runDue()).toMatchObject({ claimed: 0 })
    await silent(16 * MINUTE)
    let tries = 1
    const dying = service(d, true, () => {
      tries++
      return new Promise<void>(() => {})
    })
    while (tries < 5) {
      const before = tries
      void dying.runDue()
      const until = Date.now() + 5_000
      while (tries === before && Date.now() < until) await Bun.sleep(5)
      expect(tries).toBe(before + 1)
      await silent(16 * MINUTE)
    }
    expect(await service(d, true).runDue()).toMatchObject({ claimed: 0 })
    expect(await deliveries.byId(id)).toMatchObject({
      state: 'failed',
      attempts: 5,
      lastError: 'The server sending this stopped before it was done.',
    })
  })

  test('another server took over is left alone by the first', async () => {
    const d = await db()
    const deliveries = new WebhookDeliveryRepository(d)
    const id = await queued(d)
    const begun = gate()
    const held = gate()
    const first = service(d, true, async () => {
      begun.open()
      await held.opened
      throw new Error('too late')
    }).runDue()
    await begun.opened
    await d.q
      .updateTable('webhook_delivery')
      .set({ update_date: DbDate.toDb(new Date(Date.now() - HOUR)) })
      .execute()
    await deliveries.releaseStale(new Date(Date.now() - 15 * MINUTE), 5)
    expect(await service(d, true).runDue()).toMatchObject({ done: 1 })
    held.open()
    await first
    expect(await deliveries.byId(id)).toMatchObject({ state: 'done', attempts: 2 })
  })
})
