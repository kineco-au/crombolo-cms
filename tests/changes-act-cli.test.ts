/**
 * Story 1148 at the command line: a change with no workspace is in no list of workspaces, and is
 * published, scheduled, sent, discarded and made a workspace by the `changes` commands.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UserGroupRepository, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { ADMIN, signInAsGroup } from './support/harness.ts'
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

const TYPE = (
  alias: string,
  name: string,
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const policySignOff = workflow({
  name: 'Policy sign-off',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], sendBack: 'editor' }],
})
`

let here: LocalSite
const env = { CROMBOLO_CLI_ACCESS: 'sign-in' }
const run = (...args: string[]) => cli(here, args, env)
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const refused = (args: string[], kind: keyof typeof ERROR_KINDS, ...says: string[]) => {
  const done = run(...args)
  expect(done.code, done.out + done.err).toBe(ERROR_KINDS[kind].exitCode)
  for (const each of says) expect(done.out + done.err).toContain(each)
}
const names = (state: string) =>
  json<{ items: Array<{ name: string }> }>('changes', '--state', state).items.map((c) => c.name)

/** A new page made in a workspace that is then only a change, as one done in one step is. */
const change = async (name: string, path: string, type = 'note') => {
  const opened = json<{ key: string }>('workspace', 'open', name)
  ok('content', 'new', path, '--type', type, '--workspace', name)
  await withSiteDb(here, async (db) => {
    const workspaces = new WorkspaceRepository(db)
    const one = await workspaces.byKey(opened.key)
    if (one) await workspaces.makeChangeOnly(one.id, name)
  })
  return opened.key
}

beforeAll(async () => {
  here = localSite('changes-act-cli')
  writeFiles(here.dir, {
    'components/content-types/note.type.ts': TYPE('note', 'Note'),
    'components/content-types/policy.type.ts': TYPE('policy', 'Policy'),
    'components/workflows/policySignOff.ts': WORKFLOW,
  })
  const synced = cli(here, ['types', 'sync'])
  expect(synced.code, synced.err).toBe(0)
  const h = await serveSite(here)
  try {
    const groups = new UserGroupRepository(h.server.db)
    const writer = await groups.byAlias('writer')
    if (writer)
      await groups.save({ ...writer, key: crypto.randomUUID(), alias: 'legal', name: 'legal' })
    await signInAsGroup(h, 'legal', 'legal@example.com')
  } finally {
    await h.db.close()
  }
  await keepSignIn(here, await sessionFor(here, ADMIN.username))
}, 120_000)
afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

