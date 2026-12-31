/**
 * Story 664: a workspace sent for approval from the command line: `workspace send` and
 * `withdraw`, `approvals list` showing it, and `approvals approve` and `send-back` deciding
 * it by its name, in text and as JSON. Story 666: `approvals show` and `approvals mark`.
 * Story 667: `workspace status` lists each change with its mark once it was sent.
 * Story 697: and where its approvals stand: each workflow's stages and each item's marks.
 * Story 676: `approvals withdraw` takes a workspace; `workflows check` names a stage nobody
 * could approve.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { ADMIN, signInAsGroup, V1 } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
} from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const POLICY = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const policy = pageType({
  name: 'Policy',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const policySignOff = workflow({
  name: 'Policy sign-off',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  comments: 'on-send-back',
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], sendBack: 'editor' }],
})
`

const CHARTER = POLICY.replaceAll('policy', 'charter').replaceAll('Policy', 'Charter')
const CHARTER_WORKFLOW = WORKFLOW.replaceAll('policy', 'charter')
  .replaceAll('Policy', 'Charter')
  .replaceAll('legal', 'signers')

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.out + run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface Shown {
  state: string
  outcome: string | null
  note: string | null
  workspace: { name: string }
  workflows: Array<{ workflow: { name: string }; state: string; waitingOn: string[] }>
}

describe('a workspace sent for approval from the command line (story 664)', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const run = (...args: string[]) => cliLive(here, args, env)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  /** A workspace with /<page>, a draft in Main, changed and brought back in it. */
  const changed = (workspace: string, page: string) => {
    for (const args of [
      ['workspace', 'open', workspace],
      ['content', 'update', `/${page}`, '--set', 'body=New', '--workspace', workspace],
      ['content', 'bring-back', `/${page}`, '--workspace', workspace],
    ]) {
      const done = run(...args)
      expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    }
  }
  const send = (...args: string[]) =>
    run('workspace', 'send', ...args, '--accept-lossy', 'publishes-shared-draft')

  beforeAll(async () => {
    here = localSite('workspace-requests-cli')
    writeFiles(here.dir, {
      'components/content-types/policy.type.ts': POLICY,
      'components/workflows/policySignOff.ts': WORKFLOW,
      'components/content-types/charter.type.ts': CHARTER,
      'components/workflows/charterSignOff.ts': CHARTER_WORKFLOW,
    })
    const synced = cliLive(here, ['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    // Story 669: its pages are drafts in Main from before a workflow covered them.
    const h = await serveSite(
      here,
      { workspaces: true },
      { asBefore669: true },
      { writesMain: '1123' },
    )
    try {
      const types = new ContentTypeRepository(h.server.db)
      for (const name of [
        'Privacy',
        'Terms',
        'Cookies',
        'Refunds',
        'Returns',
        'Notices',
        'Hours',
        'Leaflets',
        'Openings',
        'Fees',
        'Walks',
        'Charter',
      ]) {
        const type = (await types.byAlias(name === 'Charter' ? 'charter' : 'policy'))?.key
        const made = await h.post(`${V1}/document`, {
          documentType: { id: type },
          template: null,
          parent: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'First' }],
          variants: [{ culture: null, segment: null, name }],
        })
        expect(made.status, await made.clone().text()).toBe(201)
      }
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
      for (const alias of ['signers', 'nothing'])
        await groups.save({
          ...writer,
          key: crypto.randomUUID(),
          alias,
          name: alias,
          sections: [],
        })
      for (const group of ['editor', 'legal', 'signers', 'nothing'])
        await signInAsGroup(h, group, `${group}@example.com`)
      await signInAsGroup(h, 'legal', 'counsel@example.com')
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('sent, listed, refused a change while it waits, and approved: merged', async () => {
    await as('editor@example.com')
    changed('Spring sale', 'Privacy')
    const sent = json<Shown>(send('Spring sale', '--note', 'Ready', '-o', 'json'))
    expect(sent.state).toBe('waiting')
    expect(sent.note).toBe('Ready')
    expect(sent.workflows.map((w) => [w.workflow.name, w.waitingOn])).toEqual([
      ['Policy sign-off', ['legal']],
    ])
    const again = send('Spring sale')
    expect(again.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(again.err).toContain('already waiting for approval')
    const edit = run(
      'content',
      'update',
      '/Privacy',
      '--set',
      'body=Later',
      '--workspace',
      'Spring sale',
    )
    expect(edit.code).not.toBe(0)
    expect(edit.err).toContain("Waiting for approval, so it can't be changed.")

    await as('legal@example.com')
    const listed = json<{ workspaces: Shown[] }>(
      run('approvals', 'list', '--waiting-for-me', '-o', 'json'),
    )
    expect(listed.workspaces.map((w) => w.workspace.name)).toEqual(['Spring sale'])
    expect(run('approvals', 'list').out).toContain(
      'Spring sale  waiting for approval  sent by editor@example.com',
    )
    const approved = run('approvals', 'approve', 'Spring sale')
    expect(approved.code, approved.err).toBe(0)
    expect(approved.out).toContain('Spring sale  approved and published')
    const history = json<{ workspaces: Shown[] }>(
      run('approvals', 'list', '--history', '-o', 'json'),
    )
    expect(history.workspaces.map((w) => [w.workspace.name, w.state])).toEqual([
      ['Spring sale', 'published'],
    ])
  }, 120_000)

  test('held by its sender or an approver, it waits approved, is opened, and is merged by hand (story 787)', async () => {
    type Held = Shown & { heldBy: { name: string } | null; approvedAt: string | null }
    await as('editor@example.com')
    changed('Held', 'Fees')
    expect(send('Held', '--hold').out).toContain('held once approved by editor@example.com')
    await as('legal@example.com')
    const approved = run('approvals', 'approve', 'Held')
    expect(approved.code, approved.err).toBe(0)
    expect(approved.out).toContain('approved since')
    expect(approved.out).not.toContain('published')

    await as('editor@example.com')
    expect(run('workspace', 'list').out).toMatch(/Held .*approved since/)
    const listed = json<{ items: Array<{ name: string; approvedAt?: string | null }> }>(
      run('workspace', 'list', '-o', 'json'),
    )
    expect(listed.items.find((w) => w.name === 'Held')?.approvedAt).toBeTruthy()
    const status = json<{ approvals: { state: string; heldBy: { name: string } } }>(
      run('workspace', 'status', 'Held', '-o', 'json'),
    )
    expect(status.approvals).toMatchObject({
      state: 'approved',
      heldBy: { name: 'editor@example.com' },
    })
    const edit = run('content', 'update', '/Fees', '--set', 'body=Later', '--workspace', 'Held')
    expect(edit.code).not.toBe(0)
    expect(edit.err).toContain("Approved, so it can't be changed.")

    // Opening it asks, and takes its approval away.
    const asks = run('workspace', 'reopen', 'Held', '-o', 'json')
    expect(asks.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    const opened = json<Held>(run('workspace', 'reopen', 'Held', '--yes', '-o', 'json'))
    expect(opened.state).toBe('withdrawn')
    expect(send('Held').code).toBe(0)
    await as('legal@example.com')
    const held = json<Held>(run('approvals', 'approve', 'Held', '--hold', '-o', 'json'))
    expect(held).toMatchObject({ state: 'approved', heldBy: { name: 'legal@example.com' } })

    await as('editor@example.com')
    const merged = run('workspace', 'publish', 'Held', '--yes')
    expect(merged.code, merged.out + merged.err).toBe(0)
    const history = json<{ workspaces: Held[] }>(
      run('approvals', 'list', '--history', '-o', 'json'),
    )
    expect(history.workspaces.find((w) => w.workspace.name === 'Held')?.state).toBe('published')
  }, 180_000)

  test('sent back with a note, and withdrawn by its sender', async () => {
    await as('editor@example.com')
    changed('Terms', 'Terms')
    expect(send('Terms').code).toBe(0)
    await as('legal@example.com')
    const why = run('approvals', 'send-back', 'Terms')
    expect(why.code).toBe(ERROR_KINDS.refused.exitCode)
    const back = json<Shown>(
      run('approvals', 'send-back', 'Terms', '--note', 'Too long', '-o', 'json'),
    )
    expect(back.state).toBe('sent-back')
    expect(back.outcome).toContain('Too long')

    await as('editor@example.com')
    expect(send('Terms').code).toBe(0)
    const withdrawn = run('workspace', 'withdraw', 'Terms')
    expect(withdrawn.code, withdrawn.err).toBe(0)
    expect(withdrawn.out).toContain('Terms  withdrawn')
    const twice = run('workspace', 'withdraw', 'Terms', '-o', 'json')
    expect(twice.code).toBe(ERROR_KINDS.conflict.exitCode)
  }, 120_000)

  test('a workspace a workflow covers is not merged: it is sent for approval', async () => {
    await as('editor@example.com')
    changed('Direct', 'Cookies')
    const text = run(
      'workspace',
      'publish',
      'Direct',
      '--yes',
      '--accept-lossy',
      'publishes-shared-draft',
    )
    // As any merge refused for what stands in its way: conflicts present.
    expect(text.code).toBe(22)
    expect(text.out + text.err).toContain('A workflow covers this workspace: send it for approval.')
    const json = run('workspace', 'publish', 'Direct', '--yes', '-o', 'json')
    expect(json.code).toBe(22)
    expect(json.out + json.err).toContain('A workflow covers this workspace: send it for approval.')
    expect(send('Direct').code).toBe(0)
  }, 120_000)

  test('--dry-run makes the checks sending makes and sends nothing (story 665)', async () => {
    await as('editor@example.com')
    changed('Rehearsal', 'Refunds')
    const text = send('Rehearsal', '--dry-run')
    expect(text.code, text.out + text.err).toBe(0)
    expect(text.out).toContain('Rehearsal  would be sent to Policy sign-off')
    const shown = json<{ workflows: Array<{ workflow: { name: string } }> }>(
      send('Rehearsal', '--dry-run', '-o', 'json'),
    )
    expect(shown.workflows.map((w) => w.workflow.name)).toEqual(['Policy sign-off'])
    // Story 842: what is not accepted is an approver's to accept, and is listed.
    const left = json<{ toAccept: Array<{ kind: string; accepted: unknown }> }>(
      run('workspace', 'send', 'Rehearsal', '--dry-run', '-o', 'json'),
    )
    expect(left.toAccept).toMatchObject([{ kind: 'publishes-shared-draft', accepted: null }])
    const words = run('workspace', 'send', 'Rehearsal', '--dry-run')
    expect(words.out).toContain('For an approver to accept')
    expect(words.out).toContain('Publishing "Refunds" also publishes changes')
    // Nothing was sent: it is sent now.
    expect(send('Rehearsal').code).toBe(0)
  }, 120_000)

  test('is not said to be its sender’s to decide, though they are in the group (story 876)', async () => {
    await as('legal@example.com')
    changed('Own', 'Walks')
    expect(send('Own').code).toBe(0)
    const shown = run('approvals', 'show', 'Own')
    expect(shown.code, shown.err).toBe(0)
    expect(shown.out).toContain('Policy sign-off › Legal (0/1)  waiting')
    expect(shown.out).not.toContain('Yours to decide')
    const refused = run('approvals', 'approve', 'Own')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain('no stage waiting for your decision')
    expect(run('workspace', 'withdraw', 'Own').code).toBe(0)
  }, 120_000)

  test('shown with its items and marked; a rejection refuses approval (story 666)', async () => {
    await as('editor@example.com')
    changed('Marked', 'Returns')
    expect(send('Marked', '--note', 'Ready').code).toBe(0)

    await as('legal@example.com')
    const shown = run('approvals', 'show', 'Marked')
    expect(shown.code, shown.err).toBe(0)
    expect(shown.out).toContain('Marked  waiting for approval  sent by editor@example.com')
    expect(shown.out).toContain('    Ready')
    expect(shown.out).toContain('Policy sign-off › Legal (0/1)  waiting  Yours to decide')
    expect(shown.out).toContain('      Returns  Edited')

    const rejected = json<{
      rejected: number
      groups: Array<{ mine: boolean; items: Array<{ name: string; mark: unknown }> }>
    }>(run('approvals', 'mark', 'Marked', 'Returns', '--reject', '--note', 'Wrong', '-o', 'json'))
    expect(rejected.rejected).toBe(1)
    expect(rejected.groups[0]?.items[0]).toMatchObject({
      name: 'Returns',
      mark: { mark: 'rejected', note: 'Wrong' },
    })
    const refused = run('approvals', 'approve', 'Marked')
    expect(refused.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(refused.err).toContain('1 rejected: the whole workspace goes back')

    const accepted = run('approvals', 'mark', 'Marked', 'Returns', '--accept')
    expect(accepted.code, accepted.err).toBe(0)
    expect(accepted.out).toContain('      Returns  Edited  Accepted')
    const neither = run('approvals', 'mark', 'Marked', 'Returns')
    expect(neither.code).toBe(ERROR_KINDS.usage.exitCode)
    const missing = run('approvals', 'show', 'Nowhere')
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    const approved = run('approvals', 'approve', 'Marked')
    expect(approved.code, approved.err).toBe(0)
  }, 120_000)

  test('workspace status lists each change with its mark, note and whether it changed since (story 667)', async () => {
    await as('editor@example.com')
    changed('Reviewed', 'Notices')
    const second = run(
      'content',
      'update',
      '/Hours',
      '--set',
      'body=Later',
      '--workspace',
      'Reviewed',
    )
    expect(second.code, second.out + second.err).toBe(0)
    expect(run('content', 'bring-back', '/Hours', '--workspace', 'Reviewed').code).toBe(0)
    const before = run('workspace', 'status', 'Reviewed')
    expect(before.code, before.err).toBe(0)
    expect(before.out).not.toContain('Not marked')
    expect(send('Reviewed').code).toBe(0)

    await as('legal@example.com')
    expect(
      run('approvals', 'mark', 'Reviewed', 'Notices', '--reject', '--note', 'Too long').code,
    ).toBe(0)
    expect(run('approvals', 'mark', 'Reviewed', 'Hours', '--accept').code).toBe(0)
    expect(run('approvals', 'send-back', 'Reviewed', '--note', 'Two things').code).toBe(0)

    await as('editor@example.com')
    const back = run('workspace', 'status', 'Reviewed')
    expect(back.code, back.err).toBe(0)
    expect(back.out).toContain('Notices  Rejected (Policy sign-off): Too long')
    expect(back.out).toContain('Hours  Accepted (Policy sign-off)')

    const edited = run(
      'content',
      'update',
      '/Notices',
      '--set',
      'body=Shorter',
      '--workspace',
      'Reviewed',
    )
    expect(edited.code, edited.out + edited.err).toBe(0)
    const status = json<{
      changes: Array<{
        name: string
        mark?: string | null
        note?: string | null
        workflows?: string[]
        changedSince?: boolean
      }>
    }>(run('workspace', 'status', 'Reviewed', '-o', 'json'))
    const notices = status.changes.find((c) => c.name === 'Notices')
    expect(notices).toMatchObject({
      mark: 'rejected',
      note: 'Too long',
      workflows: ['Policy sign-off'],
      changedSince: true,
    })
    expect(status.changes.find((c) => c.name === 'Hours')).toMatchObject({
      mark: 'accepted',
      changedSince: false,
    })
    expect(run('workspace', 'status', 'Reviewed').out).toContain(
      'Notices  Rejected (Policy sign-off): Too long (changed since)',
    )
  }, 120_000)

  test('workspace status shows where its approvals stand: each stage and each mark (story 697)', async () => {
    await as('editor@example.com')
    changed('Standing', 'Openings')
    expect(run('workspace', 'status', 'Standing').out).not.toContain('Approvals')
    expect(send('Standing').code).toBe(0)
    await as('legal@example.com')
    expect(run('approvals', 'mark', 'Standing', 'Openings', '--accept').code).toBe(0)

    await as('editor@example.com')
    const shown = run('workspace', 'status', 'Standing')
    expect(shown.code, shown.err).toBe(0)
    expect(shown.out).toContain('  Approvals  waiting for approval')
    expect(shown.out).toContain('    Policy sign-off  waiting')
    expect(shown.out).toContain('      Legal  waiting  0 of 1 approved')
    expect(shown.out).toMatch(/ {6}Openings {2}Legal accepted by legal@example\.com, \d{4}-/)
    const status = json<{
      approvals: {
        state: string
        workflows: Array<{
          stages: Array<{ alias: string; state: string }>
          items: Array<{ name: string; cells: Array<{ says: string; by: { name: string } }> }>
        }>
      } | null
    }>(run('workspace', 'status', 'Standing', '-o', 'json'))
    expect(status.approvals?.state).toBe('waiting')
    expect(status.approvals?.workflows[0]?.stages).toMatchObject([
      { alias: 'legal', state: 'waiting' },
    ])
    expect(status.approvals?.workflows[0]?.items[0]).toMatchObject({
      name: 'Openings',
      cells: [{ says: 'accepted', by: { name: 'legal@example.com' } }],
    })

    await as('legal@example.com')
    expect(run('approvals', 'send-back', 'Standing', '--note', 'Later').code).toBe(0)
    await as('editor@example.com')
    const back = run('workspace', 'status', 'Standing')
    expect(back.out).toContain('  Approvals  sent back')
    expect(back.out).toContain('      Legal  sent back  legal@example.com, ')
  }, 120_000)

  test('a workspace no workflow covers is merged instead', async () => {
    await as('editor@example.com')
    expect(run('workspace', 'open', 'Empty').code).toBe(0)
    const refused = run('workspace', 'send', 'Empty')
    expect(refused.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(refused.err).toContain('No workflow covers this workspace: publish it instead.')
  }, 120_000)

  test('story 675: an approver talks in it by --workspace, and its threads stay once merged', async () => {
    await as('editor@example.com')
    changed('Talk', 'Hours')
    expect(
      run('content', 'comment', '/Hours', '--text', 'Late opening?', '--workspace', 'Talk').code,
    ).toBe(0)
    await as('legal@example.com')
    expect(run('content', 'comments', '/Hours', '--workspace', 'Talk').code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    await as('editor@example.com')
    expect(send('Talk').code).toBe(0)

    await as('legal@example.com')
    expect(run('content', 'comments', '/Hours', '--workspace', 'Talk').out).toContain(
      'Late opening?',
    )
    const said = run('content', 'comment', '/Hours', '--text', 'Until nine', '--workspace', 'Talk')
    expect(said.code, said.err).toBe(0)
    const approved = run('approvals', 'approve', 'Talk')
    expect(approved.code, approved.err).toBe(0)

    const merged = json<{
      total: number
      threads: Array<{ resolved: unknown; comments: unknown[] }>
    }>(run('content', 'comments', '/Hours', '--published', '-o', 'json'))
    expect(merged.total).toBe(2)
    expect(merged.threads.every((t) => t.resolved !== null)).toBe(true)
    const text = run('content', 'comments', '/Hours', '--published').out
    expect(text).toContain('Talk, published')
    expect(text).toContain('sent by editor@example.com')
    expect(text).toContain('Until nine')

    // Story 714: the page's history names the merge, who merged it and who sent it.
    const listed = run('content', 'history', '/Hours')
    expect(listed.code, listed.err).toBe(0)
    expect(listed.out).toContain(
      'published from Talk by legal@example.com, sent by editor@example.com',
    )
    const history = json<{
      workspaces: Array<{ id: string; name: string; versions: string[] }>
      versions: Array<{ id: string; workspace?: string }>
    }>(run('content', 'history', '/Hours', '-o', 'json'))
    expect(history.workspaces.map((m) => m.name)).toEqual(['Talk'])
    expect(history.versions.filter((v) => v.workspace).map((v) => v.id)).toEqual(
      history.workspaces[0]?.versions as string[],
    )
  }, 120_000)

  test('whoever a workflow names finds and decides it, whatever their group holds (story 854)', async () => {
    await as('editor@example.com')
    changed('Charter run', 'Charter')
    expect(send('Charter run').code).toBe(0)

    await as('nothing@example.com')
    expect(run('approvals', 'list').out).not.toContain('Charter run')
    expect(run('inbox', '--show', 'everything').out).not.toContain('Charter run')
    expect(run('approvals', 'approve', 'Charter run').code).toBe(ERROR_KINDS.refused.exitCode)
    // Legal has Site and approves elsewhere: this one is not theirs to see.
    await as('legal@example.com')
    expect(run('approvals', 'list').out).not.toContain('Charter run')

    await as('signers@example.com')
    expect(run('approvals', 'list').out).toContain('Charter run')
    expect(run('inbox').out).toContain('Charter run')
    const approved = run('approvals', 'approve', 'Charter run')
    expect(approved.code, approved.out + approved.err).toBe(0)
  }, 120_000)

  test('story 676: approvals withdraw takes a workspace, never a page (story 692)', async () => {
    await as('editor@example.com')
    changed('Leaflet run', 'Leaflets')
    expect(send('Leaflet run').code).toBe(0)
    const page = run('approvals', 'withdraw', '/Leaflets')
    expect(page.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(page.err).toContain('No workspace called "/Leaflets" is waiting for approval.')
    const withdrawn = json<Shown>(run('approvals', 'withdraw', 'Leaflet run', '-o', 'json'))
    expect(withdrawn.state).toBe('withdrawn')
    expect(run('approvals', 'withdraw', 'Leaflet run').code).toBe(ERROR_KINDS.not_found.exitCode)
  }, 120_000)

  test('story 676: workflows check names each stage nobody could approve', async () => {
    await as(ADMIN.username)
    const fine = cliLive(here, ['workflows', 'check'])
    expect(fine.code, fine.out + fine.err).toBe(0)
    expect(fine.out).toContain('every stage has someone who could approve it')
    const file = join(here.dir, 'components', 'workflows', 'boardReview.ts')
    writeFiles(here.dir, {
      'components/workflows/boardReview.ts': `import { workflow } from '@crombolo/crombolo/schema'

export const boardReview = workflow({
  name: 'Board review',
  appliesTo: { contentTypes: [] },
  stages: [{ alias: 'board', name: 'Board', approvers: ['board'] }],
})
`,
    })
    try {
      const found = cliLive(here, ['workflows', 'check'])
      expect(found.code).toBe(OUTCOMES.problems_found.code)
      expect(found.out).toContain(
        '"Board review": Nobody can approve "Board": "board" is not a group here.',
      )
      const shown = JSON.parse(cliLive(here, ['workflows', 'check', '-o', 'json']).out) as {
        stages: Array<{ workflow: string; stage: string; waiting: number }>
      }
      expect(shown.stages).toEqual([
        expect.objectContaining({ workflow: 'Board review', stage: 'board', waiting: 0 }),
      ])
    } finally {
      rmSync(file, { force: true })
    }
  }, 120_000)
})
