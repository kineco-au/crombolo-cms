/** Story 1111: a command that opens the site's database is never counted as a server running on it. */

import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  connect,
  type Db,
  liveNodes,
  pauseWrites,
  readHoldingAnnouncement,
  resumeWrites,
} from '@crombolo/data'
import { loadConfig, olderServers, stepAsideFirst } from '@crombolo/server'
import { mediaAdd } from '../packages/cli/src/operations/commands.ts'
import { ok, postgresTools, removeSites, type Site, site } from './support/backup-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, createServer, type Harness, signedInServer } from './support/harness.ts'
import { commandBesideLive } from './support/published.ts'

setDefaultTimeout(120_000)
afterAll(removeSites)

const BESIDE = { watchSiteFiles: false, besideSite: true }

const openedOn = (s: Site) =>
  connect({
    dialect: dialectUnderTest,
    file: s.env.CROMBOLO_SQLITE_FILE as string,
    url: s.env.CROMBOLO_POSTGRES_URL as string,
  })

/** `work` with the site's own environment, as a command run in its folder has it. */
async function inside<T>(s: Site, work: () => Promise<T>): Promise<T> {
  const before = { ...process.env }
  Object.assign(process.env, s.env)
  try {
    return await work()
  } finally {
    for (const name of Object.keys(s.env))
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
  }
}

const seen = async (db: Db) => (await liveNodes(db, { seenWithinMs: 60_000 })).map((n) => n.nodeId)

describe(`a command beside the servers (${dialectUnderTest}, story 1111)`, () => {
  const open: Harness[] = []
  afterEach(async () => {
    while (open.length > 0) await open.pop()?.db.close()
  })
  const started = async (options: Parameters<typeof signedInServer>[0]) => {
    const h = await signedInServer(options)
    open.push(h)
    return h
  }

  test('a site a command makes to work with is not recorded, as it starts or as it polls', async () => {
    const h = await started({ config: { nodeId: 'command' }, server: BESIDE })
    expect(await seen(h.server.db)).toEqual([])
    await h.server.poll()
    expect(await seen(h.server.db)).toEqual([])
  })

  test('a server is, both ways', async () => {
    const h = await started({ config: { nodeId: 'web-1' } })
    expect(await seen(h.server.db)).toEqual(['web-1'])
    await h.server.db.exec('DELETE FROM server')
    await h.server.poll()
    expect(await seen(h.server.db)).toEqual(['web-1'])
  })

  test('its writes are held while editing is paused all the same', async () => {
    const h = await started({ config: { nodeId: 'command' }, server: BESIDE })
    const opened = () =>
      h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: `Work ${crypto.randomUUID()}` })
    await pauseWrites(h.server.db, { reason: 'an upgrade' })
    const refused = await opened()
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(await refused.text()).toContain('Editing is paused')
    await resumeWrites(h.server.db)
    await h.server.poll()
    expect((await opened()).ok).toBe(true)
  })

  test('status and upgrade name no command that ended a moment ago, and the upgrade waits for none', async () => {
    const s = await site()
    ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    ok(s, 'workspace', 'list')
    expect(s.json<{ servers: unknown[] }>('status').servers).toEqual([])

    // As a command of the release before this one would have left it.
    const db = await openedOn(s)
    try {
      await db.exec("UPDATE server SET crombolo_version = '0.1.0'")
      expect(await olderServers(db)).toEqual([])
      const began = performance.now()
      expect(await stepAsideFirst(db, ['DropThing'], 'me', { pollMs: 5_000 })).toEqual([])
      expect(performance.now() - began).toBeLessThan(1_000)
      expect(await readHoldingAnnouncement(db)).toBeUndefined()
    } finally {
      await db.close()
    }
    expect(s.json<{ olderServers: unknown[] }>('upgrade').olderServers).toEqual([])
  })

  test('adding a file that is in the store records none', async () => {
    const s = await site()
    ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    mkdirSync(join(s.dir, 'media'), { recursive: true })
    writeFileSync(join(s.dir, 'media', 'notes.txt'), 'Notes')
    await inside(s, () => mediaAdd(loadConfig({ siteDir: s.dir }, s.dir), { key: 'notes.txt' }))
    const db = await openedOn(s)
    try {
      expect(await seen(db)).toEqual([])
    } finally {
      await db.close()
    }
  })

  test.skipIf(dialectUnderTest === 'postgres' && !postgresTools)(
    'a restore names none, and one still at work reads what was put back',
    async () => {
      const s = await site()
      ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
      ok(s, 'backup')
      const working = await inside(s, () =>
        createServer(loadConfig({ siteDir: s.dir, nodeId: 'command' }, s.dir), BESIDE),
      )
      try {
        await working.db.exec(
          "INSERT INTO key_value (key, value, update_date) VALUES ('since', 'x', '2026-01-01')",
        )
        const ran = await commandBesideLive(['restore', '--last', '--yes', '-o', 'json'], {
          cwd: s.dir,
          env: s.env,
        })
        expect(ran.code, ran.err).toBe(0)
        expect(JSON.parse(ran.out).servers).toEqual([])
        expect(await working.db.query("SELECT value FROM key_value WHERE key = 'since'")).toEqual(
          [],
        )
        await working.db.exec(
          "INSERT INTO key_value (key, value, update_date) VALUES ('later', 'y', '2026-01-01')",
        )
        const db = await openedOn(s)
        try {
          expect(await db.query("SELECT value FROM key_value WHERE key = 'later'")).toEqual([
            { value: 'y' },
          ])
          if (dialectUnderTest === 'sqlite')
            expect(await db.query('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }])
        } finally {
          await db.close()
        }
      } finally {
        await working.close()
      }
      expect(existsSync(join(s.dir, 'backups', '.restoring.json'))).toBe(false)
    },
  )
})
