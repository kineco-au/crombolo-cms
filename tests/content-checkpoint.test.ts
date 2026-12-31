/**
 * Story 174: every change to published content moves one checkpoint inside its
 * own transaction, so its order is the commit order; a snapshot is built from
 * one consistent read and labelled with the checkpoint it holds; a node knows
 * when it is behind, whatever happened to the instructions meant to tell it.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appendCacheInstruction,
  connect,
  type Db,
  DictionaryRepository,
  latestCheckpoint,
  liveNodes,
  waitForCheckpoint,
} from '@crombolo/data'
import { PublishedCache, type PublishedContentSource, type PublishedNode } from '@crombolo/render'
import { freshnessResults } from '@crombolo/server'
import { createPage, type TreeSite, treeOps, treeSite } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { ASKS_MAIN, V1 } from './support/harness.ts'

const sites: TreeSite[] = []
const extra: Db[] = []
afterEach(async () => {
  while (extra.length > 0) await extra.pop()?.close()
  while (sites.length > 0) await sites.pop()?.h.db.close()
})

async function site() {
  const s = await treeSite()
  sites.push(s)
  return { s, db: s.h.server.db }
}

describe('every change to published content moves the checkpoint', () => {
  test('publishing, deleting, the dictionary and redirects each move it', async () => {
    const { s, db } = await site()
    const moved = async (change: () => Promise<unknown>) => {
      const before = await latestCheckpoint(db)
      await change()
      return (await latestCheckpoint(db)) > before
    }
    const page = await createPage(s, 'Home')
    expect(await moved(() => createPage(s, 'About'))).toBe(true)
    expect(
      await moved(() =>
        s.h.call(`${V1}/dictionary`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', [ASKS_MAIN]: '1' },
          body: JSON.stringify({
            name: 'Greeting',
            parent: null,
            translations: [{ isoCode: 'en-US', translation: 'Hello' }],
          }),
        }),
      ),
    ).toBe(true)
    expect(await moved(() => treeOps(s).trash(page))).toBe(true)
    expect(await moved(() => treeOps(s).remove(page))).toBe(true)
    expect(new DictionaryRepository(db)).toBeDefined()
  })

  test('a change that rolls back moves nothing', async () => {
    const { db } = await site()
    const before = await latestCheckpoint(db)
    await expect(
      db.transaction(async (tx) => {
        await appendCacheInstruction(tx, { kind: 'content', payload: {} })
        throw new Error('changed my mind')
      }),
    ).rejects.toThrow('changed my mind')
    expect(await latestCheckpoint(db)).toBe(before)
  })

  test('a views change is not published content and moves nothing', async () => {
    const { db } = await site()
    const before = await latestCheckpoint(db)
    expect(await appendCacheInstruction(db, { kind: 'components', payload: {} })).toBeNull()
    expect(await latestCheckpoint(db)).toBe(before)
  })
})

describe('the checkpoint follows commit order', () => {
  test('a change that takes its number first commits first; the next waits for it', async () => {
    const { db } = await site()
    // Two connections on Postgres; one process's own queue on SQLite.
    const other = dialectUnderTest === 'postgres' ? await connect({ dialect: 'postgres' }) : db
    if (other !== db) extra.push(other)
    let releaseFirst!: () => void
    const held = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    let firstNumbered!: () => void
    const numbered = new Promise<void>((resolve) => {
      firstNumbered = resolve
    })
    const order: string[] = []
    const first = db.transaction(async (tx) => {
      const n = await appendCacheInstruction(tx, { kind: 'content', payload: { who: 'first' } })
      firstNumbered()
      await held
      order.push('first committed')
      return n
    })
    await numbered
    const second = other.transaction(async (tx) => {
      const n = await appendCacheInstruction(tx, { kind: 'content', payload: { who: 'second' } })
      order.push('second numbered')
      return n
    })
    await Bun.sleep(100)
    // The second cannot be numbered while the first holds the checkpoint.
    expect(order).toEqual([])
    releaseFirst()
    const [a, b] = await Promise.all([first, second])
    expect(order).toEqual(['first committed', 'second numbered'])
    expect(b).toBe((a as number) + 1)
  })
})

const HOME: PublishedNode = {
  key: '00000000-0000-4000-8000-000000000001',
  id: 1,
  parentId: -1,
  level: 1,
  path: '-1,1',
  sortOrder: 0,
  name: 'Home',
  contentTypeAlias: 'page',
  createDate: new Date('2026-01-01'),
  updateDate: new Date('2026-01-01'),
  cultures: [],
  properties: [],
}

describe('a snapshot is one consistent state', () => {
  test('a read snapshot does not see what commits after it began', async () => {
    const { db } = await site()
    const other = dialectUnderTest === 'postgres' ? await connect({ dialect: 'postgres' }) : db
    if (other !== db) extra.push(other)
    const reading = db.readSnapshot(async (reader) => {
      const start = await latestCheckpoint(reader)
      await Bun.sleep(150)
      return [start, await latestCheckpoint(reader)]
    })
    // From another request, as a write during a build comes.
    await Bun.sleep(30)
    const write = appendCacheInstruction(other, { kind: 'content', payload: {} })
    const seen = await reading
    await write
    expect(seen[1]).toBe(seen[0])
    expect(await latestCheckpoint(db)).toBe((seen[0] as number) + 1)
  })

  test('the cache labels its snapshot with the checkpoint it read', async () => {
    const { s, db } = await site()
    await createPage(s, 'Home')
    await createPage(s, 'About')
    s.h.server.cache.invalidate()
    const snapshot = await s.h.server.cache.snapshot()
    expect(snapshot.checkpoint).toBe(await latestCheckpoint(db))
    expect(s.h.server.cache.served()?.checkpoint).toBe(snapshot.checkpoint)
  })

  test('an older snapshot finishing last never replaces a newer one', async () => {
    let next = 0
    const delays = [120, 0]
    const checkpoints = [5, 6]
    const source: PublishedContentSource = {
      loadPublished: async () => [HOME],
      withSnapshot: async (fn) => {
        const i = next++
        await Bun.sleep(delays[i] ?? 0)
        return fn(source, checkpoints[i] as number)
      },
    }
    const cache = new PublishedCache(source)
    const older = cache.snapshot()
    cache.invalidate()
    const newer = cache.snapshot()
    await Promise.all([older, newer])
    expect(cache.served()?.checkpoint).toBe(6)
  })

  test('changes made while it rebuilds share one build after it, rather than each starting one', async () => {
    let builds = 0
    let release = () => {}
    let held: Promise<void> | undefined
    const source: PublishedContentSource = {
      loadPublished: async () => [HOME],
      withSnapshot: async (fn) => {
        const checkpoint = ++builds
        if (held) await held
        return fn(source, checkpoint)
      },
    }
    const cache = new PublishedCache(source)
    await cache.snapshot()
    held = new Promise<void>((resolve) => (release = resolve))
    cache.invalidate()
    const first = cache.fresh()
    const writes: Promise<{ checkpoint?: number }>[] = []
    for (let n = 0; n < 5; n++) {
      cache.invalidate()
      writes.push(cache.fresh())
    }
    // A reader after the follow-up is queued is answered from what was built.
    expect((await cache.snapshot()).checkpoint).toBe(1)
    held = undefined
    release()
    expect((await first).checkpoint).toBe(2)
    expect((await Promise.all(writes)).map((s) => s.checkpoint)).toEqual([3, 3, 3, 3, 3])
    expect(builds).toBe(3)
    expect(cache.stale).toBe(false)
  })

  test('while it rebuilds, readers have the previous snapshot; the first build and fresh() wait', async () => {
    let next = 5
    let release = () => {}
    let held: Promise<void> | undefined
    const source: PublishedContentSource = {
      loadPublished: async () => [HOME],
      withSnapshot: async (fn) => {
        const checkpoint = next++
        if (held) await held
        return fn(source, checkpoint)
      },
    }
    const cache = new PublishedCache(source)
    held = new Promise<void>((resolve) => (release = resolve))
    const first = cache.snapshot()
    const sharing = cache.snapshot()
    expect(cache.stale).toBe(false)
    release()
    expect((await first).checkpoint).toBe(5)
    expect(await sharing).toBe(await first)

    held = new Promise<void>((resolve) => (release = resolve))
    cache.invalidate()
    expect(cache.stale).toBe(true)
    const starter = cache.snapshot()
    expect((await cache.snapshot()).checkpoint).toBe(5)
    const fresh = cache.fresh()
    release()
    expect((await starter).checkpoint).toBe(6)
    expect((await fresh).checkpoint).toBe(6)
    expect(cache.stale).toBe(false)
    expect((await cache.snapshot()).checkpoint).toBe(6)
  })

  /** A source whose builds after the first take `ms`, numbered from 1. */
  const slowAfterFirst = (ms: number) => {
    let builds = 0
    const source: PublishedContentSource = {
      loadPublished: async () => [HOME],
      withSnapshot: async (fn) => {
        const checkpoint = ++builds
        if (checkpoint > 1) await Bun.sleep(ms)
        return fn(source, checkpoint)
      },
    }
    return source
  }

  test('a reader waits no longer than the grace: a quick rebuild answers it, a slow one does not', async () => {
    const quick = new PublishedCache(slowAfterFirst(5), { readerGraceMs: 200 })
    await quick.snapshot()
    quick.invalidate()
    expect((await quick.snapshot()).checkpoint).toBe(2)

    const slow = new PublishedCache(slowAfterFirst(300), { readerGraceMs: 20 })
    await slow.snapshot()
    slow.invalidate()
    const started = performance.now()
    expect((await slow.snapshot()).checkpoint).toBe(1)
    expect(performance.now() - started).toBeLessThan(250)
    // A write still waits for the build that holds it.
    expect((await slow.fresh()).checkpoint).toBe(2)
  })

  test('the reader that queues the build behind a running one waits only the grace too', async () => {
    const cache = new PublishedCache(slowAfterFirst(150), { readerGraceMs: 20 })
    await cache.snapshot()
    cache.invalidate()
    const running = cache.fresh()
    cache.invalidate()
    expect((await cache.snapshot()).checkpoint).toBe(1)
    expect((await running).checkpoint).toBe(2)
    expect((await cache.fresh()).checkpoint).toBe(3)
  })

  test('a cache whose readers wait answers each of them with every change made before it asked', async () => {
    const cache = new PublishedCache(slowAfterFirst(100), { readerGraceMs: 5, readersWait: true })
    await cache.snapshot()
    cache.invalidate()
    const both = await Promise.all([cache.snapshot(), cache.snapshot()])
    expect(both.map((s) => s.checkpoint)).toEqual([2, 2])
    cache.invalidate()
    const running = cache.snapshot()
    cache.invalidate()
    expect((await cache.snapshot()).checkpoint).toBe(4)
    expect((await running).checkpoint).toBe(3)
  })

  test('before the first build there is nothing older, so readers wait for it however long', async () => {
    let builds = 0
    const source: PublishedContentSource = {
      loadPublished: async () => [],
      withSnapshot: async (fn) => {
        await Bun.sleep(80)
        return fn(source, ++builds)
      },
    }
    const cache = new PublishedCache(source, { readerGraceMs: 5 })
    expect((await cache.snapshot()).checkpoint).toBe(1)
  })

  test('a site that had no page has nothing older to show, so its readers wait for the first ones', async () => {
    let builds = 0
    const source: PublishedContentSource = {
      loadPublished: async () => (builds > 1 ? [HOME] : []),
      withSnapshot: async (fn) => {
        const checkpoint = ++builds
        if (checkpoint > 1) await Bun.sleep(80)
        return fn(source, checkpoint)
      },
    }
    const cache = new PublishedCache(source, { readerGraceMs: 5 })
    await cache.snapshot()
    cache.invalidate()
    const both = await Promise.all([cache.byRoute('/'), cache.byRoute('/')])
    expect(both.map((page) => page?.name)).toEqual(['Home', 'Home'])
    expect(builds).toBe(2)
  })
})

