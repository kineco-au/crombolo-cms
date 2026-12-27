/**
 * The jobs a site's host carries out, as the database keeps them (story 824, migration 171):
 * one under way for each extension, held by one server at a time, and none changed once ended.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  cromboloPlan,
  type Db,
  EXTENSION_JOB_KEPT_MS,
  ExtensionJobRepository,
  type ExtensionJobStart,
  extensionJobsMigration,
  keptBasesMigration,
  migrate,
  sessionSignedInWithMigration,
  userHandlesMigration,
} from '@crombolo/data'
import { hostOf, hostProblem } from '@crombolo/server'
import {
  dialectUnderTest,
  EXTENSION_JOBS_REWIND,
  MEDIA_LANGUAGES_REWIND,
  migratedDb,
} from './support/db.ts'

const open: Db[] = []
const fresh = async () => {
  const db = await migratedDb()
  open.push(db)
  return db
}
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

const AT = new Date('2026-12-25T10:00:00.000Z')
const later = (ms: number) => new Date(AT.getTime() + ms)

const job = (change: Partial<ExtensionJobStart> = {}): ExtensionJobStart => ({
  key: crypto.randomUUID(),
  kind: 'install',
  extensionId: 'shop',
  packageName: '@acme/shop',
  title: 'Shop',
  version: '2.0.0',
  fromVersion: null,
  agreed: { permissions: ['data.tables'] },
  askedByKey: null,
  askedByName: 'Maya Lind',
  askedByEmail: null,
  askedAt: AT,
  ...change,
})

describe(`migration 171 (${dialectUnderTest})`, () => {
  test('only adds a table, after 170', async () => {
    expect(extensionJobsMigration).toMatchObject({
      name: 'AddExtensionJobs',
      kind: 'expand',
      release: '0.112.0',
      from: sessionSignedInWithMigration.to,
    })
    const db = await fresh()
    for (const statement of [...MEDIA_LANGUAGES_REWIND, ...EXTENSION_JOBS_REWIND])
      await db.exec(statement)
    await db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      sessionSignedInWithMigration.to,
      userHandlesMigration.to,
      keptBasesMigration.to,
    ])
    await migrate(db, cromboloPlan, { by: 'test' })
    expect(await new ExtensionJobRepository(db).all()).toEqual([])
  })
})

describe(`an extension's jobs (${dialectUnderTest})`, () => {
  test('one at a time for each extension, by its id and by its package', async () => {
    const jobs = new ExtensionJobRepository(await fresh())
    const first = job()
    expect(await jobs.start(first)).toBe(true)
    expect(await jobs.start(job())).toBe(false)
    expect(await jobs.start(job({ extensionId: 'other' }))).toBe(false)
    expect(await jobs.start(job({ extensionId: 'events', packageName: '@acme/events' }))).toBe(true)
    expect(await jobs.byKey(first.key)).toMatchObject({
      ...first,
      state: 'asking',
      carried: {},
      reasons: [],
      message: null,
      answeredAt: AT,
      endedAt: null,
    })
    expect((await jobs.underWay('shop'))?.key).toBe(first.key)
    expect((await jobs.underWay('@acme/shop'))?.key).toBe(first.key)
  })

  test('is held by one server at a time, until its hold runs out', async () => {
    const jobs = new ExtensionJobRepository(await fresh())
    const { key } = job()
    await jobs.start(job({ key }))
    const taken = await Promise.all(
      ['a', 'b', 'c'].map((claim) => jobs.claim(key, claim, AT, later(1000))),
    )
    expect(taken.filter(Boolean)).toHaveLength(1)
    const holder = ['a', 'b', 'c'][taken.indexOf(true)] as string
    expect(await jobs.change(key, 'z', { state: 'working' })).toBe(false)
    expect(await jobs.change(key, holder, { state: 'working', message: 'Copying' })).toBe(true)
    expect(await jobs.claim(key, 'd', later(2000), later(3000))).toBe(true)
    expect(await jobs.renew(key, holder, later(9000))).toBe(false)
    expect(await jobs.change(key, holder, { state: 'ready' })).toBe(false)
    await jobs.change(key, 'd', { nextAt: later(60_000) })
    await jobs.release(key, 'd')
    expect(await jobs.claim(key, 'e', later(3000), later(4000))).toBe(false)
    expect(await jobs.claim(key, 'e', later(60_000), later(61_000))).toBe(true)
  })

  test('ended, it changes no more, and the next one takes its place', async () => {
    const jobs = new ExtensionJobRepository(await fresh())
    const { key } = job()
    await jobs.start(job({ key }))
    await jobs.claim(key, 'a', AT, later(1000))
    const givenUp = { state: 'given-up', at: AT, by: 'Maya Lind', agreed: {} } as const
    expect(await jobs.end(key, { from: ['working'] }, givenUp)).toBe(false)
    expect(await jobs.end(key, { from: ['asking', 'working'] }, givenUp)).toBe(true)
    expect(await jobs.end(key, { claim: 'a' }, { state: 'done', at: AT, agreed: {} })).toBe(false)
    expect(await jobs.change(key, 'a', { state: 'ready' })).toBe(false)
    expect(await jobs.byKey(key)).toMatchObject({ state: 'given-up', endedBy: 'Maya Lind' })

    const next = job({ version: '2.1.0' })
    expect(await jobs.start(next)).toBe(true)
    expect((await jobs.all()).map((row) => row.key)).toEqual([next.key])
  })

  test('ended 30 days ago, it goes when another starts', async () => {
    const jobs = new ExtensionJobRepository(await fresh())
    const old = job({ extensionId: 'events', packageName: '@acme/events' })
    await jobs.start(old)
    await jobs.end(old.key, { from: ['asking'] }, { state: 'refused', at: AT, agreed: {} })
    await jobs.start(job({ askedAt: later(EXTENSION_JOB_KEPT_MS - 1000) }))
    expect(await jobs.all()).toHaveLength(2)
    await jobs.start(
      job({
        extensionId: 'maps',
        packageName: '@acme/maps',
        askedAt: later(EXTENSION_JOB_KEPT_MS + 1000),
      }),
    )
    expect((await jobs.all()).map((row) => row.extensionId)).toEqual(['shop', 'maps'])
  })
})

describe('the handler a site gives', () => {
  const host = {
    install: () => ({ ok: true }) as const,
    upgrade: () => ({ ok: true }) as const,
    remove: () => ({ ok: true }) as const,
    status: () => ({ state: 'done' }) as const,
    restart: () => ({ ok: true }) as const,
  }

  test('is read only where the site does not install by itself', () => {
    expect(hostOf({ runtimeInstalls: false, installsThrough: host })).toBe(host)
    expect(hostOf({ runtimeInstalls: true, installsThrough: host })).toBeUndefined()
    expect(hostOf({ runtimeInstalls: false })).toBeUndefined()
  })

  test('says what it is missing', () => {
    expect(hostProblem(undefined)).toBeUndefined()
    expect(hostProblem(host)).toBeUndefined()
    expect(hostProblem({ ...host, restart: undefined } as never)).toBe(
      'installsThrough needs restart.',
    )
    expect(hostProblem({ ...host, noAnswerMinutes: 0 })).toContain('above 0')
  })
})
