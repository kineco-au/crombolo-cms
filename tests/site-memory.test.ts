/**
 * Story 699: a site short of memory through its own server: who is told, what waits and what does
 * not, a workspace's preview, the webhooks, and one restart an hour. What it holds is given here.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  claimMemoryRestart,
  type Db,
  forgetMemoryStanding,
  JobRepository,
  memoryStandings,
  pruneMemoryStandings,
  touchServer,
  worstMemoryState,
  writeMemoryStanding,
} from '@crombolo/data'
import {
  type CromboloConfig,
  createBackgroundJobs,
  createJobRunner,
  createWorker,
  type JobOwner,
  loadConfig,
  siteStatus,
  webhookPayload,
} from '@crombolo/server'
import { bannerLines } from '../packages/backoffice-host/plugin/maintenance-words.js'
import { MEMORY_WORDS } from '../packages/server/src/site-memory.ts'
import { pageVerdict, skippedPages } from '../packages/server/src/workspace-checks.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'

const MB = 1024 * 1024
const dirs: string[] = []
const open: Array<{ close(): Promise<unknown> }> = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const limits = (more: Partial<CromboloConfig['memory']> = {}): CromboloConfig['memory'] => ({
  ...loadConfig().memory,
  limitMb: 1000,
  warnPercent: 80,
  shedPercent: 90,
  supervised: false,
  restartMinutes: 5,
  restartEveryMinutes: 60,
  ...more,
})

/** A server whose memory and clock are given; `at` puts it there and has it look. */
async function site(
  memory: Partial<CromboloConfig['memory']> = {},
  more: Partial<CromboloConfig> = {},
) {
  const now = { mb: 100, at: Date.now(), restarts: 0 }
  const h = await signedInServer({
    config: { memory: limits(memory), ...more },
    server: {
      memory: {
        used: () => now.mb * MB,
        now: () => now.at,
        restart: () => {
          now.restarts++
        },
      },
    },
  })
  open.push(h.db)
  const at = async (mb: number, afterMinutes = 0) => {
    now.mb = mb
    now.at += afterMinutes * 60_000
    await h.server.memory?.check()
  }
  const recover = async () => {
    await at(100)
    await at(100, 1.1)
  }
  return { h, now, at, recover }
}

const asked = (h: Harness) =>
  h.json<{ paused: unknown; memory?: string }>(`${BACKOFFICE}/crombolo/api/maintenance`)
const health = async (h: Harness) => {
  const response = await h.server.fetch(new Request('http://localhost/health'))
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

describe(`who is told (${dialectUnderTest})`, () => {
  test('administrators in each state and nobody else; status, its check and /health agree', async () => {
    // A file, so the command line's report can open the database too.
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'site-memory-'))
    dirs.push(dir)
    const { h, at, recover } = await site({}, { sqliteFile: join(dir, 'site.sqlite') })
    const writer = await signInAsGroup(h)
    const states = [
      ['ok', () => at(100)],
      ['close', () => at(850)],
      ['short', () => at(950)],
      ['ok', recover],
    ] as const
    for (const [state, reach] of states) {
      await reach()
      const told = await asked(h)
      expect(told).toEqual(state === 'ok' ? { paused: null } : { paused: null, memory: state })
      expect(await asked(writer)).toEqual({ paused: null })
      const { status, body } = await health(h)
      expect(status).toBe(200)
      expect(body).toMatchObject({
        ok: true,
        degraded: state === 'short',
        memory: { state, limitMb: 1000 },
      })
      const report = await siteStatus(h.server.config)
      expect(report.memory).toMatchObject({ limitMb: 1000, supervised: false })
      expect(report.memory.servers.map((server) => server.state)).toEqual([state])
      expect(report.warnings.filter((warning) => warning.includes('memory'))).toHaveLength(
        state === 'ok' ? 0 : 1,
      )
      const checked = (await (
        await h.post(`${V1}/health-check-group/Servers/check`, {})
      ).json()) as { checks: Array<{ results: Array<{ message: string; resultType: string }> }> }
      const result = checked.checks.at(-1)?.results[0]
      expect(result?.resultType).toBe(
        { ok: 'Success', close: 'Warning', short: 'Error' }[state] as string,
      )
      if (state !== 'ok') expect(result?.message).toContain(MEMORY_WORDS[state])
    }
  }, 30_000)

  test('held back, it says a larger instance is needed', async () => {
    const { h, at, now } = await site({ supervised: true })
    await at(950)
    await at(950, 6)
    expect((await asked(h)).memory).toBe('held')
    expect((await health(h)).body).toMatchObject({ degraded: true, memory: { state: 'held' } })
    expect(now.restarts).toBe(0)
  }, 20_000)

  test('with no limit known nothing watches, and nothing says anything', async () => {
    const h = await signedInServer({ config: { memory: limits({ limitMb: undefined }) } })
    open.push(h.db)
    expect(h.server.memory).toBeUndefined()
    const { body } = await health(h)
    expect(Object.keys(body)).not.toContain('memory')
    expect(Object.keys(body)).not.toContain('degraded')
    expect(await asked(h)).toEqual({ paused: null })
    const groups = await h.json<{ checks: Array<{ name: string }> }>(
      `${V1}/health-check-group/Servers`,
    )
    expect(groups.checks.map((check) => check.name)).not.toContain('Memory')
    expect(await memoryStandings(h.server.db)).toEqual([])
  }, 20_000)

  test('a worker says it at /health, and what it says goes when it stops', async () => {
    const h = await signedInServer({ config: { memory: limits({ limitMb: undefined }) } })
    if (dialectUnderTest === 'sqlite') return void (await h.db.close())
    open.push(h.db)
    const worker = await createWorker(
      loadConfig({ role: 'worker', nodeId: 'worker', memory: limits() }),
      { memory: { used: () => 950 * MB } },
    )
    try {
      await worker.memory?.check()
      expect(
        await (await worker.fetch(new Request('http://localhost/health'))).json(),
      ).toMatchObject({ degraded: true, memory: { state: 'short' } })
    } finally {
      await worker.close()
    }
    expect(await memoryStandings(h.server.db)).toEqual([])
  }, 20_000)

  test("the banner's lines are the approved ones, below editing paused", () => {
    expect(bannerLines({ paused: null })).toEqual([])
    expect(bannerLines({ paused: null, memory: 'close' })).toEqual([
      'The site is close to its memory limit.',
    ])
    expect(bannerLines({ paused: null, memory: 'short' })).toEqual([
      'The site is short of memory. Previews and background jobs are paused.',
    ])
    const both = bannerLines({ paused: { reason: null, until: null }, memory: 'held' })
    expect(both).toHaveLength(2)
    expect(both[1]).toBe('The site is short of memory. It needs a larger instance.')
    for (const state of ['close', 'short', 'held'] as const)
      expect(bannerLines({ paused: null, memory: state })).toEqual([MEMORY_WORDS[state]])
  })
})

