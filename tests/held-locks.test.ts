/**
 * Story 559: a merge that stalls does not stall the site. A request holds a
 * content lock for a bounded time, after which what it did is rolled back and
 * it answers busy; a wait for a pooled connection is bounded the same way; and
 * a merge holds two connections, not one for each lock it takes.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type EventSink,
  MergeUndo,
  runWorkspaceMerge,
  SILENT,
  systemActor,
  type WorkspaceFileMerging,
} from '@crombolo/content'
import { typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  connect,
  type Db,
  DocumentRepository,
  type HeldTooLong,
  inRequest,
  Locks,
  WorkspaceRepository,
} from '@crombolo/data'
import type { ServerHandle } from '@crombolo/server'
import { ambient } from '../packages/data/src/ambient.ts'
import { dialectUnderTest } from './support/db.ts'
import { bootServer, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const dbs: Db[] = []
const servers: Array<{ close(): Promise<void> }> = []
const dirs: string[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
  while (servers.length > 0)
    await servers
      .pop()
      ?.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const opened = async (options: Parameters<typeof connect>[0] = {}) => {
  const db = await connect(options)
  dbs.push(db)
  return db
}

const never = () => new Promise<never>(() => {})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

/** Postgres: the connections to this database left in a transaction with nothing running. */
const idleInTransaction = async (db: Db) =>
  Number(
    (
      await db.query<{ n: unknown }>(
        `SELECT count(*) AS n FROM pg_stat_activity
          WHERE datname = current_database() AND state = 'idle in transaction'
            AND state_change < now() - interval '200 milliseconds'`,
      )
    )[0]?.n,
  )

/** Postgres: waits until no connection is left idle in a transaction. */
async function noneLeftOpen(db: Db): Promise<number> {
  let left = await idleInTransaction(db)
  for (let i = 0; i < 30 && left > 0; i++) {
    await Bun.sleep(100)
    left = await idleInTransaction(db)
  }
  return left
}

describe(`a lock a request holds (${dialectUnderTest})`, () => {
  test('held past its bound, it is refused and logged, and the next one gets it', async () => {
    const db = await opened()
    const heard: HeldTooLong[] = []
    db.locks.onHeldTooLong((held) => heard.push(held))
    const started = performance.now()
    const stalled = inRequest(
      'POST /publish',
      () => db.locks.withLock(Locks.ContentTree, never),
      100,
    )
    await expect(stalled).rejects.toMatchObject({
      contention: 'heldTooLong',
      message: 'This took too long, so nothing was changed. Try again in a moment.',
    })
    expect(performance.now() - started).toBeLessThan(2000)
    expect(heard).toEqual([
      { route: 'POST /publish', lock: 'ContentTree', heldMs: expect.any(Number) },
    ])
    expect(heard[0]?.heldMs).toBeGreaterThanOrEqual(90)
    expect(await db.locks.withLock(Locks.ContentTree, async () => 'next')).toBe('next')
  })

  test('outside a request, and for a migration, it is held as long as the work takes', async () => {
    const db = await opened()
    const slow = async () => {
      await Bun.sleep(150)
      return 'done'
    }
    expect(await db.locks.withLock(Locks.ContentTree, slow)).toBe('done')
    expect(await inRequest('POST /x', () => db.locks.withLock(Locks.KeyValues, slow), 50)).toBe(
      'done',
    )
  })

  test('what it did is rolled back, and once cut off it can do no more', async () => {
    const db = await opened()
    await db.exec('DROP TABLE IF EXISTS held_559')
    await db.exec('CREATE TABLE held_559 (v INTEGER)')
    const paused = deferred()
    const finished = deferred()
    const late: unknown[] = []
    const stalled = inRequest(
      'POST /publish',
      () =>
        db.locks.withLock(Locks.MediaTree, () =>
          db.locks.withLock(Locks.ContentTree, () =>
            db.transaction(async (tx) => {
              await tx.exec('INSERT INTO held_559 (v) VALUES (1)')
              await paused.promise
              await tx.exec('INSERT INTO held_559 (v) VALUES (2)').catch((e) => late.push(e))
              await db.locks.withLock(Locks.Domains, async () => {}).catch((e) => late.push(e))
              await db.transaction(async () => {}).catch((e) => late.push(e))
              finished.resolve()
            }),
          ),
        ),
      150,
    )
    await expect(stalled).rejects.toMatchObject({ contention: 'heldTooLong' })
    paused.resolve()
    await finished.promise
    expect(late).toHaveLength(3)
    expect(await db.query('SELECT v FROM held_559')).toEqual([])
    if (dialectUnderTest === 'postgres') expect(await noneLeftOpen(db)).toBe(0)
    await db.exec('DROP TABLE held_559')
  })
})

