/**
 * What waits for a long transaction on SQLite, as an undo of many items is (story 1263): a beat
 * keeps its place before whoever would call its job dead, a job runs once, and what a person saves
 * is saved. CROMBOLO_TEST_LONG_SECONDS makes it as long as a real one. docs/architecture.md.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  connect,
  cromboloPlan,
  type Db,
  DbDate,
  inRequest,
  JobRepository,
  Locks,
  migrate,
} from '@crombolo/data'
import { createJobRunner, type JobOwner } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { operationsSite } from './support/workspace-operations.ts'

const HELD_MS = Number(process.env.CROMBOLO_TEST_LONG_SECONDS ?? 1) * 1000
setDefaultTimeout(3 * HELD_MS + 60_000)

const ends: Array<() => unknown> = []
afterEach(async () => {
  while (ends.length > 0) await ends.pop()?.()
})

const inFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), 'beside-long-'))
  ends.push(() => rmSync(folder, { recursive: true, force: true }))
  return join(folder, 'site.sqlite')
}

/** A transaction that goes on working, and lets the server's thread go between its statements. */
async function longWork(db: Db) {
  const { promise: begun, resolve } = Promise.withResolvers<void>()
  let done = false
  const over = db
    .transaction(async (tx) => {
      const until = performance.now() + HELD_MS
      while (performance.now() < until) {
        await tx.exec("UPDATE key_value SET value = value WHERE key = 'long-work'")
        resolve()
        await Bun.sleep(5)
      }
    })
    .finally(() => {
      done = true
    })
  await begun
  return { over, isOver: () => done }
}

async function onFile(): Promise<Db> {
  const db = await connect({ dialect: 'sqlite', file: inFolder() })
  ends.push(() => db.close())
  await migrate(db, cromboloPlan)
  return db
}

const site = (handlers: Record<string, () => unknown>): JobOwner => ({
  id: 'site',
  handlers: new Map(Object.entries(handlers)) as unknown as JobOwner['handlers'],
  schedules: [],
  context: () => ({}),
  on: () => true,
})

const until = async (what: () => Promise<boolean>) => {
  const end = performance.now() + 15_000
  while (!(await what())) {
    if (performance.now() > end) throw new Error('It did not happen in time.')
    await Bun.sleep(20)
  }
}

describe('beside a long transaction on SQLite (story 1263)', () => {
  test('a job that beats meanwhile is not called dead by who looks after it', async () => {
    const db = await onFile()
    const jobs = new JobRepository(db)
    const owners = () => [site({ 'a.long': () => {} })]
    const id = await createJobRunner({ db, nodeId: 'one', owners })
      .jobsFor('site', null)
      .enqueue('a.long')
    const job = await jobs.claimNext('one')
    if (!job) throw new Error('It was not claimed.')
    const silent = DbDate.toDb(new Date(Date.now() - 180_000))
    await db.q.updateTable('job').set({ claimed_at: silent }).execute()
    const long = await longWork(db)
    const beat = jobs.heartbeat(job)
    const released = jobs.releaseStale(new Date(Date.now() - 120_000))
    expect(long.isOver()).toBe(false)
    expect(await beat).toBe(true)
    expect(await released).toBe(0)
    expect(long.isOver()).toBe(true)
    expect((await jobs.get(id))?.state).toBe('running')
  })

  test('a job that runs and one that waits are each run once', async () => {
    const db = await onFile()
    const ran: string[] = []
    const { promise: go, resolve: finish } = Promise.withResolvers<void>()
    const { promise: started, resolve: starts } = Promise.withResolvers<void>()
    const owner = site({
      'a.long': async () => {
        ran.push('long')
        starts()
        await go
      },
      'a.next': () => void ran.push('next'),
    })
    const runner = (nodeId: string) => {
      const owners = () => [owner]
      const one = createJobRunner({ db, nodeId, owners, intervalMs: 50, graceMs: 100 })
      ends.push(() => one.stop())
      return one
    }
    const jobs = new JobRepository(db)
    const stateOf = async (id: string) => (await jobs.get(id))?.state
    const [one, two, three] = [runner('one'), runner('two'), runner('three')]
    const running = await one.jobsFor('site', null).enqueue('a.long')
    one.start()
    await started
    const waiting = await one.jobsFor('site', null).enqueue('a.next')
    const long = await longWork(db)
    two.start()
    three.start()
    await long.over
    await until(async () => (await stateOf(waiting)) === 'succeeded')
    expect(await stateOf(running)).toBe('running')
    finish()
    await until(async () => (await stateOf(running)) === 'succeeded')
    expect(ran).toEqual(['long', 'next'])
  })

  test('the time a request waits for the connection is not time it held its content lock', async () => {
    const db = await onFile()
    const long = await longWork(db)
    const bound = HELD_MS / 2
    const saved = inRequest(
      'PUT /page',
      () =>
        db.locks.withLock(Locks.ContentTree, () =>
          db.transaction(async (tx) => {
            await tx.exec("UPDATE key_value SET value = value WHERE key = 'saved'")
            return 'saved'
          }),
        ),
      bound,
    )
    expect(await saved).toBe('saved')
    expect(long.isOver()).toBe(true)
    const stalled = inRequest(
      'PUT /page',
      () =>
        db.locks.withLock(Locks.ContentTree, async () => {
          await db.query('SELECT 1')
          await new Promise(() => {})
        }),
      100,
    )
    await expect(stalled).rejects.toMatchObject({ contention: 'heldTooLong' })
  })

  test('what a person saves is saved, on SQLite once that has ended, also where they gave up; again, it is refused as older', async () => {
    const s = await operationsSite({ config: { sqliteFile: inFolder() } })
    ends.push(() => s.close())
    const server = Bun.serve({ ...s.h.server.serveOptions, port: 0 })
    ends.push(() => server.stop(true))
    const at = `http://localhost:${server.port}${V1}/document/${await s.make('document', 'Offers')}`
    const headers = {
      cookie: s.h.cookie(),
      'content-type': 'application/json',
      'crombolo-workspace': await s.opened('Work'),
    }
    type Page = { variants: Array<{ name: string }> }
    const read = async () => {
      const answer = await fetch(at, { headers })
      return { page: (await answer.json()) as Page, revision: String(answer.headers.get('etag')) }
    }
    const save = (
      { page, revision }: Awaited<ReturnType<typeof read>>,
      name: string,
      ms?: number,
    ) =>
      fetch(at, {
        method: 'PUT',
        headers: { ...headers, 'if-match': revision },
        body: JSON.stringify({ ...page, variants: page.variants.map((v) => ({ ...v, name })) }),
        ...(ms ? { signal: AbortSignal.timeout(ms) } : {}),
      })
    const nameNow = async () => (await read()).page.variants[0]?.name

    const first = await read()
    const long = await longWork(s.h.server.db)
    const saved = await save(first, 'Deals')
    expect(`${saved.status} ${await saved.text()}`).toMatch(/^20[04] /)
    // Postgres gives the long one a connection of its own, so there nothing waits for it.
    const waits = dialectUnderTest === 'sqlite'
    expect(long.isOver()).toBe(waits)
    expect(await nameNow()).toBe('Deals')
    if (!waits) return long.over

    const second = await read()
    const again = await longWork(s.h.server.db)
    await expect(save(second, 'Bargains', HELD_MS / 4)).rejects.toThrow()
    expect(again.isOver()).toBe(false)
    const twice = await save(second, 'Bargains')
    expect(twice.status).toBe(412)
    expect(await nameNow()).toBe('Bargains')
  })
})
