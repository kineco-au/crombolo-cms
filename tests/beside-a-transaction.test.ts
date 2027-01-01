/**
 * What another request sends while a transaction waits on something that isn't the database
 * (story 1263): it reads nothing uncommitted, and what it writes isn't undone with the transaction.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, type Db, sql } from '@crombolo/data'

const ends: Array<() => unknown> = []
afterEach(async () => {
  while (ends.length > 0) await ends.pop()?.()
})

async function database(): Promise<Db> {
  const folder = mkdtempSync(join(tmpdir(), 'beside-'))
  const db = await connect({ dialect: 'sqlite', file: join(folder, 'site.sqlite') })
  ends.push(
    () => rmSync(folder, { recursive: true }),
    () => db.close(),
  )
  await db.exec('CREATE TABLE line (says TEXT)')
  return db
}

const WAYS = {
  'the connection': {
    read: (db: Db) => db.query<{ says: string }>('SELECT says FROM line ORDER BY rowid'),
    write: (db: Db) => db.exec("INSERT INTO line VALUES ('other')"),
  },
  'the query builder': {
    read: async (db: Db) =>
      (await sql<{ says: string }>`SELECT says FROM line ORDER BY rowid`.execute(db.q)).rows,
    write: (db: Db) => sql`INSERT INTO line VALUES ('other')`.execute(db.q),
  },
}

describe('a request beside a transaction that waits on a timer (sqlite, story 1263)', () => {
  for (const [by, { read, write }] of Object.entries(WAYS))
    for (const fails of [false, true])
      test(`${fails ? 'undone' : 'committed'}, by ${by}`, async () => {
        const db = await database()
        let open = true
        const transaction = db
          .transaction(async (tx) => {
            await tx.exec("INSERT INTO line VALUES ('mine')")
            await Bun.sleep(200)
            open = false
            if (fails) throw new Error('It fails')
          })
          .catch(() => {})
        await Bun.sleep(50)
        const seen = read(db).then((lines) => ({ open, lines: lines.map((line) => line.says) }))
        const written = write(db)
        await Promise.all([transaction, seen, written])
        const { open: during, lines } = await seen
        if (during || fails) expect(lines).not.toContain('mine')
        const left = (await WAYS['the connection'].read(db)).map((line) => line.says)
        expect(left).toEqual(fails ? ['other'] : ['mine', 'other'])
      })
})
