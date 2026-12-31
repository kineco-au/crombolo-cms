/**
 * Work waited for as a job lets go of SQLite's thread between two statements (story 1257), and
 * only a look at a job gets at the database meanwhile. SQLite whichever database is under test.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { asChangeWork, besideWork, connect, type Db, sql, tellingHeld } from '@crombolo/data'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
})

async function database() {
  const db = await connect({ dialect: 'sqlite', file: ':memory:' })
  dbs.push(db)
  await db.exec('CREATE TABLE line (says TEXT)')
  const lines = async (on = db) =>
    (await on.query<{ says: string }>('SELECT says FROM line ORDER BY rowid')).map((l) => l.says)
  return { db, lines }
}

const hold = (ms = 220) => {
  const until = performance.now() + ms
  while (performance.now() < until);
}
/** Writes these in one transaction, each a while after the one before. */
const writes = (db: Db, says: string[], order: string[]) =>
  db.transaction(async (tx) => {
    for (const one of says) {
      hold()
      await tx.exec('INSERT INTO line (says) VALUES (?)', [one])
      order.push(one)
    }
  })
/** Once the first line is written, in a turn that the work gives. */
const begun = async (order: string[]) => {
  while (order.length === 0) await new Promise((resolve) => setImmediate(resolve))
}
const job = <T>(run: () => Promise<T>) =>
  asChangeWork({ begins: async () => {}, happened: async () => {} }, run)

describe('a job’s work on SQLite (story 1257)', () => {
  test('what others read and write waits for the whole of it', async () => {
    const { db, lines } = await database()
    const order: string[] = []
    let held = 0
    const work = job(() => writes(db, ['one', 'two', 'three'], order))
    await begun(order)
    const others = tellingHeld(
      () => held++,
      () =>
        Promise.all([
          lines().then((seen) => order.push(`read ${seen.join()}`)),
          db.exec("INSERT INTO line (says) VALUES ('mine')").then(() => order.push('mine')),
        ]),
    )
    await Promise.all([work, others])
    expect(order.slice(0, 3)).toEqual(['one', 'two', 'three'])
    expect(order.slice(3).toSorted()).toEqual(
      [expect.stringMatching(/^read one,two,three/), 'mine'].toReversed(),
    )
    expect(await lines()).toEqual(['one', 'two', 'three', 'mine'])
    expect(held).toBe(2)
  })

  test('what is written meanwhile isn’t undone with it', async () => {
    const { db, lines } = await database()
    const order: string[] = []
    const work = job(() =>
      db.transaction(async (tx) => {
        for (const says of ['one', 'two', 'three']) {
          hold()
          await tx.exec('INSERT INTO line (says) VALUES (?)', [says])
          order.push(says)
        }
        throw new Error('It fails')
      }),
    )
    const failed = work.catch((error: Error) => error.message)
    await begun(order)
    const mine = db.exec("INSERT INTO line (says) VALUES ('mine')")
    expect(order).not.toContain('three')
    expect(await failed).toBe('It fails')
    await mine
    expect(await lines()).toEqual(['mine'])
  })

  test('a look at a job is answered between two statements', async () => {
    const { db, lines } = await database()
    const order: string[] = []
    const work = job(() => writes(db, ['one', 'two', 'three'], order))
    const looks = besideWork(() => lines().then(() => order.push('looked')))
    await Promise.all([work, looks])
    expect(order.indexOf('looked')).toBeLessThan(2)
  })

  test('a look built with the query builder doesn’t wait behind a statement that is held', async () => {
    const { db } = await database()
    const count = () =>
      sql<{ lines: number }>`SELECT count(*) AS lines FROM line`.execute(db.q).then((r) => r.rows)
    const order: string[] = []
    const work = job(() => writes(db, ['one', 'two', 'three'], order))
    await begun(order)
    const other = count().then(() => order.push('read'))
    const look = besideWork(() => count().then(() => order.push('looked')))
    await Promise.all([work, other, look])
    expect(order).toEqual(['one', 'looked', 'two', 'three', 'read'])
  })

  test('a second job’s work doesn’t begin inside the first', async () => {
    const { db } = await database()
    const order: string[] = []
    await Promise.all([
      job(() => writes(db, ['a1', 'a2', 'a3'], order)),
      job(() => writes(db, ['b1', 'b2', 'b3'], order)),
      job(async () => {
        await db.exec("INSERT INTO line (says) VALUES ('c')")
        order.push('c')
      }),
    ])
    expect(order.filter((one) => one !== 'c')).toEqual(['a1', 'a2', 'a3', 'b1', 'b2', 'b3'])
    // With no transaction of its own it is beside one, never within: before, between or after.
    expect([0, 3, 6]).toContain(order.indexOf('c'))
  })

  test('work nobody waits for as a job never lets go', async () => {
    const { db } = await database()
    let turned = false
    setImmediate(() => {
      turned = true
    })
    await writes(db, ['one', 'two'], [])
    expect(turned).toBe(false)
  })
})
