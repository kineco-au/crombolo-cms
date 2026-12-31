/**
 * Story 1138 at the command line: a workspace, or a change with no workspace, asked to be
 * published, withdrawn, sent back, and published by someone asked.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { signInAsGroup } from './support/harness.ts'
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

const NOTE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

let here: LocalSite
const run = (...args: string[]) => cli(here, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const refused = (args: string[], kind: keyof typeof ERROR_KINDS, says: string) => {
  const done = run(...args)
  expect(done.code, done.out + done.err).toBe(ERROR_KINDS[kind].exitCode)
  expect(done.out + done.err).toContain(says)
}
const as = async (who: 'writer' | 'editor') =>
  keepSignIn(here, await sessionFor(here, `${who}@example.com`))

/** A workspace of the writer's with a page made in it. */
const made = async (name: string) => {
  await as('writer')
  const { key } = json<{ key: string }>('workspace', 'open', name)
  ok('content', 'new', `/${name}`, '--type', 'note', '--workspace', name)
  return key
}

beforeAll(async () => {
  here = localSite('publish-request-cli')
  writeFiles(here.dir, { 'components/content-types/note.type.ts': NOTE })
  const synced = cli(here, ['types', 'sync'])
  expect(synced.code, synced.err).toBe(0)
  const h = await serveSite(here)
  try {
    for (const group of ['writer', 'editor']) await signInAsGroup(h, group)
  } finally {
    await h.db.close()
  }
}, 120_000)
afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

describe('a workspace asked to be published at the command line (story 1138)', () => {
  test('is requested of the groups named, withdrawn, and asked again of those remembered', async () => {
    await made('Offer')
    refused(['workspace', 'request', 'Offer', '--notify', 'Writers'], 'conflict', 'may not publish')
    const checked = json<{ requested: boolean; groups: Array<{ name: string }> }>(
      'workspace',
      'request',
      'Offer',
      '--dry-run',
    )
    expect(checked.requested).toBe(false)
    expect(checked.groups.map((g) => g.name)).toEqual(['Administrators', 'Editors'])
    const said = ok('workspace', 'request', 'Offer', '--notify', 'editor', '--note', 'Please')
    expect(said).toContain('Offer  requested of Editors')
    expect(ok('workspace', 'list')).toContain('requested')
    refused(['workspace', 'request', 'Offer'], 'conflict', 'It was requested already.')
    expect(ok('workspace', 'withdraw', 'Offer')).toContain('Offer  withdrawn')
    expect(ok('workspace', 'request', 'Offer')).toContain('Offer  requested of Editors')
  }, 240_000)

  test('is in the inbox of whoever was asked, sent back with a note, and published', async () => {
    await as('editor')
    const listed = ok('inbox', '--kind', 'request')
    expect(listed).toContain('Offer  Request to publish')
    expect(ok('workspace', 'send-back', 'Offer', '--note', 'Wrong price')).toContain(
      'Offer  sent back',
    )
    await as('writer')
    expect(ok('inbox')).toContain('Offer  sent back by editor@example.com: Wrong price')
    const at = '2090-01-02T09:00:00.000Z'
    ok('workspace', 'request', 'Offer', '--at', at)
    await as('editor')
    // Published with no time of its own, it goes at the one asked for, which is said.
    const planned = json<{ goesLiveAt: string | null }>(
      'workspace',
      'publish',
      'Offer',
      '--dry-run',
    )
    expect(planned.goesLiveAt).toBe(at)
    ok('workspace', 'publish', 'Offer', '--at', 'now', '--yes')
    await as('writer')
    ok('content', 'show', '/Offer')
  }, 240_000)

  test('a change with no workspace, by the `changes` commands', async () => {
    const key = await made('Prices')
    await withSiteDb(here, async (db) => {
      const workspaces = new WorkspaceRepository(db)
      const one = await workspaces.byKey(key)
      if (one) await workspaces.makeChangeOnly(one.id, 'Prices')
    })
    refused(['workspace', 'request', 'Prices'], 'refused', 'crombolo changes request')
    ok('changes', 'request', 'Prices', '--note', 'Please')
    expect(ok('changes', 'withdraw', 'Prices')).toContain('Prices  withdrawn')
    ok('changes', 'request', 'Prices')
    await as('editor')
    expect(ok('changes', 'send-back', 'Prices', '--note', 'Not yet')).toContain('Prices  sent back')
    refused(['changes', 'send-back', 'Prices'], 'usage', '--note')
    await as('writer')
    ok('changes', 'request', 'Prices')
    await as('editor')
    ok('changes', 'publish', 'Prices', '--yes')
    ok('content', 'show', '/Prices')
  }, 240_000)
})
