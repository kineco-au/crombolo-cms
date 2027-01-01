/**
 * Story 869: everyone who signs in has a handle of letters, made from their name and unique on
 * the site: as the site is upgraded, as they are made, and where an older server made them.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  type Db,
  giveHandles,
  handlesIn,
  isHandle,
  keptPlacesMigration,
  migrate,
  readState,
  UserRepository,
  userHandlesMigration,
} from '@crombolo/data'
import { handleGiver } from '../packages/data/src/handles.ts'
import { dialectUnderTest, freshDb, USER_HANDLES_REWIND } from './support/db.ts'

let open: Db | undefined
afterEach(async () => {
  await open?.close()
  open = undefined
})

const migrated = async () => {
  open = await freshDb()
  await migrate(open, cromboloPlan)
  return open
}

const person = (name: string, login: string, more = {}) => ({
  key: crypto.randomUUID(),
  name,
  userName: login,
  email: login,
  kind: 'Default' as const,
  groupKeys: [],
  languageIsoCode: null,
  ...more,
})

/** Everyone's handle by sign-in name, a service account's null. */
const handles = async (db: Db) =>
  Object.fromEntries((await new UserRepository(db).all()).map((u) => [u.userName, u.handle]))

/** Accounts as a server of the release before writes them, which knows of no handles. */
async function before(db: Db, people: Array<[name: string, login: string, kind?: number]>) {
  const users = new UserRepository(db)
  for (const [name, login, kind] of people)
    await users.create(person(name, login, kind === 1 ? { kind: 'Api' } : {}))
  await db.exec('UPDATE user_account SET handle = NULL')
}

describe('a handle made from a name', () => {
  const give = (...people: Array<[string, string]>) => {
    const next = handleGiver(new Set())
    return people.map(([name, login]) => next(name, login))
  }

  test('is its letters, without accents, in small letters', () => {
    expect(
      give(['Ada Lovelace', 'a'], ['José Núñez', 'b'], ['Søren Łuk-Æble', 'c'], ['Ṽ Straße', 'd']),
    ).toEqual(['adalovelace', 'josenunez', 'sorenlukaeble', 'vstrasse'])
  })

  test('is made from the sign-in name where the name has too few', () => {
    expect(
      give(
        ['Дмитрий', 'dmitri.k@example.com'],
        ['X', 'xena'],
        ['kit@example.com', 'kit@example.com'],
        ['李', '42'],
      ),
    ).toEqual(['dmitrik', 'xena', 'kit', 'someone'])
  })

  test('has a letter after it for the second of the name, and two when they run out', () => {
    const made = give(
      ...Array.from({ length: 30 }, () => ['Ada Lovelace', 'x'] as [string, string]),
    )
    expect(made.slice(0, 3)).toEqual(['adalovelace', 'adalovelaceb', 'adalovelacec'])
    expect(made.slice(25, 28)).toEqual(['adalovelacez', 'adalovelaceaa', 'adalovelaceab'])
    expect(new Set(made).size).toBe(30)
  })

  test('is never longer than 30 letters', () => {
    const [first, second] = give(['a'.repeat(50), 'x'], ['a'.repeat(50), 'x'])
    expect(first).toBe('a'.repeat(30))
    expect(second).toBe(`${'a'.repeat(29)}b`)
    expect([first, second].every((h) => isHandle(h as string))).toBe(true)
  })
})

describe('handles written in a text', () => {
  test.each([
    ['@ada look', ['ada']],
    ['Thanks @Ada, and (@tom).', ['ada', 'tom']],
    ['@ada/@tom', ['ada']],
    ["@ada's idea, @tom!", ['ada', 'tom']],
    ['mail ada@example.com or first.last@tom.example', []],
    ['https://social.example/@ada and http://ada@example.com', []],
    ['social.example/@ada, @scope/package, @ada.example', []],
    ['@ada2 @josé @a @@ada @', []],
    ['@ada @ADA', ['ada']],
  ])('%s', (text, found) => {
    expect(handlesIn(text)).toEqual(found)
  })
})