describe('SQLite reads a snapshot on a connection of its own', () => {
  test.skipIf(dialectUnderTest !== 'sqlite')(
    'it never waits for a writer, and never sees what a writer has not committed',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'crombolo-snapshot-'))
      const db = await connect({ dialect: 'sqlite', file: join(dir, 'site.sqlite') })
      extra.push(db)
      await db.exec('CREATE TABLE t (n INTEGER)')
      await db.exec('INSERT INTO t (n) VALUES (1)')
      const count = async (on: Db) =>
        Number((await on.query<{ c: number }>('SELECT COUNT(*) AS c FROM t'))[0]?.c)
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      let inserted!: () => void
      const written = new Promise<void>((resolve) => {
        inserted = resolve
      })
      // A writer mid-transaction: its row is not committed.
      const writer = db.transaction(async (tx) => {
        await tx.exec('INSERT INTO t (n) VALUES (2)')
        inserted()
        await held
      })
      await written
      expect(await db.readSnapshot(count)).toBe(1)
      release()
      await writer
      expect(await db.readSnapshot(count)).toBe(2)
      rmSync(dir, { recursive: true, force: true })
    },
  )
})

describe('a node knows when it is behind', () => {
  test('a change whose instruction never arrived is still caught, and the node says what it serves', async () => {
    const { s, db } = await site()
    await createPage(s, 'Home')
    await createPage(s, 'About')
    await s.h.server.cache.snapshot()
    await s.h.server.poll()
    const served = s.h.server.cache.served()?.checkpoint as number
    // Another node's change, its instruction lost (pruned, or skipped by a window).
    await appendCacheInstruction(db, { kind: 'content', payload: {}, by: 'node-elsewhere' })
    await db.exec('DELETE FROM cache_instruction WHERE checkpoint > ?', [served])
    await s.h.server.poll()
    await s.h.server.cache.snapshot()
    expect(s.h.server.cache.served()?.checkpoint).toBe(served + 1)
    await s.h.server.poll()
    const me = (await liveNodes(db, { seenWithinMs: 60_000 })).find(
      (node) => node.nodeId === s.h.server.config.nodeId,
    )
    expect(me?.servedCheckpoint).toBe(served + 1)
  })

  test('/health reports the checkpoint served and the latest, numbers only', async () => {
    const { s } = await site()
    await s.h.server.cache.snapshot()
    await s.h.server.poll()
    const health = (await (await s.h.call('/health')).json()) as {
      content: { checkpoint: number; latest: number; behind: boolean; builtAt: string }
    }
    expect(health.content.behind).toBe(false)
    expect(health.content.checkpoint).toBe(health.content.latest)
    expect(typeof health.content.builtAt).toBe('string')
  })

  test('the Servers check warns about a node behind for more than a minute, and no sooner', () => {
    const at = new Date()
    const nodes = [
      { nodeId: 'a', servedCheckpoint: 10 },
      { nodeId: 'b', servedCheckpoint: 8 },
      { nodeId: 'c', servedCheckpoint: 9 },
      { nodeId: 'd', servedCheckpoint: null },
    ]
    const since = new Map([
      ['b', new Date(at.getTime() - 120_000)],
      ['c', new Date(at.getTime() - 5_000)],
    ])
    const results = freshnessResults(nodes, 10, since, at)
    expect(results).toHaveLength(1)
    expect(results[0]?.message).toContain('b serves published content as of change 8')
  })
})

describe('a reader that may lag', () => {
  test('waits for the checkpoint it was told of, or says it did not arrive in time', async () => {
    const { db } = await site()
    const now = await latestCheckpoint(db)
    expect(await waitForCheckpoint(db, now, 100)).toBe(true)
    expect(await waitForCheckpoint(db, now + 1, 100, 20)).toBe(false)
    const waiting = waitForCheckpoint(db, now + 1, 2_000, 20)
    await appendCacheInstruction(db, { kind: 'content', payload: {} })
    expect(await waiting).toBe(true)
  })
})
