/** Story 1314: the check, after every test, that no file store is asked inside a transaction. */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Locks } from '@crombolo/data'
import { fileSystemMediaStore } from '@crombolo/server'
import { dialectUnderTest, freshDb } from './support/db.ts'
import { isKnown, KNOWN, storesAsked } from './support/store-in-transaction.ts'

const dir = mkdtempSync(join(process.cwd(), 'output', 'store-asked-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe(`a file store asked inside a transaction (${dialectUnderTest}, story 1314)`, () => {
  const store = fileSystemMediaStore(dir)
  const CALLS: Array<[string, () => Promise<unknown>]> = [
    ['for a.txt', () => store.get('a.txt')],
    ['to keep b.txt', () => store.put('b.txt', new Uint8Array([1]))],
    ['to delete a.txt', () => store.delete('a.txt')],
    ['what is under x', () => store.list('x')],
  ]
  test.each(CALLS)(
    'is said, with the call and who began the transaction: %s',
    async (call, ask) => {
      const db = await freshDb()
      async function opensIt() {
        await db.transaction(async () => void (await ask()))
      }
      await opensIt()
      const [said, ...more] = storesAsked()
      expect(more).toEqual([])
      expect(said).toContain(`The store was asked ${call}`)
      expect(said).toContain('The transaction began here')
      expect(said).toContain('opensIt')
    },
  )

  test('the bytes of a file found before it count too', async () => {
    const db = await freshDb()
    await store.put('c.txt', new Uint8Array([1]))
    const file = await store.get('c.txt')
    await db.transaction(async () => void (await file?.bytes()))
    expect(storesAsked()).toEqual([expect.stringContaining('for the bytes of c.txt')])
  })

  test('nothing is said of one asked before, after or under a lock alone', async () => {
    const db = await freshDb()
    await store.get('a.txt')
    await db.transaction(async () => {})
    await db.locks.withLock(Locks.ContentTree, () => store.get('a.txt'))
    expect(storesAsked()).toEqual([])
  })

  test('those that wait for a story are known by the function that asks', () => {
    const at = (who: string, file: string) =>
      isKnown(`Error\n    at delete (/app/media-store.ts:1:1)\n    at ${who} (/app/${file}:1:1)`)
    expect(Object.keys(KNOWN)).toEqual(['removeUnsavedMedia', 'sweepStaged'])
    expect(at('<anonymous>', 'placed-media.ts')).toBe(true)
    expect(at('<anonymous>', 'staged-media.ts')).toBe(true)
    expect(at('undo', 'staged-media.ts')).toBe(false)
    expect(at('<anonymous>', 'staging-again.ts')).toBe(false)
  })
})
