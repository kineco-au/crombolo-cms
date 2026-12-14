/**
 * `crombolo users runs|revert` and `crombolo members runs` in a site folder (stories 477,
 * 479): the people files imported here, listed newest first, and a users file's import undone.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { UserGroupRepository } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'

// Each test runs the CLI in a process of its own, which on a CI runner can take seconds.
setDefaultTimeout(60_000)

const PASSPHRASE = { CROMBOLO_BUNDLE_PASSPHRASE: 'a passphrase long enough to use' }

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface RunRow {
  id: string
  startedAt: string
  direction: string
  status: string
  people: number
  file: string | null
  appliedBy: string | null
}
interface Listed {
  items: RunRow[]
  total: number
  offset: number
  truncated: boolean
}

const sites: LocalSite[] = []
async function site(name: string): Promise<LocalSite> {
  const made = localSite(name)
  sites.push(made)
  await (await bootstrapDatabase(made.config)).db.close()
  return made
}
afterAll(() => {
  for (const made of sites) rmSync(made.dir, { recursive: true, force: true })
})

let here: LocalSite
let usersFile: string
let membersFile: string

beforeAll(async () => {
  const from = await site('people-runs-from')
  const ok = (...args: string[]) => {
    const done = cli(from, args, PASSPHRASE)
    expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
  }
  ok('users', 'groups', 'new', 'keepers', '--name', 'Keepers')
  ok('members', 'groups', 'new', 'Gold')
  usersFile = join(from.dir, 'users.tgz')
  membersFile = join(from.dir, 'members.tgz')
  ok('users', 'export', '--out', usersFile)
  ok('members', 'export', '--out', membersFile)
  here = await site('people-runs')
}, 120_000)

const keepers = () =>
  withSiteDb(here, async (db) => (await new UserGroupRepository(db).byAlias('keepers')) ?? null)

describe('users runs and revert', () => {
  test('before any import, runs says no users file has been imported', () => {
    const listed = json<Listed>(cli(here, ['users', 'runs', '-o', 'json']))
    expect(listed).toMatchObject({ items: [], total: 0 })
    expect(cli(here, ['users', 'runs']).out).toContain('No users file has been imported there.')
  })

  test('an import is listed as a run, and its revert removes what it created and is listed too', async () => {
    const imported = json<{ runId: string }>(
      cli(here, ['users', 'import', usersFile, '-o', 'json'], PASSPHRASE),
    )
    expect(await keepers()).not.toBeNull()

    const listed = json<Listed>(cli(here, ['users', 'runs', '-o', 'json']))
    expect(listed.total).toBe(1)
    expect(listed.items[0]).toMatchObject({
      id: imported.runId,
      direction: 'import',
      startedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    })
    const text = cli(here, ['users', 'runs'])
    expect(text.out).toContain(`import ${listed.items[0]?.status}`)
    expect(text.out).toContain(imported.runId)

    const reverted = json<{ runId: string; removed: string[]; kept: string[] }>(
      cli(here, ['users', 'revert', imported.runId, '-o', 'json']),
    )
    expect(reverted.runId).toBeTruthy()
    expect(reverted.removed.length).toBeGreaterThan(0)
    expect(reverted.kept).toEqual([])
    expect(await keepers()).toBeNull()

    const after = json<Listed>(cli(here, ['users', 'runs', '-o', 'json']))
    expect(after.total).toBe(2)
    expect(after.items.map((run) => run.id)).toEqual([reverted.runId, imported.runId])
    expect(after.items[0]?.direction).toBe('revert')
    const paged = json<Listed>(cli(here, ['users', 'runs', '--limit', '1', '-o', 'json']))
    expect(paged.items.map((run) => run.id)).toEqual([reverted.runId])
    expect(paged.truncated).toBe(true)
  })

  test('revert refuses a run that is not here, and one that is not a users file’s', async () => {
    const missing = cli(here, ['users', 'revert', 'no-such-run'])
    expect(missing.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(missing.err).toContain('No run no-such-run here')

    const members = json<{ runId: string }>(
      cli(here, ['members', 'import', membersFile, '-o', 'json'], PASSPHRASE),
    )
    const wrong = cli(here, ['users', 'revert', members.runId])
    expect(wrong.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(wrong.err).toContain('crombolo members revert')
  })

  test('revert needs the run', () => {
    expect(cli(here, ['users', 'revert']).code).toBe(ERROR_KINDS.usage.exitCode)
  })
})

describe('members runs', () => {
  test('lists the members files imported here and not the users files', () => {
    const listed = json<Listed>(cli(here, ['members', 'runs', '-o', 'json']))
    expect(listed.total).toBe(1)
    expect(listed.items[0]).toMatchObject({ direction: 'import' })
    const users = json<Listed>(cli(here, ['users', 'runs', '-o', 'json']))
    expect(users.items.map((run) => run.id)).not.toContain(listed.items[0]?.id)
    expect(cli(here, ['members', 'runs']).out).toContain(listed.items[0]?.id as string)
  })

  test('on a site with none, says no members file has been imported', async () => {
    const empty = await site('people-runs-empty')
    expect(json<Listed>(cli(empty, ['members', 'runs', '-o', 'json']))).toMatchObject({
      items: [],
      total: 0,
    })
    expect(cli(empty, ['members', 'runs']).out).toContain(
      'No members file has been imported there.',
    )
  })
})