describe(`everyone's handle (${dialectUnderTest})`, () => {
  test('is given in the upgrade to everyone who signs in, and to nobody twice', async () => {
    const db = await migrated()
    await before(db, [
      ['Ada Lovelace', 'ada@example.com'],
      ['Ada Lovelace', 'ada.two@example.com'],
      ['José Núñez', 'jose'],
      ['Deploys', 'ci', 1],
    ])
    for (const statement of USER_HANDLES_REWIND) await db.exec(statement)
    await db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      userHandlesMigration.from,
      keptPlacesMigration.to,
    ])
    expect((await migrate(db, cromboloPlan, { by: 'test' })).applied).toEqual([
      'AddUserHandles',
      'AddKeptBases',
      'RestoredAsDrafts',
      'AddFoldersInBin',
      'AddCompositionOrder',
      'KeepValuesAsTheyAre',
      'AddChangesOnly',
      'AddWorkspaceUntil',
      'AddMovedFromMain',
      'AddPublishRequests',
      'AddUnfinishedWork',
      'AddServerPlace',
      'AddPublicBlobs',
      'AddChangeJobs',
      'AddKeptPlaces',
    ])
    expect(await readState(db)).toBe(keptPlacesMigration.to)
    const given = {
      'ada@example.com': 'adalovelace',
      'ada.two@example.com': 'adalovelaceb',
      jose: 'josenunez',
      ci: null,
    }
    expect(await handles(db)).toEqual(given)
    expect(await giveHandles(db)).toBe(0)
    expect(await handles(db)).toEqual(given)
  })

  test('is given to many at once, each their own', async () => {
    const db = await migrated()
    const now = new Date().toISOString()
    await db.q
      .insertInto('user_account')
      .values(
        Array.from({ length: 1500 }, (_, i) => ({
          key: crypto.randomUUID(),
          user_name: i % 3 === 0 ? 'Sam Lee' : `Person ${i}`,
          login: `p${i}`,
          email: `p${i}@example.com`,
          kind: 0,
          is_locked_out: db.dialect.boolValue(false) as boolean,
          is_approved: db.dialect.boolValue(true) as boolean,
          failed_login_attempts: 0,
          create_date: now,
          update_date: now,
        })),
      )
      .execute()
    expect(await giveHandles(db)).toBe(1500)
    const all = Object.values(await handles(db))
    expect(new Set(all).size).toBe(1500)
    expect(all.every((h) => h !== null && isHandle(h))).toBe(true)
  }, 60_000)

  test('is taken by one of two people made at once, and the other has the next', async () => {
    const db = await migrated()
    const users = new UserRepository(db)
    const made = await Promise.all(
      Array.from({ length: 5 }, (_, i) => users.create(person('Ada Lovelace', `ada${i}`))),
    )
    expect(made.map((u) => u?.handle).sort()).toEqual([
      'adalovelace',
      'adalovelaceb',
      'adalovelacec',
      'adalovelaced',
      'adalovelacee',
    ])
  })

  test('an account an older server makes gets one, beside those there', async () => {
    const db = await migrated()
    const users = new UserRepository(db)
    await users.create(person('Ada Lovelace', 'ada'))
    const old = await users.create(person('Ada Lovelace', 'later'))
    await db.exec('UPDATE user_account SET handle = NULL WHERE login = ?', ['later'])
    expect((await users.byKey(old?.key as string))?.handle).toBeNull()
    expect(await giveHandles(db)).toBe(1)
    expect(await handles(db)).toEqual({ ada: 'adalovelace', later: 'adalovelaceb' })
  })

  test('is changed, unless somebody has it, however close together', async () => {
    const db = await migrated()
    const users = new UserRepository(db)
    const [ada, tom, ci] = [
      await users.create(person('Ada', 'ada')),
      await users.create(person('Tom', 'tom')),
      await users.create(person('Deploys', 'ci', { kind: 'Api' })),
    ].map((u) => u?.key as string) as [string, string, string]
    expect(await users.setHandle(ada, 'tom')).toBe('taken')
    expect(await users.setHandle(ada, 'ada')).toBe('changed')
    expect(await users.setHandle(ci, 'robot')).toBe('not-found')
    const both = await Promise.all([users.setHandle(ada, 'boss'), users.setHandle(tom, 'boss')])
    expect(both.sort()).toEqual(['changed', 'taken'])
    await expect(
      db.exec('UPDATE user_account SET handle = ? WHERE login <> ?', ['same', 'ci']),
    ).rejects.toThrow()
  })
})
