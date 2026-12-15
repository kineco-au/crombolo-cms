/**
 * Story 240: approvals from the command line, in a site folder: a page sent for approval
 * with `content publish --for-approval`, listed, approved stage by stage, sent back and
 * withdrawn, each as the person signed in, under the Approvals section's rules.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { UserGroupRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { signInAsGroup } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const POLICY = `import { pageType } from '@crombolo/crombolo/schema'

export const policy = pageType({ name: 'Policy', allowAtRoot: true })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const policySignOff = workflow({
  name: 'Policy sign-off',
  appliesTo: { branches: [], contentTypes: [policy] },
  publishersMaySkip: false,
  onEdit: 'withdraw',
  selfApproval: 'refused',
  comments: 'on-send-back',
  unpublish: true,
  onChange: 'restart',
  stages: [
    { alias: 'legal', name: 'Legal', approvers: ['legal'], next: ['brand'], sendBack: 'editor' },
    { alias: 'brand', name: 'Brand', approvers: ['brand'], next: [], sendBack: 'legal' },
  ],
})
`

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface Shown {
  page: { name: string }
  state: string
  waitingOn: string[]
  sentBy: { name: string }
}

describe('approvals in a site folder (story 240)', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in' }
  const run = (...args: string[]) => cli(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))

  beforeAll(async () => {
    here = localSite('approvals-cli')
    writeFiles(here.dir, {
      'components/content-types/policy.type.ts': POLICY,
      'components/workflows/policySignOff.ts': WORKFLOW,
    })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    const h = await serveSite(here)
    try {
      const groups = new UserGroupRepository(h.server.db)
      const writer = (await groups.byAlias('writer')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      for (const alias of ['legal', 'brand'])
        await groups.save({
          ...writer,
          key: crypto.randomUUID(),
          alias,
          name: alias,
          sections: [...writer.sections, 'workflow'],
        })
      for (const group of ['writer', 'legal', 'brand'])
        await signInAsGroup(h, group, `${group}@example.com`)
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('sent for approval, listed, and approved by each stage', async () => {
    await as('writer@example.com')
    expect(run('content', 'new', '/Privacy', '--type', 'policy').code).toBe(0)
    // A writer may not publish it directly, and sends it instead.
    expect(run('content', 'publish', '/Privacy').code).toBe(ERROR_KINDS.refused.exitCode)
    const sent = json<{ request: Shown }>(
      run('content', 'publish', '/Privacy', '--for-approval', '--comment', 'Ready', '-o', 'json'),
    )
    expect(sent.request.waitingOn).toEqual(['legal'])
    expect(sent.request.sentBy.name).not.toMatch(/^[0-9a-f-]{36}$/)

    await as('legal@example.com')
    const mine = json<{ items: Shown[] }>(
      run('approvals', 'list', '--waiting-for-me', '-o', 'json'),
    )
    expect(mine.items.map((r) => r.page.name)).toEqual(['Privacy'])
    const text = run('approvals', 'list')
    expect(text.out).toContain('Privacy  to publish  Policy sign-off › Legal (0/1)')
    // Story 595: the same request, among all that waits on this person.
    const inbox = json<{ total: number; items: Array<{ kind: string; page: { name: string } }> }>(
      run('inbox', '-o', 'json'),
    )
    expect([inbox.total, inbox.items[0]?.kind, inbox.items[0]?.page.name]).toEqual([
      1,
      'approval',
      'Privacy',
    ])
    expect(run('inbox').out).toContain('Privacy  to publish  Policy sign-off › Legal  sent by ')
    expect(run('approvals', 'approve', '/Privacy').code).toBe(0)
    expect(run('inbox').out).toContain('Nothing is waiting for you.')

    await as('brand@example.com')
    const why = run('approvals', 'send-back', '/Privacy')
    expect(why.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(why.err).toContain('Say why')
    const done = json<Shown>(run('approvals', 'approve', '/Privacy', '-o', 'json'))
    expect(done.state).toBe('approved')
    const history = json<{ items: Shown[] }>(run('approvals', 'list', '--history', '-o', 'json'))
    expect(history.items[0]?.page.name).toBe('Privacy')
  }, 120_000)

  test('sent back, withdrawn by its sender only, and nobody signed in is refused', async () => {
    await as('writer@example.com')
    expect(run('content', 'new', '/Terms', '--type', 'policy').code).toBe(0)
    expect(run('content', 'publish', '/Terms', '--for-approval').code).toBe(0)
    await as('legal@example.com')
    const back = json<Shown>(
      run('approvals', 'send-back', '/Terms', '--comment', 'Missing a clause', '-o', 'json'),
    )
    expect(back.state).toBe('sent-back')

    await as('writer@example.com')
    expect(run('content', 'publish', '/Terms', '--for-approval').code).toBe(0)
    await as('legal@example.com')
    expect(run('approvals', 'withdraw', '/Terms').code).toBe(ERROR_KINDS.refused.exitCode)
    await as('writer@example.com')
    const withdrawn = json<Shown>(run('approvals', 'withdraw', '/Terms', '-o', 'json'))
    expect(withdrawn.state).toBe('withdrawn')

    // On a site open to the command line, deciding still needs a person.
    rmSync(here.credentials, { force: true })
    const nobody = cli(here, ['approvals', 'list'], { CROMBOLO_CLI_ACCESS: 'open' })
    expect(nobody.code).toBe(ERROR_KINDS.auth.exitCode)
    expect(nobody.err).toContain('Approvals act as you')
    const unnamed = cli(here, ['inbox'], { CROMBOLO_CLI_ACCESS: 'open' })
    expect(unnamed.code).toBe(ERROR_KINDS.auth.exitCode)
    expect(unnamed.err).toContain('The inbox is yours')
  }, 120_000)
})
