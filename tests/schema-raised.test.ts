/** Story 1066: how far a server follows the versions others raised, and which it leaves. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { appendSchemaState, type Db, followRaised, type NodeSchemaState } from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'

describe(`versions raised by a running server (${dialectUnderTest}, story 1066)`, () => {
  let db: Db
  beforeEach(async () => {
    db = await migratedDb()
  })
  afterEach(() => db.close())

  const state = (version: string, raisedIn?: string, status: 'current' | 'prepared' = 'current') =>
    appendSchemaState(db, { version, revision: '0', status, raisedIn })
  const followed = async (version: string, release = '1.2.0'): Promise<string> => {
    const node: NodeSchemaState = { version, revision: '0' }
    const moved = await followRaised(db, node, release)
    expect(moved).toBe(node.version !== version)
    return node.version
  }

  test('it goes on over each a server raised, as far as the first a deployment brought', async () => {
    await state('1.0.0')
    expect(await followed('1.0.0')).toBe('1.0.0')
    await state('1.0.1', '1.2.0')
    await state('3.0.0', undefined, 'prepared')
    await state('1.0.2', '1.1.0')
    expect(await followed('1.0.0')).toBe('1.0.2')
    await state('2.0.0')
    await state('2.0.1', '1.2.0')
    expect(await followed('1.0.0')).toBe('1.0.2')
    expect(await followed('2.0.0')).toBe('2.0.1')
    expect(await followed('2.5.0')).toBe('2.5.0')
  })

  test('one raised by a later release is left, as it may hold what this one can’t read', async () => {
    await state('1.0.0')
    await state('1.0.1', '1.3.0')
    expect(await followed('1.0.0')).toBe('1.0.0')
    expect(await followed('1.0.0', '1.3.0')).toBe('1.0.1')
  })

  test('after a replace lowered the version, it is what came since that counts', async () => {
    await state('5.0.0')
    await state('1.0.0', '1.2.0')
    await state('1.0.1', '1.2.0')
    expect(await followed('1.0.0')).toBe('1.0.1')
  })
})
