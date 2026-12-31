/**
 * Story 687: `crombolo workflows off|on`, for the whole site and one workflow. Refused while a
 * waiting workspace is not named; each named one accepted or rejected; then nothing is
 * covered, and on again the kept workflows apply.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { UserGroupRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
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

const NOTICE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const notice = pageType({
  name: 'Notice',
  allowAtRoot: true,
  get allowChildren() {
    return [notice]
  },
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

describe('turning workflows off and on from the command line (story 687)', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const run = (...args: string[]) => cliLive(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  const ok = (done: Run) => {
    expect(done.code, done.out + done.err).toBe(0)
    return done
  }
  const sent = (page: string, workspace: string) => {
    ok(
      run(
        'content',
        'new',
        page,
        '--type',
        'notice',
        '--set',
        'body=Text',
        '--workspace',
        workspace,
      ),
    )
    ok(run('workspace', 'send', workspace))
  }

  beforeAll(async () => {
    here = localSite('workflows-off-cli')
    writeFiles(here.dir, {
      'components/content-types/notice.type.ts': NOTICE,
      'components/workflows/legalReview.ts': LEGAL,
    })
    expect(cliLive(here, ['types', 'sync']).code).toBe(0)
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
        sections: [...writer.sections],
      })
      for (const group of ['editor', 'legal']) await signInAsGroup(h, group, `${group}@example.com`)
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('workflows off: refused until each waiting workspace is named, then off; on again', async () => {
    await as('editor@example.com')
    sent('/Spring', 'Spring campaign')
    sent('/Gifts', 'Gift cards')

    await as(ADMIN.username)
    const unnamed = run('workflows', 'off', '--keep', '--accept', 'Spring campaign')
    expect(unnamed.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(unnamed.err).toContain('"Gift cards"')
    const unchosen = run(
      'workflows',
      'off',
      '--accept',
      'Spring campaign',
      '--reject',
      'Gift cards',
    )
    expect(unchosen.code).toBe(ERROR_KINDS.usage.exitCode)

    const done = ok(
      run('workflows', 'off', '--accept', 'Spring campaign', '--reject', 'Gift cards', '--keep'),
    )
    expect(done.out).toContain('published  Spring campaign')
    expect(done.out).toContain('sent back  Gift cards')
    expect(done.out).toContain('Workflows are off.')
    expect(ok(run('content', 'show', '/Spring')).out).toContain('published')
    // Off, as if never set up (story 686's journey): content made, published, moved and
    // deleted in Main; a workspace merged with no send; no approvals shown anywhere.
    ok(run('content', 'new', '/Open', '--type', 'notice', '--set', 'body=Open'))
    ok(run('content', 'new', '/Folder', '--type', 'notice', '--set', 'body=Folder'))
    ok(run('content', 'move', '/Open', '--to', '/Folder'))
    ok(run('content', 'delete', '/Folder/Open'))
    ok(
      run(
        'content',
        'new',
        '/Summer',
        '--type',
        'notice',
        '--set',
        'body=Summer',
        '--workspace',
        'Summer',
      ),
    )
    const status = ok(run('workspace', 'status', 'Summer'))
    expect(status.out).not.toMatch(/approv|workflow/i)
    ok(run('workspace', 'publish', 'Summer', '--yes'))
    expect(ok(run('content', 'show', '/Summer')).out).toContain('published')
    expect(ok(run('inbox')).out).not.toMatch(/approv|Legal/)
    expect(ok(run('upgrade', 'check')).out).not.toMatch(/workflow|approv/i)

    ok(run('workflows', 'on'))
    const shut = run('content', 'new', '/Shut', '--type', 'notice', '--set', 'body=Shut')
    expect(shut.out + shut.err).toContain('A workflow covers this workspace')
  }, 120_000)

  test('workflows off <workflow>: one sent back on it named, and on again', async () => {
    await as(ADMIN.username)
    // Sent back by the first test, it is decided again: rejected, it stays with its owner.
    ok(run('workflows', 'off', 'legalReview', '--reject', 'Gift cards'))
    expect(readFileSync(join(here.dir, 'components/workflows/legalReview.ts'), 'utf8')).toContain(
      'enabled: false',
    )
    expect(ok(run('workflows', 'list')).out).toContain(', off')
    ok(run('content', 'new', '/Hours', '--type', 'notice', '--set', 'body=Hours'))
    const keep = run('workflows', 'off', 'legalReview', '--keep')
    expect(keep.code).toBe(ERROR_KINDS.usage.exitCode)
    ok(run('workflows', 'on', 'legalReview'))
    expect(ok(run('workflows', 'list')).out).not.toContain(', off')
  }, 120_000)

  test('workflows show lists the workspaces in it to an administrator (story 693)', async () => {
    await as('editor@example.com')
    sent('/Menu', 'Menu photos')
    await as(ADMIN.username)
    const said = ok(run('workflows', 'show', 'legalReview'))
    expect(said.out).toContain('In progress')
    expect(said.out).toMatch(/Menu photos\s+\S.*Legal · 0 of 1\s+Waiting/)
    // Gift cards was sent back as workflows were turned off, not by this workflow.
    expect(said.out).not.toContain('Gift cards')
    const shown = JSON.parse(ok(run('workflows', 'show', 'legalReview', '--json')).out) as {
      workspaces: Array<{ name: string; state: string; stages: Array<{ name: string }> }>
    }
    expect(shown.workspaces.map((w) => [w.name, w.state, w.stages[0]?.name])).toEqual([
      ['Menu photos', 'waiting', 'Legal'],
    ])
  }, 120_000)
})
