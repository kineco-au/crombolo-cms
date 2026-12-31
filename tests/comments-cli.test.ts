/**
 * Story 583: comments from the command line, in a site folder, each as the person signed in:
 * listed, started, answered, changed, resolved, opened again and deleted, and read in the Inbox.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Thread } from '../packages/cli/src/support/comments.ts'
import { ADMIN, signInAsGroup } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

describe('comments in a site folder (story 583)', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in' }
  const run = (...args: string[]) => cliLive(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))

  beforeAll(async () => {
    here = localSite('comments-cli')
    writeFiles(here.dir, { 'components/content-types/note.type.ts': TYPE })
    const synced = cliLive(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    const h = await serveSite(here)
    try {
      for (const login of ['sam@example.com', 'kit@example.com'])
        await signInAsGroup(h, 'writer', login)
    } finally {
      await h.db.close()
    }
    await as(ADMIN.username)
    expect(run('content', 'new', '/Plan', '--type', 'note').code).toBe(0)
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('a thread from its first comment to its last, and the Inbox of who it mentions', async () => {
    await as('sam@example.com')
    const { thread } = json<{ thread: Thread }>(
      run(
        ...['content', 'comment', '/Plan', '--property', 'title', '--text', 'Shorter?'],
        ...['--mention', 'kit@example.com', '-o', 'json'],
      ),
    )
    expect(thread.property?.name).toBe('Title')
    expect(run('content', 'comments', '/Plan').out).toContain('Shorter?')

    await as('kit@example.com')
    expect(run('inbox').out).toContain('Plan  sam@example.com mentioned you: Shorter?')
    expect(json<{ read: number }>(run('inbox', 'read', thread.id, '-o', 'json')).read).toBe(1)
    expect(run('inbox').out).toContain('No items to review')
    expect(json<{ on: boolean }>(run('inbox', 'email', '-o', 'json')).on).toBe(false)
    expect(run('inbox', 'email', 'on').out).toContain('are on')

    const answered = json<{ thread: Thread }>(
      run('content', 'comment', '--reply', thread.id, '--text', 'Done', '-o', 'json'),
    )
    const mine = answered.thread.comments[1]?.id as string
    const edited = run('content', 'comment', 'edit', mine, '--text', 'Done now')
    expect(edited.out).toContain('Done now')
    const first = thread.comments[0]?.id as string
    expect(run('content', 'comment', 'edit', first, '--text', 'No').code).toBe(
      ERROR_KINDS.auth.exitCode,
    )
    expect(run('content', 'comment', 'delete', thread.id).code).toBe(ERROR_KINDS.auth.exitCode)

    expect(run('content', 'comment', 'resolve', thread.id).out).toContain('resolved')
    expect(
      json<{ threads: Thread[] }>(run('content', 'comments', '/Plan', '--open', '-o', 'json'))
        .threads,
    ).toEqual([])
    expect(run('content', 'comment', 'reopen', thread.id).code).toBe(0)
    const narrowed = run('content', 'comments', '/Plan', '--property', 'title', '-o', 'json')
    expect(json<{ open: number; threads: Thread[] }>(narrowed)).toMatchObject({
      open: 1,
      threads: [{ id: thread.id }],
    })
    expect(run('content', 'comment', 'delete', mine).code).toBe(0)
    await as('sam@example.com')
    expect(run('content', 'comment', 'delete', thread.id).code).toBe(0)
    expect(run('content', 'comments', '/Plan').out).toContain('No comments.')
  }, 180_000)

  test('people are mentioned by handle, in the text and with --mention (869)', async () => {
    await as('sam@example.com')
    const said = (...args: string[]) =>
      json<{ thread: Thread }>(run('content', 'comment', '/Plan', ...args, '-o', 'json')).thread
    for (const args of [
      ['--text', '@kit shorter?'],
      ['--text', 'Shorter?', '--mention', '@kit'],
      ['--text', '@kit shorter?', '--mention', 'kit'],
    ])
      expect(said(...args).comments[0]?.mentions).toMatchObject([{ handle: 'kit' }])
    await as('kit@example.com')
    expect(run('inbox').out).toContain('mentioned you: @kit shorter?')
  }, 120_000)

  test('refuses what it cannot do, with its exit code', async () => {
    await as('sam@example.com')
    expect(run('content', 'comment', '--text', 'x').code).toBe(ERROR_KINDS.usage.exitCode)
    expect(run('content', 'comments', '/Nowhere').code).toBe(ERROR_KINDS.not_found.exitCode)
    const unknown = run('content', 'comment', '/Plan', '--text', 'x', '--mention', 'nobody')
    expect(unknown.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(unknown.err).toContain('"nobody" can\'t open this page here')
    rmSync(here.credentials, { force: true })
    const unsigned = cliLive(here, ['content', 'comments', '/Plan'], {
      CROMBOLO_CLI_ACCESS: 'open',
    })
    expect(unsigned.code).toBe(ERROR_KINDS.auth.exitCode)
  }, 120_000)
})
