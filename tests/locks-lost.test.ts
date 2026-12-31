/**
 * Story 1290: on Postgres a lock is held by a transaction of its own, which the database closes once
 * it says nothing for a minute, or with its connection. Work longer than that keeps its lock, and work
 * whose lock is lost all the same changes nothing.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  assertLocksStand,
  connect,
  createLockManager,
  type Db,
  type HeldLong,
  type HeldTooLong,
  inJob,
  Locks,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { closeLock } from './support/lost-lock.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0)
    await dbs
      .pop()
      ?.close()
      .catch(() => {})
})
const opened = async (options: Parameters<typeof connect>[0] = {}) => {
  const db = await connect(options)
  dbs.push(db)
  return db
}

const TOO_LONG = {
  contention: 'heldTooLong',
  message: 'This took too long, so nothing was changed. Try again in a moment.',
}

const onPostgres = test.skipIf(dialectUnderTest !== 'postgres')

describe(`a lock lost under its work (${dialectUnderTest})`, () => {
  const table = async (db: Db) => {
    await db.exec('DROP TABLE IF EXISTS lost_1290')
    await db.exec('CREATE TABLE lost_1290 (v INTEGER)')
  }
  const written = async (db: Db) =>
    (await db.query<{ v: number }>('SELECT v FROM lost_1290 ORDER BY v')).map(({ v }) => Number(v))

  onPostgres('work longer than the database waits for a silent one keeps its lock', async () => {
    const db = await opened()
    const other = await opened({ lockTimeoutMs: 500 })
    await table(db)
    const locks = createLockManager(db, { idleMs: 1000 })
    const work = locks.withLock(Locks.ContentTree, () =>
      db.transaction(async (tx) => {
        await tx.exec('INSERT INTO lost_1290 (v) VALUES (1)')
        for (let n = 0; n < 30; n++) {
          await Bun.sleep(100)
          await tx.query('SELECT 1')
        }
        return 'done'
      }),
    )
    await Bun.sleep(2000)
    await expect(
      other.locks.withLock(Locks.ContentTree, async () => 'another'),
    ).rejects.toMatchObject({ contention: 'lockTimeout' })
    expect(await work).toBe('done')
    expect(await other.locks.withLock(Locks.ContentTree, async () => 'another')).toBe('another')
    expect(await written(db)).toEqual([1])
  })

  onPostgres('lost before the commit, nothing is written, and it is said and logged', async () => {
    const db = await opened()
    const other = await opened()
    await table(db)
    const heard: HeldTooLong[] = []
    db.locks.onHeldTooLong((held) => heard.push(held))
    const work = db.locks.withLock(Locks.ContentTree, () =>
      db.transaction(async (tx) => {
        await tx.exec('INSERT INTO lost_1290 (v) VALUES (1)')
        expect(await closeLock(other, Locks.ContentTree)).toBe(1)
        // Another server has it, and writes, before this one is done.
        await other.locks.withLock(Locks.ContentTree, () =>
          other.exec('INSERT INTO lost_1290 (v) VALUES (2)'),
        )
        return 'done'
      }),
    )
    await expect(work).rejects.toMatchObject(TOO_LONG)
    expect(await written(db)).toEqual([2])
    expect(heard).toEqual([
      { route: expect.any(String), lock: 'ContentTree', heldMs: expect.any(Number), lost: true },
    ])
    expect(await db.locks.withLock(Locks.ContentTree, async () => 'next')).toBe('next')
  })

  onPostgres(
    'a server that stood still for longer than the database waits writes nothing',
    async () => {
      const db = await opened()
      const other = await opened()
      await table(db)
      const locks = createLockManager(db, { idleMs: 500 })
      await expect(
        locks.withLock(Locks.ContentTree, () =>
          db.transaction(async (tx) => {
            await tx.exec('INSERT INTO lost_1290 (v) VALUES (1)')
            Bun.sleepSync(2000)
          }),
        ),
      ).rejects.toMatchObject(TOO_LONG)
      expect(await written(other)).toEqual([])
    },
  )

  onPostgres('found lost while the work goes on, it begins nothing more', async () => {
    const db = await opened()
    const other = await opened()
    await table(db)
    const locks = createLockManager(db, { idleMs: 1000 })
    const late: unknown[] = []
    await locks
      .withLock(Locks.ContentTree, async () => {
        await db.transaction((tx) => tx.exec('INSERT INTO lost_1290 (v) VALUES (1)'))
        await closeLock(other, Locks.ContentTree)
        await Bun.sleep(1000)
        for (const more of [
          () => db.transaction((tx) => tx.exec('INSERT INTO lost_1290 (v) VALUES (2)')),
          () => locks.withLock(Locks.Domains, async () => {}),
          () => assertLocksStand(),
        ])
          await more().catch((error: unknown) => late.push(error))
      })
      .catch(() => {})
    expect(late).toHaveLength(3)
    for (const error of late) expect(error).toMatchObject(TOO_LONG)
    expect(await written(db)).toEqual([1])
  })

  onPostgres('lost after the commit, what was written stands and is answered as done', async () => {
    const db = await opened()
    const other = await opened()
    await table(db)
    const done = await db.locks.withLock(Locks.ContentTree, async () => {
      await db.transaction((tx) => tx.exec('INSERT INTO lost_1290 (v) VALUES (1)'))
      await closeLock(other, Locks.ContentTree)
      return 'done'
    })
    expect(done).toBe('done')
    expect(await written(db)).toEqual([1])
  })

  test('one that stands is said to, in a lock, in one within it and in none', async () => {
    const db = await opened()
    await assertLocksStand()
    await db.locks.withLock(Locks.Schema, async () => {
      await assertLocksStand()
      await db.locks.withLock(Locks.ContentTree, () => assertLocksStand())
      await db.transaction(() => assertLocksStand())
    })
    // Work a lock's holder left running has none to lose.
    let left: Promise<void> | undefined
    await db.locks.withLock(Locks.Schema, async () => {
      left = Bun.sleep(50).then(() => assertLocksStand())
    })
    await left
  })
})

describe(`a lock held for long (${dialectUnderTest})`, () => {
  test('is told of once, with what holds it, whatever it takes within', async () => {
    const db = await opened()
    const locks = createLockManager(db, { longMs: 50 })
    const heard: HeldLong[] = []
    const stop = locks.onHeldLong((held) => heard.push(held))
    await inJob('The job tidy', () =>
      locks.withLock(Locks.Schema, () => locks.withLock(Locks.ContentTree, () => Bun.sleep(200))),
    )
    await locks.withLock(Locks.Schema, async () => {})
    await Bun.sleep(100)
    stop()
    expect(heard).toEqual([{ by: 'The job tidy', lock: 'Schema', heldMs: expect.any(Number) }])
  })
})