describe(`a lock's own transaction (${dialectUnderTest})`, () => {
  test.skipIf(dialectUnderTest !== 'postgres')(
    'may say nothing for four hours while the work under it goes on, and any other for a minute',
    async () => {
      const db = await opened()
      const idle = async (tx: Db) =>
        (
          await tx.query<{ idle: string }>(
            "SELECT current_setting('idle_in_transaction_session_timeout') AS idle",
          )
        )[0]?.idle
      const [own, work] = await db.locks.withLock(Locks.ContentTree, async () => [
        await idle(ambient.getStore()?.tx as Db),
        await db.transaction(idle),
      ])
      expect(own).toBe('4h')
      expect(work).toBe('1min')
      expect(await db.transaction(idle)).toBe('1min')
    },
  )

  test.skipIf(dialectUnderTest !== 'postgres')(
    'has Postgres ask after its connection within a minute, and any other as Postgres is set',
    async () => {
      const db = await opened({ poolSize: 1 })
      const asks = async (tx: Db) =>
        (
          await tx.query<Record<string, string>>(
            `SELECT current_setting('tcp_keepalives_idle') AS idle,
                    current_setting('tcp_keepalives_interval') AS every,
                    current_setting('tcp_keepalives_count') AS times`,
          )
        )[0]
      const before = await asks(db)
      const own = await db.locks.withLock(Locks.ContentTree, () =>
        asks(ambient.getStore()?.tx as Db),
      )
      expect(own).toEqual({ idle: '30', every: '10', times: '3' })
      expect(before).not.toEqual(own)
      // The same connection, once the lock is let go.
      expect(await asks(db)).toEqual(before)
    },
  )
})