describe(`the webhooks (${dialectUnderTest})`, () => {
  const memoryEvents = async (db: Db) =>
    (
      await db.q
        .selectFrom('content_event')
        .select(['kind', 'facts'])
        .where('kind', 'like', 'memory-%')
        .orderBy('create_date')
        .execute()
    ).map((row) => ({ kind: row.kind, facts: JSON.parse(String(row.facts)) }))

  test('hear once of each change, with the limit, what is in use and what is paused', async () => {
    const { h, at, recover } = await site()
    for (let n = 0; n < 3; n++) await at(850)
    for (let n = 0; n < 3; n++) await at(950)
    await recover()
    await recover()
    const events = await memoryEvents(h.server.db)
    expect(events.map((event) => event.kind).sort()).toEqual(['memory-recovered', 'memory-short'])
    const short = events.find((event) => event.kind === 'memory-short')
    const nodeId = h.server.memory && (await memoryStandings(h.server.db))[0]?.nodeId
    expect(short?.facts.webhook).toMatchObject({ alias: 'Crombolo.MemoryShort' })
    expect(webhookPayload(short?.facts.webhook, 'minimal')).toEqual({
      Id: nodeId,
      Memory: {
        Server: nodeId,
        LimitMb: 1000,
        UsedMb: 950,
        Paused: ['previews', 'background jobs'],
      },
    })
    const offered = await h.json<{ items: Array<{ alias: string }> }>(
      `${V1}/webhook/events?skip=0&take=500`,
    )
    const aliases = offered.items.map((event) => event.alias)
    for (const name of ['Short', 'Recovered', 'Restart', 'RestartHeld'])
      expect(aliases).toContain(`Crombolo.Memory${name}`)
  }, 20_000)

  test('a restart is made once and told of; a second within the hour is held back', async () => {
    const { h, at, now, recover } = await site({ supervised: true })
    await at(100, 30)
    await at(950)
    await at(950, 5.1)
    expect(now.restarts).toBe(1)
    const kinds = async () => (await memoryEvents(h.server.db)).map((event) => event.kind).sort()
    expect(await kinds()).toEqual(['memory-restart', 'memory-short'])
    expect(await claimMemoryRestart(h.server.db, 60 * 60_000, new Date(now.at))).toBe(false)
    await recover()
    expect(now.restarts).toBe(1)
  }, 20_000)
})

