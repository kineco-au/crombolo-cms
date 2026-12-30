/**
 * Story 692: a page's own request from the command line. None is sent or decided any more: the
 * upgrade check names each still open, with where it waits, and stops the upgrade until it is
 * decided on the release before; the approvals commands name a workspace, never a page; and a
 * workflow's on-edit is refused, since it no longer does anything.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import type { SchemaWorkflow } from '@crombolo/core'
import { ApprovalRepository, readAllWorkflows, UserRepository } from '@crombolo/data'
import { workflowVersion } from '@crombolo/schema'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { ADMIN, type Harness, signInAsGroup, V1 } from './support/harness.ts'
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

interface Check {
  blocking: boolean
  perPageRequests: Array<{ page: string; workflow: string; state: string; stages: string[] }>
}

describe('a page’s own request from the command line (story 692)', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in' }
  const run = (...args: string[]): Run => cli(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))

  beforeAll(async () => {
    here = localSite('approvals-cli')
    writeFiles(here.dir, {
      'components/content-types/policy.type.ts': POLICY,
      'components/workflows/policySignOff.ts': WORKFLOW,
    })
    const synced = cli(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    const h = await serveSite(here, {}, { asBefore669: true }, { writesMain: '1123' })
    try {
      const writer: Harness = await signInAsGroup(h, 'writer', 'writer@example.com')
      const me = await writer.json<{ id: string }>(`${V1}/user/current`)
      const requestedBy = (await new UserRepository(h.server.db).byKey(me.id))?.key as string
      const types = await h.json<{ items: Array<{ id: string }> }>(
        `${V1}/document-type/allowed-at-root?skip=0&take=10`,
      )
      const stored = (await readAllWorkflows(h.server.db))[0]?.workflow as SchemaWorkflow
      const requests = new ApprovalRepository(h.server.db)
      // A request each, as a release before this one left them: one at Legal, one approved and
      // waiting for its time, one decided already.
      for (const [name, state] of [
        ['Privacy', 'waiting'],
        ['Terms', 'scheduled'],
        ['Cookies', 'approved'],
      ] as const) {
        const made = await writer.post(`${V1}/document`, {
          documentType: { id: types.items[0]?.id },
          template: null,
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name }],
        })
        expect(made.status, await made.clone().text()).toBe(201)
        const request = await requests.create({
          nodeKey: made.headers.get('umb-generated-resource') as string,
          cultures: null,
          action: 'publish',
          eventId: null,
          workflow: stored,
          workflowVersion: workflowVersion(stored),
          requestedBy,
        })
        const step = await requests.addStep(request.id, 'legal')
        if (state !== 'waiting') {
          await requests.setStepState(step, 'approved')
          await requests.setState(request.id, state)
        }
      }
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('the upgrade check names each still open, where it waits, and stops the upgrade', () => {
    const check = run('upgrade', 'check', '-o', 'json')
    expect(check.code, check.err).toBe(OUTCOMES.blocked.code)
    const said = JSON.parse(check.out) as Check & { data?: Check }
    const report = said.data ?? said
    expect(report.blocking).toBe(true)
    expect(report.perPageRequests.map((r) => [r.page, r.state, r.stages])).toEqual([
      ['Privacy', 'waiting', ['Legal']],
      ['Terms', 'scheduled', []],
    ])
    const text = run('upgrade', 'check')
    expect(text.out).toContain(
      'approval  "Privacy" waits at Legal in Policy sign-off: approve, send back or withdraw it on the release before, then upgrade',
    )
    expect(text.out).toContain('"Terms" waits for its time in Policy sign-off')
    expect(text.out).not.toContain('Cookies')
  }, 60_000)

  test('approvals name a workspace, never a page, and a page request is not listed', async () => {
    await as('writer@example.com')
    const listed = JSON.parse(run('approvals', 'list', '-o', 'json').out) as {
      data?: { workspaces: unknown[]; items?: unknown }
      workspaces?: unknown[]
      items?: unknown
    }
    const body = listed.data ?? listed
    expect(body.workspaces).toEqual([])
    expect(body.items).toBeUndefined()
    const page = run('approvals', 'withdraw', '/Privacy')
    expect(page.code).toBe(ERROR_KINDS.not_found.exitCode)
    const comment = run('approvals', 'approve', 'Spring sale', '--comment', 'Looks right')
    expect(comment.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(comment.err).toContain('--comment is gone: say it with --note.')
  }, 60_000)

  test("a workflow's on-edit is refused, since it no longer does anything", async () => {
    await as(ADMIN.username)
    const refused = run('workflows', 'update', 'policySignOff', '--on-edit', 'lock')
    expect(refused.code, refused.err).toBe(ERROR_KINDS.usage.exitCode)
    expect(refused.err).toContain('--on-edit no longer does anything')
    expect(run('workflows', 'show', 'policySignOff').out).not.toContain('on edit')
  }, 60_000)

  test('nobody signed in is refused', () => {
    rmSync(here.credentials, { force: true })
    const nobody = cli(here, ['approvals', 'list'], { CROMBOLO_CLI_ACCESS: 'open' })
    expect(nobody.code).toBe(ERROR_KINDS.auth.exitCode)
    expect(nobody.err).toContain('Approvals act as you')
  }, 60_000)
})