describe(`a pooled connection (${dialectUnderTest})`, () => {
  test.skipIf(dialectUnderTest !== 'postgres')(
    'with the pool exhausted, a statement answers busy in bounded time and runs once one is free',
    async () => {
      const db = await opened({ poolSize: 2, lockTimeoutMs: 200 })
      const gate = deferred()
      const began = [deferred(), deferred()]
      const holders = began.map((b) =>
        db.transaction(async () => {
          b.resolve()
          await gate.promise
        }),
      )
      await Promise.all(began.map((b) => b.promise))
      const started = performance.now()
      await expect(db.query('SELECT 1')).rejects.toMatchObject({
        contention: 'pool',
        message: 'Someone else is changing this content right now. Try again in a moment.',
      })
      expect(performance.now() - started).toBeLessThan(2000)
      gate.resolve()
      await Promise.all(holders)
      expect(await db.query<{ n: number }>('SELECT 1 AS n')).toEqual([{ n: 1 }])
    },
  )

  test.skipIf(dialectUnderTest !== 'postgres')(
    'with the pool exhausted, the token route answers busy, and answers again once it is free',
    async () => {
      const client = { id: 'crombolo-back-office-pipeline', secret: 'a-pipeline-secret-1' }
      const before = Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
      Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = '0.3'
      let server: ServerHandle
      try {
        server = await bootServer({ config: { apiClient: client } })
      } finally {
        if (before === undefined) delete Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
        else Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = before
      }
      servers.push({ close: () => server.db.close() })
      const token = () =>
        server.fetch(
          new Request(`${ORIGIN}${V1}/security/back-office/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              grant_type: 'client_credentials',
              client_id: client.id,
              client_secret: client.secret,
            }).toString(),
          }),
        )
      expect((await token()).status).toBe(200)
      const gate = deferred()
      // A merge stalled holding what the pool has: every connection, until it lets go.
      const holders = Array.from({ length: 5 }, () =>
        server.db.transaction(() => gate.promise).catch(() => {}),
      )
      await Bun.sleep(100)
      const started = performance.now()
      const busy = await token()
      expect(performance.now() - started).toBeLessThan(3000)
      expect(busy.status).toBe(503)
      expect(((await busy.json()) as { detail: string }).detail).toBe(
        'Someone else is changing this content right now. Try again in a moment.',
      )
      gate.resolve()
      await Promise.all(holders)
      expect((await token()).status).toBe(200)
    },
  )
})

/** A site holding a Page type, as workspace-merge.test.ts's. */
async function mergeSite() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'held-locks-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h: Harness = await signedInServer({
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  servers.push(h.db)
  const db = h.server.db
  const shared = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const input = (key: string, title: string) => ({
    key,
    contentTypeKey: typeKey,
    componentKey: typeTemplateKey(typeKey),
    parentKey: null,
    values: [{ alias: 'title', culture: null, segment: null, value: title }],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  const home = (await shared.create(input(crypto.randomUUID(), 'Welcome'))).key
  await shared.publish(home, null)
  const workspaces = new WorkspaceRepository(db)
  const sale = await workspaces.open({ name: 'Spring sale', ownerKey: crypto.randomUUID() })
  await shared.inWorkspace(sale.id).update(input(home, 'Sale on'))
  const title = async () => (await shared.byKey(home))?.values[0]?.value
  /** A file the merge writes outside its transaction, through the merge's undo. */
  const file = join(root, 'merged.txt')
  const files: WorkspaceFileMerging = {
    plan: async () => ({ conflicts: [], findings: [], ready: null }),
    apply: async (_tx, _ready, undo: MergeUndo) => {
      undo.keep(() => {
        writeFileSync(file, 'merged')
        return () => rmSync(file, { force: true })
      })
      return { after: async () => {} }
    },
  }
  /** Events that wait on `paused` from the first, inside the merge's transaction. */
  const stalling = (paused: Promise<void>, reached?: () => void): EventSink => ({
    record: () => {
      reached?.()
      return paused
    },
  })
  const merge = (events: EventSink) =>
    runWorkspaceMerge(sale, {
      db,
      repository: { nodeState: h.server.schema.nodeState },
      events,
      actor: systemActor('test'),
      userKey: crypto.randomUUID(),
      files,
    })
  return { h, db, sale, workspaces, title, file, stalling, merge }
}

describe(`a merge that stalls (${dialectUnderTest})`, () => {
  test('past its bound it is rolled back whole, files too, and frees its connections', async () => {
    const { db, sale, workspaces, title, file, stalling, merge } = await mergeSite()
    const paused = deferred()
    const cut = inRequest('POST /workspaces/publish', () => merge(stalling(paused.promise)), 300)
    await expect(cut).rejects.toMatchObject({ contention: 'heldTooLong' })
    expect(existsSync(file)).toBe(false)
    expect(await title()).toBe('Welcome')
    expect((await workspaces.byKey(sale.key))?.state).not.toBe('merged')
    // Let it go on: what it does after it was cut off goes nowhere.
    paused.resolve()
    await Bun.sleep(100)
    expect(await title()).toBe('Welcome')
    if (dialectUnderTest === 'postgres') {
      expect(await noneLeftOpen(db)).toBe(0)
      const free = await Promise.all(Array.from({ length: 5 }, () => db.query('SELECT 1 AS n')))
      expect(free).toHaveLength(5)
    }
    // And once it can finish, it does.
    expect((await merge(SILENT)).ok).toBe(true)
    expect(await title()).toBe('Sale on')
    expect(existsSync(file)).toBe(true)
  })

  test.skipIf(dialectUnderTest !== 'postgres')(
    'a merge holds two connections, not one for each lock it takes',
    async () => {
      const { db, title, stalling, merge } = await mergeSite()
      const paused = deferred()
      const reached = deferred()
      const running = merge(stalling(paused.promise, reached.resolve))
      await reached.promise
      await Bun.sleep(300)
      const held = await idleInTransaction(db)
      paused.resolve()
      expect((await running).ok).toBe(true)
      expect(held).toBeGreaterThanOrEqual(1)
      expect(held).toBeLessThanOrEqual(2)
      expect(await title()).toBe('Sale on')
    },
  )
})

test('an undone merge writes nothing more', () => {
  const undo = new MergeUndo()
  const written: string[] = []
  undo.keep(() => {
    written.push('a')
    return () => written.splice(written.indexOf('a'), 1)
  })
  undo.undo()
  expect(written).toEqual([])
  expect(() => undo.keep(() => () => {})).toThrow(
    'Publishing it was undone, so it writes nothing more.',
  )
})
