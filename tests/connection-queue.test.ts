/**
 * Whose turn a SQLite connection is (story 1263): a transaction has it from beginning to end, what
 * others ask waits in order, and what could only wait for ever is refused.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ContentBusyError, connect, type Db, sql } from '@crombolo/data'
import { countedIn } from '../packages/data/src/connection-queue.ts'
import { stalledWaits } from './support/stalled-waits.ts'

const ends: Array<() => unknown> = []
afterEach(async () => {
  while (ends.length > 0) await ends.pop()?.()
})

async function database(file = true, lockTimeoutMs = 5000): Promise<Db> {
  const folder = mkdtempSync(join(tmpdir(), 'queue-'))
  const db = await connect({
    dialect: 'sqlite',
    file: file ? join(folder, 'site.sqlite') : ':memory:',
    lockTimeoutMs,
  })
  ends.push(
    () => rmSync(folder, { recursive: true }),
    () => db.close(),
  )
  await db.exec('CREATE TABLE line (says TEXT)')
  return db
}
const say = (db: Db, says: string) => db.exec('INSERT INTO line VALUES (?)', [says])
const said = async (db: Db) =>
  (await db.query<{ says: string }>('SELECT says FROM line ORDER BY rowid')).map((l) => l.says)

/** What `work` does once it is called, on a chain of its own whoever calls it. */
function elsewhere<T>(work: () => Promise<T>): () => Promise<T> {
  let start!: () => void
  const done = new Promise<void>((resolve) => {
    start = resolve
  }).then(work)
  done.catch(() => {})
  return () => {
    start()
    return done
  }
}