describe(`the site's turn to restart (${dialectUnderTest})`, () => {
  test('is one within the time, whoever asks, and again after it', async () => {
    const db = await migratedDb()
    open.push(db)
    const start = new Date('2026-12-21T10:00:00Z')
    const later = (minutes: number) => new Date(start.getTime() + minutes * 60_000)
    const hour = 60 * 60_000
    const first = await Promise.all([1, 2, 3].map(() => claimMemoryRestart(db, hour, start)))
    expect(first.filter(Boolean)).toHaveLength(1)
    expect(await claimMemoryRestart(db, hour, later(59))).toBe(false)
    expect(await claimMemoryRestart(db, hour, later(60))).toBe(true)
    expect(await claimMemoryRestart(db, hour, later(61))).toBe(false)
  })

  test('standings are of running servers only, the worst told, and old ones removed', async () => {
    const db = await migratedDb()
    open.push(db)
    const standing = (nodeId: string, state: 'ok' | 'close' | 'short') =>
      writeMemoryStanding(db, {
        nodeId,
        state,
        limitMb: 512,
        usedMb: 400,
        since: new Date().toISOString(),
        paused: [],
      })
    await touchServer(db, { nodeId: 'a', address: 'a', version: '1.0.0', revision: '0' } as never)
    await standing('a', 'close')
    await standing('gone', 'short')
    expect((await memoryStandings(db)).map((s) => s.nodeId)).toEqual(['a'])
    expect(worstMemoryState(await memoryStandings(db))).toBe('close')
    expect(worstMemoryState([{ state: 'ok' }, { state: 'held' }, { state: 'short' }])).toBe('held')
    expect(worstMemoryState([])).toBeUndefined()
    const rows = async () =>
      (
        await db.q
          .selectFrom('key_value')
          .select('key')
          .where('key', 'like', 'crombolo:memory:%')
          .execute()
      ).length
    await pruneMemoryStandings(db)
    expect(await rows()).toBe(2)
    await pruneMemoryStandings(db, new Date(Date.now() + 25 * 60 * 60_000))
    expect(await rows()).toBe(0)
    await standing('a', 'ok')
    await forgetMemoryStanding(db, 'a')
    expect(await rows()).toBe(0)
  })
})

describe(`the jobs that can wait (${dialectUnderTest})`, () => {
  test('clean-up and indexing wait and are then run; publishing, forms and webhooks go on', async () => {
    const db = await migratedDb()
    open.push(db)
    const ran: Record<string, number> = {}
    const count = (name: string) => async () => {
      ran[name] = (ran[name] ?? 0) + 1
      return { claimed: 0, done: 0, retrying: 0, failed: 0 } as never
    }
    let waiting = true
    const jobs = createBackgroundJobs({
      db,
      cache: undefined as never,
      operations: { publishScheduled: count('publishing') } as never,
      nodeState: { version: '1.0.0', revision: '0' },
      nodeId: 'node',
      versionCleanup: {
        enabled: false,
        keepAllVersionsNewerThanDays: 0,
        keepLatestVersionPerDayForDays: 0,
      },
      scheduledPublishingMs: 3_600_000,
      searchIndexingMs: 5,
      cleanupMs: 100,
      formHandlersMs: 5,
      webhooksMs: 5,
      formHandlers: { runDue: count('forms') } as never,
      webhooks: { runDue: count('webhooks') },
      mediaFiles: { cleanupExpired: count('cleanup') } as never,
      waiting: () => waiting,
    })
    jobs.start()
    await Bun.sleep(150)
    expect(ran.forms).toBeGreaterThan(0)
    expect(ran.webhooks).toBeGreaterThan(0)
    expect(ran.cleanup).toBeUndefined()
    waiting = false
    jobs.resume()
    await Bun.sleep(1)
    expect(ran.cleanup).toBe(1)
    await jobs.stop()
  })

  test('a job left in the queue keeps its place, and those beside it run', async () => {
    const db = await migratedDb()
    open.push(db)
    const ran: string[] = []
    const owner = (id: string, names: string[]): JobOwner => ({
      id,
      handlers: new Map(names.map((name) => [name, () => void ran.push(`${id}.${name}`)])),
      schedules: [],
      context: () => ({}),
      on: () => true,
    })
    let waiting = true
    const runner = createJobRunner({
      db,
      nodeId: 'a',
      owners: () => [owner('core', ['translate', 'media']), owner('site', ['translate'])],
      waiting: () => (waiting ? [{ owner: 'core', name: 'translate' }] : []),
    })
    const id = await runner.jobsFor('core', null).enqueue('translate')
    await runner.jobsFor('core', null).enqueue('media')
    await runner.jobsFor('site', null).enqueue('translate')
    await runner.runDue()
    expect(ran.sort()).toEqual(['core.media', 'site.translate'])
    expect((await new JobRepository(db).get(id))?.state).toBe('queued')
    waiting = false
    await runner.runDue()
    expect(ran).toContain('core.translate')
  })
})

test("a workspace's page not rendered for want of memory is not a broken one, and is listed as such", () => {
  expect(pageVerdict({ status: 'paused', error: 'Previews are off for now' } as never)).toEqual({
    ok: true,
    skipped: 'previews-paused',
  })
  expect(
    skippedPages([
      { key: 'k', name: 'Home', url: '/', ok: true, skipped: 'previews-paused' } as never,
    ]),
  ).toMatchObject([{ why: 'previews-paused', says: '"Home": Previews are off for now.' }])
})

test('a published page is served and an edit saved while it is short', async () => {
  const { h, at } = await site()
  await at(990)
  const made = await h.post(`${V1}/data-type`, {
    name: 'Made while short',
    editorAlias: 'Umbraco.TextBox',
    editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
    values: [],
  })
  expect(made.status, await made.clone().text()).toBe(201)
  expect((await h.server.fetch(new Request('http://localhost/nothing'))).status).toBe(404)
}, 20_000)
