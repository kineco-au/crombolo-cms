/**
 * Story 623: two nodes serving the back office live together past a deploy's length are named
 * in a warning, once in the log, in the Servers health check and in `crombolo status`; never
 * refused, and `/health` stays 200. docs/operations.md, "One api node".
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type Db, DbDate, type LiveNode, touchServer, writeKeyValue } from '@crombolo/data'
import {
  BACK_OFFICE_KEY,
  backOfficeOverlap,
  createBackOfficeWatch,
  createDiagnosticsPort,
  fileSystemMediaStore,
  loadConfig,
  nextSeen,
  overlapLogLine,
  overlapWarning,
  readBackOfficeSeen,
  siteStatus,
} from '@crombolo/server'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

const MINUTE = 60_000
const T0 = new Date('2026-12-18T10:00:00.000Z')
const after = (minutes: number) => new Date(T0.getTime() + minutes * MINUTE)

const node = (nodeId: string, role: string | null): LiveNode => ({
  nodeId,
  role,
  version: '1',
  revision: '1',
  cromboloVersion: null,
  lastSeen: T0,
  servedCheckpoint: null,
  servedAt: null,
})

describe('which nodes count, and for how long', () => {
  test('two api or all nodes are noted from when they were first seen together', () => {
    const live = [node('api-1', 'api'), node('all-1', 'all')]
    expect(nextSeen(live, undefined, T0)).toEqual({
      'api-1': T0.toISOString(),
      'all-1': T0.toISOString(),
    })
    // Each keeps when it was first seen; one alone, or none, is nothing to note.
    expect(nextSeen(live, { 'api-1': 'earlier' }, after(5))).toEqual({
      'api-1': 'earlier',
      'all-1': after(5).toISOString(),
    })
    expect(nextSeen([node('api-1', 'api')], { 'api-1': 'earlier' }, T0)).toBeUndefined()
  })

  test('web and worker nodes, and rows from before roles were recorded, do not count', () => {
    const live = [
      node('api-1', 'api'),
      node('web-1', 'web'),
      node('worker-1', 'worker'),
      node('old', null),
    ]
    expect(nextSeen(live, undefined, T0)).toBeUndefined()
    expect(backOfficeOverlap(live, undefined, after(60))).toBeUndefined()
  })

  test('warns only once two have been together longer than ten minutes', () => {
    const live = [node('api-1', 'api'), node('api-2', 'api')]
    const seen = nextSeen(live, undefined, T0)
    expect(backOfficeOverlap(live, seen, after(9))).toBeUndefined()
    expect(backOfficeOverlap(live, seen, after(25))).toEqual({
      nodes: ['api-1', 'api-2'],
      since: T0.toISOString(),
      minutes: 25,
    })
    // Together since the second was first seen, not since the oldest started.
    const later = { 'api-1': after(-600).toISOString(), 'api-2': after(20).toISOString() }
    expect(backOfficeOverlap(live, later, after(25))).toBeUndefined()
  })

  test('in the approved words', () => {
    expect(overlapWarning({ nodes: ['api-1', 'api-2'], minutes: 25 })).toBe(
      'Multiple API servers are running: api-1 and api-2, for 25 minutes. Running multiple API servers at once is not supported. Stop all but one.',
    )
    expect(overlapLogLine(['api-1', 'api-2'])).toBe(
      'Multiple API servers are running: api-1 and api-2. Running multiple API servers at once is not supported (docs/operations.md).',
    )
    expect(overlapWarning({ nodes: ['a', 'b', 'c'], minutes: 11 })).toContain('a, b and c, for 11')
  })
})

// Roles are split across processes sharing one database, which the suite's in-memory SQLite,
// one per process, cannot be: docs/testing.md, "One database only".
const postgres = test.skipIf(dialectUnderTest !== 'postgres')

describe(`two nodes serving the back office (${dialectUnderTest})`, () => {
  const dbs: Db[] = []
  const open: Harness[] = []
  const dirs: string[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
    while (dbs.length > 0)
      await dbs
        .pop()
        ?.close()
        .catch(() => {})
    while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  })

  async function cluster(...nodes: Array<[string, string]>): Promise<Db> {
    const db = await migratedDb()
    dbs.push(db)
    for (const [nodeId, role] of nodes)
      await touchServer(db, { nodeId, version: '1', revision: '1', role })
    return db
  }

  /** A node last seen `minutes` ago: one that stopped, or crashed and is still listed. */
  const lastSeen = (db: Db, nodeId: string, minutes: number) =>
    db.q
      .updateTable('server')
      .set({ last_seen: DbDate.toDb(new Date(Date.now() - minutes * MINUTE)) })
      .where('node_id', '=', nodeId)
      .execute()

  function watch(db: Db) {
    const said: string[] = []
    let at = new Date()
    const w = createBackOfficeWatch({
      db,
      config: { role: 'api', dialect: 'postgres' },
      now: () => at,
      warn: (line) => said.push(line),
    })
    return {
      said,
      check: () => w.check(),
      later: (minutes: number) => {
        at = new Date(at.getTime() + minutes * MINUTE)
      },
    }
  }

  const servers = async (db: Db, now: Date) => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'back-office-'))
    dirs.push(dir)
    const port = createDiagnosticsPort({
      config: loadConfig(),
      db,
      media: fileSystemMediaStore(dir),
      now: () => now,
    })
    return ((await port.run('Servers')) ?? [])[0]?.results ?? []
  }

  postgres(
    'two api nodes past the limit are named once in the log and in the Servers check',
    async () => {
      mkdirSync(join(process.cwd(), 'output'), { recursive: true })
      const db = await cluster(
        ['api-1', 'api'],
        ['api-2', 'api'],
        ['web-1', 'web'],
        ['worker-1', 'worker'],
      )
      const w = watch(db)
      expect(await w.check()).toBeUndefined()
      w.later(25)
      expect(await w.check()).toMatchObject({ nodes: ['api-1', 'api-2'], minutes: 25 })
      w.later(1)
      await w.check()
      expect(w.said).toEqual([
        'Multiple API servers are running: api-1 and api-2. Running multiple API servers at once is not supported (docs/operations.md).',
      ])
      const results = await servers(db, new Date(Date.now() + 25 * MINUTE))
      expect(results[0]).toMatchObject({
        resultType: 'Warning',
        message:
          'Multiple API servers are running: api-1 and api-2, for 25 minutes. Running multiple API servers at once is not supported. Stop all but one.',
      })
      expect(results.some((r) => r.resultType === 'Error')).toBe(false)
    },
  )

  postgres('a node replaced by another within the limit warns nobody', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const db = await cluster(['api-1', 'api'], ['api-2', 'api'])
    const w = watch(db)
    await w.check()
    // The old node stops a few minutes into the deploy.
    await lastSeen(db, 'api-1', 2)
    w.later(25)
    expect(await w.check()).toBeUndefined()
    expect(await readBackOfficeSeen(db)).toBeUndefined()
    expect(w.said).toEqual([])
    const results = await servers(db, new Date(Date.now() + 25 * MINUTE))
    expect(results.map((r) => r.message).join('\n')).not.toContain('Multiple API servers')
  })

  postgres('a node that crashed, and is still listed until it ages out, is not live', async () => {
    const db = await cluster(['api-1', 'api'], ['api-2', 'all'])
    await lastSeen(db, 'api-1', 3)
    await writeKeyValue(
      db,
      BACK_OFFICE_KEY,
      JSON.stringify({ 'api-1': after(-60).toISOString(), 'api-2': after(-60).toISOString() }),
    )
    const w = watch(db)
    expect(await w.check()).toBeUndefined()
    expect(w.said).toEqual([])
  })

  postgres(
    'crombolo status names them, and /health stays 200',
    async () => {
      const root = mkdtempSync(join(process.cwd(), 'output', 'back-office-site-'))
      dirs.push(root)
      writeFiles(root, { 'schema/schema.ts': schemaTs('1.0.0') })
      const h = await signedInServer({
        config: { siteDir: root, schemaDir: join(root, 'schema'), nodeId: 'api-1', role: 'api' },
      })
      open.push(h)
      await touchServer(h.server.db, { nodeId: 'api-2', version: '1', revision: '1', role: 'api' })
      const since = new Date(Date.now() - 20 * MINUTE - 5_000).toISOString()
      await writeKeyValue(
        h.server.db,
        BACK_OFFICE_KEY,
        JSON.stringify({ 'api-1': since, 'api-2': since }),
      )

      const report = await siteStatus(h.server.config)
      expect(report.backOffice).toEqual({
        nodes: ['api-1', 'api-2'],
        since,
        warning:
          'Multiple API servers are running: api-1 and api-2, for 20 minutes. Running multiple API servers at once is not supported. Stop all but one.',
      })
      // A warning, not a problem: the exit is unchanged.
      expect(report.problems.join('\n')).not.toContain('Multiple API servers')

      const health = await h.server.fetch(new Request('http://localhost/health'))
      expect(health.status).toBe(200)
      expect(((await health.json()) as { ok: boolean }).ok).toBe(true)
    },
    30_000,
  )
})
