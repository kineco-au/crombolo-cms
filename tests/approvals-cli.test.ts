/**
 * Story 240: approvals from the command line, in a site folder: a page's request listed,
 * approved stage by stage, sent back and withdrawn, each as the person signed in, under the
 * Approvals section's rules. Since story 669 a page is not sent on its own: the requests are
 * those an upgrade finds open, and they finish by the rules they were sent under.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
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
    // Story 669: its requests were sent before pages were sent in workspaces.
    const h = await serveSite(here, {}, { asBefore669: true })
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
          sections: [...writer.sections, 'approvals'],
        })
      const people: Record<string, Harness> = {}
      for (const group of ['writer', 'legal', 'brand'])
        people[group] = await signInAsGroup(h, group, `${group}@example.com`)
      const type = (await new ContentTypeRepository(h.server.db).byAlias('policy'))?.key
      for (const name of ['Privacy', 'Terms', 'Cookies']) {
        const made = await people.writer?.post(`${V1}/document`, {
          documentType: { id: type },
          template: null,
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name }],
        })
        expect(made?.status, await made?.clone().text()).toBe(201)
        const key = made?.headers.get('umb-generated-resource') as string
        const sent = await people.writer?.post(
          `${BACKOFFICE}/crombolo/api/approvals/page/${key}/send`,
          { action: 'publish', comment: 'Ready', cultures: null },
        )
        expect(sent?.status, await sent?.clone().text()).toBe(200)
      }
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('a request open at the upgrade is listed, and approved by each stage', async () => {
    await as('writer@example.com')
    // A page is no longer sent on its own: what to do instead is said.
    const retired = run('content', 'publish', '/Privacy', '--for-approval')
    expect(retired.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(retired.err).toContain('--for-approval is retired')
    // Story 669: the upgrade's check names each request still open for a page.
    const check = run('upgrade', 'check', '-o', 'json')
    const open = (JSON.parse(check.out) as { perPageRequests: Array<{ page: string }> })
      .perPageRequests
    expect(open.map((r) => r.page).sort()).toEqual(['Cookies', 'Privacy', 'Terms'])

    await as('legal@example.com')
    const mine = json<{ items: Shown[] }>(
      run('approvals', 'list', '--waiting-for-me', '-o', 'json'),
    )
    expect(mine.items.map((r) => r.page.name).sort()).toEqual(['Cookies', 'Privacy', 'Terms'])
    expect(mine.items[0]?.sentBy.name).not.toMatch(/^[0-9a-f-]{36}$/)
    const text = run('approvals', 'list')
    expect(text.out).toContain('Privacy  to publish  Policy sign-off › Legal (0/1)')
    // Story 595: the same request, among all that waits on this person.
    const inbox = json<{ total: number; items: Array<{ kind: string; page: { name: string } }> }>(
      run('inbox', '-o', 'json'),
    )
    expect(inbox.total).toBe(3)
    expect(inbox.items.map((item) => item.kind)).toEqual(['approval', 'approval', 'approval'])
    expect(run('inbox').out).toContain('Privacy  to publish  Policy sign-off › Legal  sent by ')
    expect(run('approvals', 'approve', '/Privacy').code).toBe(0)
    expect(run('inbox').out).not.toContain('Privacy  to publish')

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
    await as('legal@example.com')
    const back = json<Shown>(
      run('approvals', 'send-back', '/Terms', '--comment', 'Missing a clause', '-o', 'json'),
    )
    expect(back.state).toBe('sent-back')

    expect(run('approvals', 'withdraw', '/Cookies').code).toBe(ERROR_KINDS.refused.exitCode)
    await as('writer@example.com')
    const withdrawn = json<Shown>(run('approvals', 'withdraw', '/Cookies', '-o', 'json'))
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