describe.each([
  ['on a file', true],
  ['in memory', false],
])('a SQLite connection %s (story 1263)', (_, file) => {
  test('is a transaction’s alone, though the thread is never given up', async () => {
    const db = await database(file)
    const transaction = db
      .transaction(async (tx) => {
        for (let at = 0; at < 20; at++) await say(tx, `mine ${at}`)
        throw new Error('It fails')
      })
      .catch(() => {})
    const other = (async () => {
      for (let at = 0; at < 5; at++) {
        expect(await said(db)).toEqual(Array.from({ length: at }, (_, n) => `other ${n}`))
        await say(db, `other ${at}`)
      }
    })()
    await Promise.all([transaction, other])
    expect(await said(db)).toHaveLength(5)
  })

  test('is given in the order it was asked for', async () => {
    const db = await database(file)
    const first = db.transaction(async (tx) => {
      await Bun.sleep(30)
      await say(tx, 'first')
    })
    await Bun.sleep(5)
    await Promise.all([
      first,
      say(db, 'second'),
      db.transaction((tx) => say(tx, 'third')),
      say(db, 'fourth'),
      db.transaction((tx) => say(tx, 'fifth')),
    ])
    expect(await said(db)).toEqual(['first', 'second', 'third', 'fourth', 'fifth'])
  })

  test('is still the transaction’s for what it calls with the site’s own handle', async () => {
    const db = await database(file)
    await db.transaction(async (tx) => {
      await say(tx, 'mine')
      await Bun.sleep(5)
      await say(db, 'called')
      await db.transaction((inner) => say(inner, 'nested'))
      expect(await said(db)).toEqual(['mine', 'called', 'nested'])
    })
  })

  test('is its own by the site’s query builder too, with others waiting there', async () => {
    const db = await database(file)
    const line = (by: Db, says: string) => sql`INSERT INTO line VALUES (${says})`.execute(by.q)
    const transaction = db.transaction(async (tx) => {
      await line(tx, 'mine')
      await Bun.sleep(20)
      await line(db, 'called')
    })
    await Bun.sleep(5)
    const waits = Promise.all([line(db, 'other'), line(db, 'another')])
    await Promise.all([transaction, waits])
    expect(await said(db)).toEqual(['mine', 'called', 'other', 'another'])
  })

  test('is still its own inside a transaction on another database', async () => {
    const [db, other] = [await database(file), await database(file)]
    await db.transaction(async (tx) => {
      await say(tx, 'mine')
      await other.transaction(async (theirs) => {
        await say(theirs, 'theirs')
        await say(db, 'called')
        await db.transaction((inner) => say(inner, 'nested'))
      })
    })
    expect(await said(db)).toEqual(['mine', 'called', 'nested'])
  })

  test('is waited for by what an ended transaction left running', async () => {
    const db = await database(file)
    let left: Promise<void> | undefined
    await db.transaction(async () => {
      left = Bun.sleep(20).then(() => say(db, 'left'))
    })
    const next = db
      .transaction(async (tx) => {
        await say(tx, 'mine')
        await Bun.sleep(60)
        throw new Error('It fails')
      })
      .catch(() => {})
    await Promise.all([left, next])
    expect(await said(db)).toEqual(['left'])
  })

  test('is not turned from its foreign keys in somebody’s transaction', async () => {
    const db = await database(file)
    const open = db.transaction(() => Bun.sleep(30))
    await Bun.sleep(5)
    const during = await db.withoutForeignKeys?.(() => db.query('PRAGMA foreign_keys'))
    await open
    expect(during).toEqual([{ foreign_keys: 0 }])
    expect(await db.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }])
  })

  test.each([
    ['a statement', (db: Db) => say(db, 'other')],
    ['a transaction', (db: Db) => db.transaction((tx) => say(tx, 'other'))],
  ])('refuses %s its transaction waits for, as busy, and goes on', async (_, ask) => {
    const db = await database(file, 200)
    const asked = elsewhere(() => ask(db))
    const waited = db.transaction(async (tx) => {
      await say(tx, 'mine')
      await asked()
    })
    const error = await waited.then(
      () => undefined,
      (thrown: unknown) => thrown,
    )
    expect(error).toBeInstanceOf(ContentBusyError)
    expect(String((error as Error).cause)).toContain('Waited for a transaction that ran nothing')
    expect(stalledWaits()).toEqual([expect.stringContaining('The transaction began here')])
    await say(db, 'after')
    expect(await said(db)).toEqual(['after'])
  })

  test('is waited for as long as its transaction goes on working', async () => {
    const db = await database(file, 200)
    const working = db.transaction(async (tx) => {
      for (let at = 0; at < 12; at++) {
        await say(tx, 'mine')
        await Bun.sleep(50)
      }
    })
    await Bun.sleep(5)
    await say(db, 'other')
    await working
    expect((await said(db)).at(-1)).toBe('other')
  })

  test('is waited for while its transaction works in memory and runs nothing', async () => {
    const db = await database(file, 200)
    const working = db.transaction(async (tx) => {
      await say(tx, 'mine')
      const until = performance.now() + 800
      while (performance.now() < until) {
        for (let n = 0; n < 200_000; n++) Math.sqrt(n)
        await new Promise((resolve) => setImmediate(resolve))
      }
      await say(tx, 'mine')
    })
    await Bun.sleep(5)
    await say(db, 'other')
    await working
    expect(await said(db)).toEqual(['mine', 'mine', 'other'])
    expect(stalledWaits()).toEqual([])
  })

  test('is refused, where the two wait for each other, though the process never rests', async () => {
    const db = await database(file, 200)
    let over = false
    const busy = (async () => {
      while (!over) {
        for (let n = 0; n < 200_000; n++) Math.sqrt(n)
        await new Promise((resolve) => setImmediate(resolve))
      }
    })()
    const asked = elsewhere(() => say(db, 'other'))
    const from = performance.now()
    const refused = await db
      .transaction(async (tx) => {
        await say(tx, 'mine')
        await asked()
      })
      .then(
        () => undefined,
        (thrown: unknown) => thrown,
      )
    over = true
    await busy
    expect(refused).toBeInstanceOf(ContentBusyError)
    expect(performance.now() - from).toBeGreaterThan(400)
    expect(stalledWaits()).toHaveLength(1)
    expect(await said(db)).toEqual([])
  })

  test('is waited for though the thread was held longer than that', async () => {
    const db = await database(file, 200)
    const held = db.transaction(async (tx) => {
      await say(tx, 'mine')
      await Bun.sleep(20)
      Bun.sleepSync(600)
      await Bun.sleep(20)
      await say(tx, 'mine')
    })
    await Bun.sleep(5)
    await say(db, 'other')
    await held
    expect(await said(db)).toEqual(['mine', 'mine', 'other'])
    expect(stalledWaits()).toEqual([])
  })

  test.each([
    ['at rest all of it', 100, 3, 100, 100],
    ['at work half of it', 100, 50, 100, 12.5],
    ['at work on more than one core', 100, 240, 100, 12.5],
    ['held, by memory or a debugger', 40_000, 10, 100, 100],
    ['held, then at work', 40_000, 30_000, 100, 12.5],
  ])('a look: %s', (_, took, worked, step, counted) => {
    expect(countedIn(took, worked, step)).toBe(counted)
  })
})
