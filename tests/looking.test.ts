/**
 * What only looks reads on a connection of its own on SQLite (story 1257): what is committed, and
 * nothing it could write. SQLite whichever database is under test.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { asChangeWork, besideLook, connect, type Db, onlyLooking, sql } from '@crombolo/data'

const ends: Array<() => unknown> = []
afterEach(async () => {
  while (ends.length > 0) await ends.pop()?.()
})

async function database(memory = false): Promise<Db> {
  const folder = mkdtempSync(join(tmpdir(), 'looking-'))
  const file = memory ? ':memory:' : join(folder, 'site.sqlite')
  const db = await connect({ dialect: 'sqlite', file })
  ends.push(
    () => rmSync(folder, { recursive: true }),
    () => db.close(),
  )
  await db.exec('CREATE TABLE line (says TEXT)')
  await db.exec("INSERT INTO line VALUES ('before')")
  return db
}

const failed = (error: unknown) => {
  throw error
}
const lines = async (db: Db) =>
  (await db.query<{ says: string }>('SELECT says FROM line ORDER BY rowid')).map((l) => l.says)
const built = async (db: Db) =>
  (await sql<{ says: string }>`SELECT says FROM line ORDER BY rowid`.execute(db.q)).rows.map(
    (l) => l.says,
  )
const look = (db: Db) =>
  onlyLooking(db, async () => [...(await lines(db)), ...(await built(db))], failed)
/** Each other way a look's statement may go; none asks for the site's own connection first. */
const otherWays = (db: Db) =>
  onlyLooking(
    db,
    async () => {
      await db.exec('SELECT 1')
      await db.run('SELECT 1')
      return [...(await db.transaction(lines)), ...(await db.readSnapshot(lines))]
    },
    failed,
  )

const hold = () => {
  const until = performance.now() + 220
  while (performance.now() < until);
}
/** A long write, letting the event loop turn as a job's work does, or waiting on a timer. */
const long = (db: Db, how: 'gives way' | 'waits on a timer', fails = false) => {
  const state = { open: false, over: false }
  const write = () =>
    db.transaction(async (tx) => {
      for (const says of ['one', 'two', 'three', 'four']) {
        await tx.exec('INSERT INTO line VALUES (?)', [says])
        state.open = true
        if (how === 'gives way') hold()
        else await Bun.sleep(80)
      }
      await tx.query('SELECT 1')
      state.over = true
      if (fails) throw new Error('It fails')
    })
  const nothing = { begins: async () => {}, happened: async () => {} }
  const done = (how === 'gives way' ? asChangeWork(nothing, write) : write()).catch(() => {})
  const begun = async () => {
    while (!state.open) await Bun.sleep(1)
  }
  return { state, done, begun }
}

describe('a look (sqlite, story 1257)', () => {
  for (const how of ['gives way', 'waits on a timer'] as const) {
    test(`sees only what is committed, beside a write that ${how}`, async () => {
      const db = await database()
      const write = long(db, how)
      await write.begun()
      // Another's statement that is held holds up no look.
      const other = lines(db)
      expect(await look(db)).toEqual(['before', 'before'])
      expect(await otherWays(db)).toEqual(['before', 'before'])
      expect(write.state.over).toBe(false)
      await Promise.all([write.done, other])
      expect(await look(db)).toHaveLength(10)
    })

    for (const fails of [false, true])
      test(`leaves what it writes for later, once, beside a write that ${how} and ${fails ? 'fails' : 'commits'}`, async () => {
        const db = await database()
        const write = long(db, how, fails)
        await write.begun()
        const note = () =>
          db.transaction(async () => {
            await db.exec("INSERT INTO line VALUES ('noted')")
          })
        for (let times = 0; times < 3; times++)
          await onlyLooking(
            db,
            async () => {
              void besideLook('note', note)
              return lines(db)
            },
            failed,
          )
        expect(write.state.over).toBe(false)
        await write.done
        await Bun.sleep(50)
        const written = fails ? [] : ['one', 'two', 'three', 'four']
        expect(await lines(db)).toEqual(['before', ...written, 'noted'])
      })
  }

  test('can write nothing', async () => {
    const db = await database()
    const says = "INSERT INTO line VALUES ('mine')"
    const ways: Array<() => Promise<unknown>> = [
      () => db.exec(says),
      () => db.run(says),
      () => db.query(`${says} RETURNING says`),
      () => sql.raw(says).execute(db.q),
      () => db.transaction((tx) => tx.exec(says)),
    ]
    for (const way of ways)
      await expect(onlyLooking(db, way, failed)).rejects.toThrow(
        'attempt to write a readonly database',
      )
    await Bun.sleep(20)
    expect(await lines(db)).toEqual(['before'])
  })

  test('holds up no commit and no checkpoint, and leaves no connection', async () => {
    const db = await database()
    expect(await db.query('PRAGMA journal_mode')).toEqual([{ journal_mode: 'wal' }])
    const seen: string[][] = []
    await onlyLooking(
      db,
      async () => {
        seen.push(await lines(db))
        await besideLook(
          'note',
          () => db.transaction((tx) => tx.exec("INSERT INTO line VALUES ('noted')")),
          { now: true },
        )
        // Each of its reads ends by itself, so the next sees what was committed since.
        seen.push(await lines(db))
      },
      failed,
    )
    expect(seen).toEqual([['before'], ['before', 'noted']])
    expect(await db.query('PRAGMA wal_checkpoint(TRUNCATE)')).toEqual([
      { busy: 0, log: 0, checkpointed: 0 },
    ])
  })

  test('begun by one, what goes on after it reads on the site’s own connection', async () => {
    const db = await database()
    let later: Promise<string[]> | undefined
    await onlyLooking(
      db,
      async () => {
        later = Bun.sleep(30).then(async () => {
          await db.exec("INSERT INTO line VALUES ('after')")
          return lines(db)
        })
      },
      failed,
    )
    expect(await later).toEqual(['before', 'after'])
  })

  test('what it leaves is written before the database closes', async () => {
    const db = await database()
    let written = false
    await onlyLooking(
      db,
      async () => {
        void besideLook('note', async () => {
          await db.transaction((tx) => tx.exec("INSERT INTO line VALUES ('noted')"))
          written = true
        })
      },
      failed,
    )
    await db.close()
    expect(written).toBe(true)
  })

  test('in memory waits, as there is no second connection', async () => {
    const db = await database(true)
    const write = long(db, 'gives way')
    await write.begun()
    expect(await look(db)).toHaveLength(10)
    expect(write.state.over).toBe(true)
  })
})
