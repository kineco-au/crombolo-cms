/**
 * Story 672: an administrator merges without approval from the command line.
 * `workspace merge <workspace> --without-approval --reason <text>` and the same two flags on
 * the commands that change content in Main; refused, naming why, to anyone else and with
 * nobody signed in; `--skip-approval` retired, naming them.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { UserGroupRepository } from '@crombolo/data'
import { WITHOUT_APPROVAL_WORDS } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ADMIN, signInAsGroup } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const NOTICE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const notice = pageType({
  name: 'Notice',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

const LEGAL = `import { workflow } from '@crombolo/crombolo/schema'
import { notice } from '../../components/content-types/notice.type.ts'

export const legalReview = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [notice] },
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], sendBack: 'editor' }],
})
`

type Run = { code: number | null; out: string; err: string }

describe('publishing without approval from the command line (story 672)', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const run = (...args: string[]) => cli(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  const ok = (done: Run) => {
    expect(done.code, done.out + done.err).toBe(0)
    return done
  }

  beforeAll(async () => {
    here = localSite('without-approval-cli')
    writeFiles(here.dir, {
      'components/content-types/notice.type.ts': NOTICE,
      'components/workflows/legalReview.ts': LEGAL,
    })
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    const h = await serveSite(here, { workspaces: true })
    try {
      const groups = new UserGroupRepository(h.server.db)
      const writer = (await groups.byAlias('writer')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias: 'legal',
        name: 'legal',
        sections: [...writer.sections, 'approvals'],
      })
      for (const group of ['editor', 'legal']) await signInAsGroup(h, group, `${group}@example.com`)
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('workspace merge --without-approval --reason: asked first, then merged and told', async () => {
    await as('editor@example.com')
    ok(
      run(
        'content',
        'new',
        '/Recall',
        '--type',
        'notice',
        '--set',
        'body=Recall',
        '--workspace',
        'Recall notice',
        '--publish',
      ),
    )
    ok(run('workspace', 'send', 'Recall notice'))
    const theirs = run(
      'workspace',
      'merge',
      'Recall notice',
      '--without-approval',
      '--reason',
      'Recall',
      '--yes',
    )
    expect(theirs.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(theirs.err).toContain(WITHOUT_APPROVAL_WORDS.notAdmin)

    await as(ADMIN.username)
    const missing = run('workspace', 'merge', 'Recall notice', '--without-approval')
    expect(missing.code).toBe(ERROR_KINDS.usage.exitCode)
    const asked = ok(
      run('workspace', 'merge', 'Recall notice', '--without-approval', '--reason', 'Recall'),
    )
    expect(asked.out).toContain('it would merge without the approval of "Legal"')
    const done = ok(
      run(
        'workspace',
        'merge',
        'Recall notice',
        '--without-approval',
        '--reason',
        'Product recall',
        '--yes',
      ),
    )
    expect(done.out).toContain('merged without the approval of "Legal"')
    expect(ok(run('content', 'show', '/Recall')).out).toContain('published')

    await as('legal@example.com')
    const inbox = ok(run('inbox', '--kind', 'not-approved'))
    expect(inbox.out).toContain('Recall notice')
    expect(inbox.out).toContain('Product recall')
  }, 120_000)

  test('content new and publish take --reason beside --without-approval in Main', async () => {
    await as(ADMIN.username)
    const plain = run('content', 'new', '/Hours', '--type', 'notice', '--set', 'body=A')
    expect(plain.code).toBe(ERROR_KINDS.refused.exitCode)
    ok(
      run(
        'content',
        'new',
        '/Hours',
        '--type',
        'notice',
        '--set',
        'body=A',
        '--publish',
        '--without-approval',
        '--reason',
        'Storm closure',
      ),
    )
    expect(ok(run('content', 'show', '/Hours')).out).toContain('published')
    const alone = run('content', 'publish', '/Hours', '--reason', 'x')
    expect(alone.code).toBe(ERROR_KINDS.usage.exitCode)

    await as('editor@example.com')
    const theirs = run(
      'content',
      'update',
      '/Hours',
      '--set',
      'body=B',
      '--without-approval',
      '--reason',
      'Mine',
    )
    expect(theirs.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(theirs.err).toContain(WITHOUT_APPROVAL_WORDS.notAdmin)
  }, 120_000)

  test('--skip-approval is retired, naming what an administrator uses now', async () => {
    await as(ADMIN.username)
    const retired = run('content', 'publish', '/Hours', '--skip-approval')
    expect(retired.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(retired.err).toContain('--without-approval --reason <text>')
  }, 120_000)
})