describe('a change with no workspace at the command line (story 1148)', () => {
  test('is in no list of workspaces, and is not one to write in', async () => {
    const id = await change('One', '/One')
    const listed = json<{ items: Array<{ name: string }> }>('workspace', 'list')
    expect(listed.items.map((w) => w.name)).not.toContain('One')
    expect(names('open')).toContain('One')
    refused(
      ['content', 'new', '/Two', '--type', 'note', '--workspace', 'One'],
      'refused',
      '"One" is a change with no workspace',
      `crombolo changes edit ${id}`,
    )
    refused(['workspace', 'publish', 'One', '--yes'], 'not_found', 'One')
    ok('changes', 'publish', 'One', '--dry-run')
    expect(names('open')).toContain('One')
    ok('changes', 'publish', id, '--yes')
    expect(names('open')).not.toContain('One')
    ok('content', 'show', '/One')
  }, 180_000)

  test('is scheduled, and its time taken off', async () => {
    await change('Timed', '/Timed')
    ok('changes', 'publish', 'Timed', '--at', '2090-01-02T09:00:00Z', '--yes')
    expect(names('scheduled')).toEqual(['Timed'])
    refused(['changes', 'edit', 'Timed'], 'conflict', 'It is scheduled: take its time off first.')
    ok('changes', 'unschedule', 'Timed', '--yes')
    expect(names('scheduled')).toEqual([])
    ok('changes', 'discard', 'Timed', '--yes')
    expect(names('open')).not.toContain('Timed')
  }, 180_000)

  test('staged from another site, is still published by name as a workspace', async () => {
    const key = await change('Staged', '/Staged')
    await withSiteDb(here, async (db) => {
      const workspaces = new WorkspaceRepository(db)
      const one = await workspaces.byKey(key)
      if (one) await workspaces.setStaged(one.id, [{ key: crypto.randomUUID(), name: 'Staged' }])
    })
    expect(names('open')).toContain('Staged')
    ok('workspace', 'publish', 'Staged', '--yes')
    expect(names('open')).not.toContain('Staged')
    ok('content', 'show', '/Staged')
  }, 120_000)

  test('is made a workspace, and then has the workspace commands', async () => {
    await change('Autumn', '/Autumn')
    expect(json<{ workspace: { name: string } }>('changes', 'edit', 'Autumn').workspace.name).toBe(
      'Autumn',
    )
    ok('content', 'new', '/Autumn/More', '--type', 'note', '--workspace', 'Autumn')
    refused(
      ['changes', 'publish', 'Autumn', '--yes'],
      'refused',
      '"Autumn" is a workspace.',
      'crombolo workspace publish "Autumn"',
    )
    ok('workspace', 'publish', 'Autumn', '--yes')
  }, 180_000)

  test('is named by its id where two have one name', async () => {
    const [one, two] = [await change('Twice', '/Twice 1'), await change('Twice', '/Twice 2')]
    refused(['changes', 'publish', 'Twice', '--yes'], 'usage', '2 changes are called', one, two)
    ok('changes', 'publish', one, '--yes')
    ok('changes', 'discard', 'Twice', '--yes')
    expect(names('open')).not.toContain('Twice')
    refused(['changes', 'publish', 'Nothing', '--yes'], 'not_found', 'Nothing')
  }, 180_000)

  test('is sent for approval, withdrawn, and published once approved', async () => {
    await change('Terms', '/Terms', 'policy')
    expect(run('changes', 'publish', 'Terms', '--yes').out).toContain('send it for approval')
    expect(names('open')).toContain('Terms')
    ok('changes', 'send', 'Terms', '--note', 'Please look')
    refused(['changes', 'edit', 'Terms'], 'conflict', 'withdraw its request first')
    ok('changes', 'withdraw', 'Terms')
    expect(names('open')).toContain('Terms')
    ok('changes', 'send', 'Terms')
    await keepSignIn(here, await sessionFor(here, 'legal@example.com'))
    ok('approvals', 'approve', 'Terms')
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    ok('content', 'show', '/Terms')
  }, 240_000)

  test('is acted on the same on a hosted site', async () => {
    const id = await change('There', '/There')
    const h = await serveSite(here, {
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    try {
      const profiles = join(here.dir, 'profiles')
      writeFileSync(profiles, `[there]\nurl = "http://localhost:${listening.port}"\n`)
      const { accessToken } = await sessionFor(here, ADMIN.username)
      const there = async (...args: string[]) => {
        const done = await commandBeside([...args, '--profile', 'there'], {
          cwd: here.dir,
          env: here.env({ CROMBOLO_PROFILES_FILE: profiles, CROMBOLO_TOKEN: accessToken }),
        })
        expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
        return done.out
      }
      expect(await there('workspace', 'list')).not.toContain('There')
      expect(await there('changes', '--state', 'open')).toContain('There')
      await there('changes', 'publish', 'There', '--at', '2090-01-02T09:00:00Z', '--yes')
      await there('changes', 'unschedule', id, '--yes')
      await there('changes', 'publish', id, '--yes')
      expect(await there('changes', '--state', 'open')).not.toContain('There')
    } finally {
      await listening.stop(true)
      await h.db.close()
    }
  }, 240_000)
})
