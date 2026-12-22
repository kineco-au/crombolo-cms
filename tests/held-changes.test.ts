/**
 * Story 731: every change a site holds, listed for its export, and held by a copy's import.
 * One the copy holds already is left on the run that holds it, so undoing the copy takes away
 * only what it brought.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { ChangeRepository, type Db } from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'

let db: Db | undefined
afterEach(async () => {
  await db?.close()
  db = undefined
})

const appliedRun = async (db: Db, key: string) =>
  (
    await db.q
      .selectFrom('applied_change')
      .select('run_id')
      .where('change_key', '=', key)
      .executeTakeFirst()
  )?.run_id

describe(`the changes a site holds (${dialectUnderTest})`, () => {
  test('are listed, sorted: made here and applied here, not an import still expected', async () => {
    db = await migratedDb()
    const changes = new ChangeRepository(db)
    const made = await changes.begin({ kind: 'merge', name: 'One', madeBy: 'a' })
    const from = crypto.randomUUID()
    await changes.applied({ key: from, name: 'Elsewhere' }, made)
    await changes.expect('a-bundle-to-come', null)
    const held = await changes.heldKeys()
    expect(held).toEqual([made, from].sort())
    expect(await changes.held(held)).toEqual(new Set(held))
  })

  test("a copy's run holds those it lacked, and undone holds them no longer", async () => {
    db = await migratedDb()
    const changes = new ChangeRepository(db)
    const mine = await changes.begin({ kind: 'merge', name: 'Mine', madeBy: 'a' })
    const earlier = await changes.begin({ kind: 'merge', name: 'Earlier', madeBy: 'a' })
    const theirs = crypto.randomUUID()
    await changes.applied({ key: theirs, name: 'Theirs' }, earlier)
    const fresh = crypto.randomUUID()
    const copy = await changes.begin({ kind: 'merge', name: 'The copy', madeBy: 'a' })

    await changes.heldWith([fresh, theirs, mine, 'an-import-known-by-its-long-bundle-id'], copy)
    expect(await appliedRun(db, fresh)).toBe(copy)
    expect(await appliedRun(db, theirs)).toBe(earlier)
    expect(await appliedRun(db, mine)).toBeUndefined()
    expect(await changes.held([fresh, theirs, mine])).toEqual(new Set([fresh, theirs, mine]))

    await db.q
      .updateTable('content_transfer_run')
      .set({ status: 'reverted' })
      .where('id', '=', copy)
      .execute()
    expect(await changes.held([fresh, theirs, mine])).toEqual(new Set([theirs, mine]))
    expect(await changes.heldKeys()).not.toContain(fresh)
  })
})
