/** Story 966: an upgrade that fails, is stopped or is killed leaves the older servers right. */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { upgradeRun } from '@crombolo/cli'
import {
  acknowledgeHolding,
  connect,
  currentSchemaState,
  type Db,
  DbDate,
  defineSiteTables,
  endHolding,
  JobRepository,
  readHoldingAck,
  readHoldingAnnouncement,
  recordInLedger,
  type SchemaBuilder,
  touchServer,
  writeKeyValue,
} from '@crombolo/data'
import {
  bootstrapDatabase,
  CacheInstructionPoller,
  type CromboloConfig,
  loadConfig,
  olderServers,
  type ServerHandle,
  siteStatus,
  stepAsideFirst,
  VERSION,
} from '@crombolo/server'
import { dialectUnderTest, migratedDb, resetPostgresSchema } from './support/db.ts'
import { BACKOFFICE, signedInServer } from './support/harness.ts'
import { secondServer } from './support/second-server.ts'

const NEXT = '999.0.0'
const OLD = '0.1.0'

const open: Array<{ close(): Promise<void> }> = []
const pollers: CacheInstructionPoller[] = []
const dirs: string[] = []
afterEach(async () => {
  while (pollers.length > 0) pollers.pop()?.stop()
  while (open.length > 0) await open.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function database() {
  const db = await migratedDb()
  open.push(db)
  return db
}

const seen = (db: Db, nodeId: string, release = OLD) =>
  touchServer(db, { nodeId, version: '1', revision: '1', role: 'web', cromboloVersion: release })

/** Seen by a clock `ms` behind this one's. */
const seenBehind = async (db: Db, nodeId: string, ms: number) => {
  await seen(db, nodeId)
  await db.exec('UPDATE server SET last_seen = ? WHERE node_id = ?', [
    DbDate.toDb(new Date(Date.now() - ms)),
    nodeId,
  ])
}

/** A server of a release from before this story, as it polls: it says once that it holds. */
function olderServer(db: Db, nodeId: string) {
  let held = false
  const poll = async () => {
    const announced = await readHoldingAnnouncement(db)
    if (announced && !held)
      await acknowledgeHolding(db, nodeId, {
        at: new Date().toISOString(),
        release: OLD,
        pages: 0,
        bytes: 0,
        fallback: null,
      })
    held = Boolean(announced)
    await seen(db, nodeId)
  }
  return { poll, holds: () => held }
}

/** A server of this story's release polling, with an upgrade to the next about. */
async function server(
  db: Db,
  options: { staleMs?: number; collects?: () => Promise<void>; pollMs?: number } = {},
) {
  const now = await currentSchemaState(db)
  const stops: string[] = []
  const poller = new CacheInstructionPoller({
    db,
    nodeId: 'this',
    nodeState: { version: now.version, revision: now.revision },
    onInstruction: () => {},
    holdingStaleMs: options.staleMs ?? 60_000,
    holding: {
      start: async () => {
        await options.collects?.()
        return { pages: 0, bytes: 0, fallback: null }
      },
      stop: () => void stops.push('stopped'),
    },
  })
  pollers.push(poller)
  await poller.start(options.pollMs ?? 0)
  return poller
}

const announced = (db: Db, more: Record<string, unknown> = {}) =>
  writeKeyValue(
    db,
    'Crombolo.Upgrade.Holding',
    JSON.stringify({
      release: NEXT,
      steps: ['DropThing'],
      by: 'upgrade',
      at: new Date().toISOString(),
      id: 'one',
      beat: 1,
      ledger: 1_000_000,
      ...more,
    }),
  )

describe(`an upgrade that stops (${dialectUnderTest}, story 966)`, () => {
  describe('crombolo upgrade', () => {
    /** A site a release behind, whose next has a breaking step, then one that fails where told. */
    const site = async (failing: () => boolean) => {
      await resetPostgresSchema()
      const dir = mkdtempSync(join(tmpdir(), 'crombolo-upgrade-'))
      dirs.push(dir)
      const sql = (text: string) => ({ sqlite: [text], postgres: [text] })
      const before = [
        {
          name: 'one',
          release: '1.0.0',
          up: (s: SchemaBuilder) => s.createTable('one', { id: s.integer().primaryKey() }),
        },
      ]
      const config = (steps: object[]): CromboloConfig => ({
        ...loadConfig({
          siteDir: dir,
          componentsDir: join(dir, 'components'),
          schemaDir: join(dir, 'schema'),
          sqliteFile: join(dir, 'site.sqlite'),
          development: false,
        }),
        database: { tables: defineSiteTables(steps as never) },
      })
      await (await bootstrapDatabase(config(before))).db.close()
      const db = await connect({ file: join(dir, 'site.sqlite') })
      open.push(db)
      const next = () =>
        config([
          ...before,
          { name: 'drop', release: '2.0.0', up: (s: SchemaBuilder) => s.dropTable('one') },
          {
            name: 'after',
            release: '2.0.0',
            sql: sql(
              failing() ? 'INSERT INTO nowhere VALUES (1)' : 'CREATE TABLE two (id INTEGER)',
            ),
          },
        ])
      const older = olderServer(db, 'older')
      await older.poll()
      const polling = setInterval(() => void older.poll().catch(() => {}), 200)
      open.push({ close: async () => clearInterval(polling) })
      return { db, next, older }
    }

    test('failing after a breaking step, it keeps the older servers holding until it is finished', async () => {
      let fails = true
      const { db, next, older } = await site(() => fails)
      await expect(upgradeRun(next(), { backupTaken: true })).rejects.toThrow('nowhere')
      await Bun.sleep(500)
      expect(older.holds()).toBe(true)
      expect((await siteStatus(next())).problems.join('\n')).toContain(
        'stopped part-way: run `crombolo upgrade` again to finish it',
      )
      // Nothing breaking is left to run, which is no reason to let them go.
      fails = false
      expect((await upgradeRun(next(), { backupTaken: true })).action).toBe('upgraded')
      await Bun.sleep(500)
      expect(older.holds()).toBe(true)
      expect(await readHoldingAnnouncement(db)).toMatchObject({ release: VERSION })
      expect((await siteStatus(next())).problems.join('\n')).not.toContain('part-way')
      await upgradeRun(next(), { backupTaken: true })
      await Bun.sleep(500)
      expect(older.holds()).toBe(true)
    }, 60_000)
  })

  test('Ctrl-C while it waits lets the servers go', async () => {
    const db = await database()
    await seen(db, 'older')
    const stop = new AbortController()
    const waiting = stepAsideFirst(db, ['DropThing'], 'me', { pollMs: 100, signal: stop.signal })
    await Bun.sleep(300)
    expect(await readHoldingAnnouncement(db)).toBeDefined()
    stop.abort()
    await expect(waiting).rejects.toThrow('Stopped')
    expect(await readHoldingAnnouncement(db)).toBeUndefined()
  }, 20_000)

  describe('an announcement whose upgrade no longer runs', () => {
    test('is dropped by the server that holds for it, which serves again', async () => {
      const db = await database()
      await announced(db)
      const here = await server(db, { staleMs: 300 })
      await here.poll()
      expect(here.holding).toBe(true)
      expect(await readHoldingAck(db, 'this')).toBeDefined()
      await Bun.sleep(400)
      await here.poll()
      expect(here.holding).toBe(false)
      expect(await readHoldingAnnouncement(db)).toBeUndefined()
      expect(await readHoldingAck(db, 'this')).toBeUndefined()
    })

    test('stands while the upgrade says it is there, whatever its clock says', async () => {
      const db = await database()
      const here = await server(db, { staleMs: 400 })
      for (let beat = 0; beat < 5; beat++) {
        await announced(db, { beat, at: '2001-01-01T00:00:00.000Z' })
        await here.poll()
        expect(here.holding).toBe(true)
        await Bun.sleep(200)
      }
    })

    test('stands once a breaking step is in, and once one is finished or from an earlier release', async () => {
      const db = await database()
      const here = await server(db, { staleMs: 100 })
      const stands = async (more: Record<string, unknown>) => {
        await announced(db, more)
        await here.poll()
        await Bun.sleep(200)
        await here.poll()
        return here.holding
      }
      expect(await stands({ id: 'finished', done: true })).toBe(true)
      expect(await stands({ id: undefined, beat: undefined })).toBe(true)
      await recordInLedger(db, { name: 'DropThing', kind: 'contract', durationMs: 1 })
      expect(await stands({ id: 'in', ledger: 0 })).toBe(true)
    })

    test('gives way to the one that stood before it', async () => {
      const db = await database()
      const before = {
        release: '99.0.0',
        steps: ['Before'],
        by: null,
        at: 'x',
        done: true as const,
      }
      await announced(db, { before })
      const here = await server(db, { staleMs: 100 })
      await here.poll()
      await Bun.sleep(200)
      await here.poll()
      expect(here.holding).toBe(true)
      expect(await readHoldingAnnouncement(db)).toEqual(before)
    })

    test('is told of by health, with what to do', async () => {
      const h = await signedInServer()
      open.push(h.db)
      const said = async (more: Record<string, unknown>) => {
        await announced(h.server.db, more)
        const ran = await h.post(
          `${BACKOFFICE}/management/api/v1/health-check-group/Servers/check`,
          {},
        )
        return JSON.stringify(await ran.json())
      }
      expect(await said({ beatAt: '2001-01-01T00:00:00.000Z' })).toContain(
        'Run `crombolo upgrade` again',
      )
      expect(await said({ beatAt: new Date().toISOString() })).toContain('is under way')
      expect(await said({ done: true })).not.toContain('An upgrade to')
    }, 30_000)
  })

  describe('the servers it waits for', () => {
    const wait = (db: Db, more: object = {}) =>
      stepAsideFirst(db, ['DropThing'], 'me', { pollMs: 100, marginMs: 600, ...more })

    test('one whose clock is behind is waited for, and its answer taken', async () => {
      const db = await database()
      const behind = 10 * 60_000
      await seenBehind(db, 'behind', behind)
      let held = false
      const polls = setInterval(async () => {
        if (!held && (await readHoldingAnnouncement(db))) {
          held = true
          await acknowledgeHolding(db, 'behind', {
            at: new Date(Date.now() - behind).toISOString(),
            release: OLD,
            pages: 0,
            bytes: 0,
            fallback: null,
          })
        }
        await seenBehind(db, 'behind', behind)
      }, 100)
      try {
        expect(await wait(db)).toEqual([
          expect.objectContaining({ nodeId: 'behind', state: 'holding' }),
        ])
      } finally {
        clearInterval(polls)
      }
    }, 20_000)

    test('one last seen some minutes ago that says nothing more is not named', async () => {
      const db = await database()
      await seenBehind(db, 'long-gone', 10 * 60_000)
      expect(await wait(db)).toEqual([])
      expect((await olderServers(db)).length).toBe(0)
    }, 20_000)

    test('one holding since an upgrade that was killed is known to hold', async () => {
      const db = await database()
      const older = olderServer(db, 'older')
      await older.poll()
      await announced(db, { release: VERSION })
      await older.poll()
      expect(await wait(db, { timeoutMs: 1_500 })).toEqual([
        expect.objectContaining({ nodeId: 'older', state: 'holding' }),
      ])
    }, 20_000)

    test('an answer left from an earlier upgrade is not taken for one to this', async () => {
      const db = await database()
      await seen(db, 'older')
      await acknowledgeHolding(db, 'older', {
        at: new Date(Date.now() + 3_600_000).toISOString(),
        release: OLD,
        pages: 0,
        bytes: 0,
        fallback: null,
      })
      const [found] = await wait(db, { timeoutMs: 300 })
      expect(found?.state).not.toBe('holding')
    }, 20_000)

    test('one slow to make its holding page goes on saying it is there', async () => {
      const db = await database()
      await announced(db)
      const here = await server(db, { collects: () => Bun.sleep(5_000), pollMs: 0 })
      const held = here.poll()
      const at = async () =>
        String(
          (
            await db.query<{ at: string }>(
              "SELECT last_seen AS at FROM server WHERE node_id = 'this'",
            )
          )[0]?.at,
        )
      await Bun.sleep(2_600)
      const first = await at()
      expect(first).not.toBe('undefined')
      await Bun.sleep(2_100)
      expect(await at()).not.toBe(first)
      await held
    }, 20_000)
  })

  test('a server that starts while one is announced runs no job until it is let go', async () => {
    const h = await signedInServer()
    open.push(h.db)
    const { db } = h.server
    let ran = 0
    await announced(db)
    const starting: ServerHandle = await secondServer(h.server, {
      jobs: { counting: { count: async () => void ran++ } },
    })
    open.push(starting)
    await new JobRepository(db).enqueue({
      owner: 'site',
      name: 'counting.count',
      payload: 'null',
      maxAttempts: 1,
      queuedBy: null,
    })
    expect(starting.health()).toMatchObject({ holding: true })
    starting.backgroundJobs.wake()
    await Bun.sleep(1_000)
    expect(ran).toBe(0)
    await endHolding(db, [])
    await starting.poll()
    starting.backgroundJobs.wake()
    await Bun.sleep(1_000)
    expect(ran).toBe(1)
  }, 60_000)
})
