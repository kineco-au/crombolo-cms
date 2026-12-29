/**
 * Story 1073: a table dropped and made again beside a running server, as `pg_restore` does, or
 * changed by an upgrade. Postgres refuses each statement prepared before (“cached plan must not
 * change result type”): a read is asked again, and no write is made twice.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { type Db, Locks } from '@crombolo/data'
import { dialectUnderTest, freshDb } from './support/db.ts'

const postgres = dialectUnderTest === 'postgres'

describe(`a table made again under what reads it (${dialectUnderTest}, story 1073)`, () => {
  let db: Db
  beforeEach(async () => {
    db = await freshDb()
    await makeTable('text')
    await Promise.all([1, 2, 3, 4, 5].map(() => ask()))
  })
  afterEach(() => db.close())

  const makeTable = async (kind: string) => {
    await db.exec(`CREATE TABLE told (id integer PRIMARY KEY, word ${kind})`)
    await db.exec("INSERT INTO told (id, word) VALUES (1, 'one')")
  }
  const again = async () => {
    await db.exec('DROP TABLE told')
    await makeTable('varchar(20)')
  }
  /** Held a moment, so that several at once are on a connection each. */
  const ask = (on: Db = db) =>
    on.query<{ word: string }>(
      postgres
        ? 'SELECT told.*, pg_sleep(0.05) IS NULL AS slept FROM told WHERE id = ?'
        : 'SELECT * FROM told WHERE id = ?',
      [1],
    )
  const told = (on: Db = db) => on.query<{ word: string }>('SELECT * FROM told WHERE id = ?', [1])
  const count = async () =>
    Number((await db.query<{ n: number }>('SELECT count(*) AS n FROM told'))[0]?.n)

  test('a read answers on every connection, each time it is made again', async () => {
    for (let n = 0; n < 3; n++) {
      await again()
      const answers = await Promise.all(Array.from({ length: 10 }, () => ask()))
      expect(answers.map(([row]) => row?.word)).toEqual(Array(10).fill('one'))
    }
  })

  test('a word asked for by itself is found, though its type was made again too', async () => {
    if (postgres) {
      await db.exec('DROP TABLE told')
      await makeTable('citext')
    }
    const find = () => db.query<{ word: string }>('SELECT * FROM told WHERE word = ?', ['one'])
    const finds = () => Promise.all(Array.from({ length: 10 }, find))
    await finds()
    await db.exec('DROP TABLE told')
    if (postgres) {
      await db.exec('DROP EXTENSION citext CASCADE')
      await db.exec('CREATE EXTENSION citext SCHEMA public')
    }
    await makeTable(postgres ? 'citext' : 'text')
    for (let n = 0; n < 3; n++)
      expect((await finds()).map(([row]) => row?.word)).toEqual(Array(10).fill('one'))
    const within = () =>
      db.transaction(async (tx) => tx.query('SELECT * FROM told WHERE word = ?', ['one']))
    expect(await within()).toHaveLength(1)
  })

  test('a column added by an upgrade is read', async () => {
    await db.exec('ALTER TABLE told ADD COLUMN more text')
    const answers = await Promise.all(Array.from({ length: 10 }, () => ask()))
    expect(answers.map(([row]) => row)).toEqual(
      Array(10).fill(expect.objectContaining({ word: 'one', more: null })),
    )
  })

  test('a write that answers with its row is made once', async () => {
    const write = (id: number) =>
      db.query('INSERT INTO told (id, word) VALUES (?, ?) RETURNING *', [id, 'more'])
    await Promise.all([2, 3, 4, 5, 6].map(write))
    await again()
    expect(await write(2)).toHaveLength(1)
    expect(await count()).toBe(2)
  })

  test('a transaction that only read is run again whole', async () => {
    let begun = 0
    const both = () =>
      db.transaction(async (tx) => {
        begun += 1
        return [await ask(tx), await told(tx)].map(([row]) => row?.word)
      })
    await Promise.all([1, 2, 3, 4, 5].map(both))
    await again()
    begun = 0
    expect(await both()).toEqual(['one', 'one'])
    expect(begun).toBe(postgres ? 2 : 1)
    await again()
    expect(await db.readSnapshot(async (reader) => (await ask(reader))[0]?.word)).toBe('one')
  })

  test('one that wrote is taken back and not run again, and the next goes through', async () => {
    const add = (id: number) =>
      db.transaction(async (tx) => {
        await tx.exec('INSERT INTO told (id, word) VALUES (?, ?)', [id, 'more'])
        return (await ask(tx))[0]?.word
      })
    await Promise.all([2, 3, 4, 5, 6].map(add))
    await again()
    const first = await add(2).catch((error: Error) => error.message)
    expect(first).toBe(postgres ? 'cached plan must not change result type' : 'one')
    expect(await count()).toBe(postgres ? 1 : 2)
    expect(await add(3)).toBe('one')
    expect(await count()).toBe(postgres ? 2 : 3)
  })

  test('nor is what committed before it, under the same lock or beside it', async () => {
    let runs = 0
    const twoSteps = (id: number) =>
      db.locks.withLock(Locks.ContentTree, async () => {
        runs += 1
        await db.transaction((tx) =>
          tx.exec('INSERT INTO told (id, word) VALUES (?, ?)', [id, 'more']),
        )
        return db.transaction(async (tx) => (await ask(tx))[0]?.word)
      })
    await twoSteps(2)
    await again()
    runs = 0
    // What it read by itself is asked again; what was written before stays written, once.
    expect(await twoSteps(2)).toBe('one')
    expect([runs, await count()]).toEqual([1, 2])
  })
})
