/**
 * Story 682 from the command line: `users update` and `users disable` refuse a change that
 * would strand someone's open workspaces, naming them and who could take them, until
 * `--new-owner <user>` is given, who takes all of them.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { ContentTypeRepository, UserRepository, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ADMIN, signInAsGroup, V1 } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const POLICY = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const policy = pageType({
  name: 'Policy',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

describe("a person's open workspaces get a new owner, from the command line (story 682)", () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const run = (...args: string[]) => cli(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  /** `login`'s own workspace, with /<page> changed in it. */
  const changed = async (login: string, workspace: string, page: string) => {
    await as(login)
    for (const args of [
      ['workspace', 'open', workspace],
      ['content', 'update', `/${page}`, '--set', 'body=New', '--workspace', workspace],
    ]) {
      const done = run(...args)
      expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    }
  }
  const ownerOf = (name: string) =>
    withSiteDb(here, async (db) => {
      const found = (await new WorkspaceRepository(db).all()).find((w) => w.name === name)
      const owner = found ? await new UserRepository(db).byKey(found.ownerKey) : undefined
      return owner?.email
    })

  beforeAll(async () => {
    here = localSite('workspace-handover-cli')
    writeFiles(here.dir, { 'components/content-types/policy.type.ts': POLICY })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    const h = await serveSite(here, { workspaces: true }, {}, { eachPublished: true })
    try {
      const type = (await new ContentTypeRepository(h.server.db).byAlias('policy'))?.key
      for (const name of ['Privacy', 'Terms']) {
        const made = await h.post(`${V1}/document`, {
          documentType: { id: type },
          template: null,
          parent: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'First' }],
          variants: [{ culture: null, segment: null, name }],
        })
        expect(made.status, await made.clone().text()).toBe(201)
      }
      for (const email of ['priya@example.com', 'sam@example.com', 'jonas@example.com'])
        await signInAsGroup(h, 'editor', email)
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('moving someone to a group without Pages is refused until a new owner is given', async () => {
    await changed('sam@example.com', 'Menu photos', 'Terms')
    await as(ADMIN.username)
    const move = ['users', 'update', 'sam@example.com', '--remove-group', 'editor']
    const refused = run(...move, '--group', 'translator')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain(
      `sam@example.com's workspaces need a new owner: "Menu photos" (open).`,
    )
    expect(refused.err).toContain('--new-owner <user>')
    expect(refused.err).toContain('jonas@example.com')
    expect(await ownerOf('Menu photos')).toBe('sam@example.com')

    const done = run(...move, '--group', 'translator', '--new-owner', 'jonas@example.com')
    expect(done.code, done.err).toBe(0)
    expect(await ownerOf('Menu photos')).toBe('jonas@example.com')
  }, 120_000)

  test('disabling someone is refused until a new owner who could finish them is given', async () => {
    await changed('priya@example.com', 'Spring campaign', 'Privacy')
    await as(ADMIN.username)
    const refused = run('users', 'disable', 'priya@example.com', '-o', 'json')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    const nobody = run('users', 'disable', 'priya@example.com', '--new-owner', 'nobody@example.com')
    expect(nobody.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(nobody.err).toContain('There is nobody called "nobody@example.com".')
    // Sam moved to Translators above, so could not.
    const sam = run('users', 'disable', 'priya@example.com', '--new-owner', 'sam@example.com')
    expect(sam.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(sam.err).toContain(
      "sam@example.com could not make every change in priya@example.com's workspaces.",
    )
    expect(await ownerOf('Spring campaign')).toBe('priya@example.com')

    const done = run('users', 'disable', 'priya@example.com', '--new-owner', 'jonas@example.com')
    expect(done.code, done.err).toBe(0)
    expect(done.out).toContain('disabled')
    expect(await ownerOf('Spring campaign')).toBe('jonas@example.com')
  }, 120_000)
})
