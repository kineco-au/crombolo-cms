/**
 * Story 229: a workflow stage nobody could approve says so. Only enabled people count, not
 * service accounts and not the sender where the workflow refuses self-approval; sending
 * through such a stage is refused naming it; a page already waiting there says so, the
 * Content status check names it, and administrators are told once.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { approvalsNeeded } from '@crombolo/core'
import {
  ApprovalRepository,
  ContentTypeRepository,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import type { EmailMessage, EmailPort } from '@crombolo/server'
import { approversIn } from '../packages/server/src/approvals.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api/approvals`

const POLICY = `import { pageType } from '@crombolo/crombolo/schema'

export const policy = pageType({ name: 'Policy', allowAtRoot: true })
`

/**
 * A workflow whose one stage the group `approver` approves, by alias. The site has no file
 * for it, so does not create it: the test does, or not.
 */
const WORKFLOW = (
  approver: string,
  self = 'refused',
) => `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { branches: [], contentTypes: [policy] },
  publishersMaySkip: false,
  onEdit: 'withdraw',
  selfApproval: '${self}',
  comments: 'optional',
  unpublish: false,
  onChange: 'restart',
  stages: [{ alias: 'legal', name: 'Legal review', approvers: ['${approver}'], required: 'all' }],
})
`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

function capturing(): EmailPort & { sent: EmailMessage[] } {
  const sent: EmailMessage[] = []
  return {
    sent,
    description: 'test',
    provider: 'custom',
    async send(message) {
      sent.push(message)
      return { ok: true, id: 'x' }
    },
  }
}

async function site(workflow: string, config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'approvals-nobody-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/signOff.ts': workflow,
  })
  const email = capturing()
  const admin = await signedInServer({
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    server: { asBefore669: true },
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      email,
      ...config,
    },
  })
  open.push(admin)
  const groups = new UserGroupRepository(admin.server.db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  expect(
    await groups.save({
      ...writer,
      key: crypto.randomUUID(),
      alias: 'legal',
      name: 'Legal',
      sections: [...writer.sections, 'approvals'],
    }),
  ).toBe('saved')
  const typeKey = (await new ContentTypeRepository(admin.server.db).byAlias('policy'))
    ?.key as string
  const page = async (by: Harness, name = 'Privacy') => {
    const created = await by.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const send = (by: Harness, key: string) =>
    by.post(`${API}/page/${key}/send`, { action: 'publish' })
  return { admin, email, page, send }
}

describe(`a stage nobody can approve (${dialectUnderTest})`, () => {
  test('sending is refused naming the stage and its groups, a group not there included', async () => {
    const empty = await site(WORKFLOW('legal'))
    const writer = await signInAsGroup(empty.admin, 'writer')
    open.push(writer)
    const refused = await empty.send(writer, await empty.page(writer))
    expect(refused.status).toBe(409)
    const said = JSON.stringify(await refused.json())
    expect(said).toContain(
      'Nobody can approve \\"Legal review\\": Legal has nobody who can approve',
    )
    expect(said).toContain('Ask an administrator to add someone who can approve to Legal')

    const missing = await site(WORKFLOW('compliance'))
    const other = await signInAsGroup(missing.admin, 'writer')
    open.push(other)
    const gone = await missing.send(other, await missing.page(other))
    expect(gone.status).toBe(409)
    expect(JSON.stringify(await gone.json())).toContain('\\"compliance\\" is not a group here')
  })

  test('where groups are defined outside, the status check names each one not here (story 552)', async () => {
    const status = async (h: Harness) => {
      const ran = await h.post(`${V1}/health-check-group/Content/check`, {})
      expect(ran.status).toBe(200)
      return JSON.stringify(await ran.json())
    }
    const managed = await site(WORKFLOW('compliance'), {
      groups: { managedBy: ['crombolo-back-office-directory'] },
    })
    const said = await status(managed.admin)
    expect(said).toContain('Group compliance: missing in this site')
    expect(said).not.toContain('Group legal')
    const writer = await signInAsGroup(managed.admin, 'writer')
    open.push(writer)
    const refused = await managed.send(writer, await managed.page(writer))
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).toContain('\\"compliance\\" is not a group here')

    const own = await site(WORKFLOW('compliance'))
    expect(await status(own.admin)).not.toContain('missing in this site')
  })

  test('only enabled people count, never the sender where self-approval is refused', async () => {
    const { admin, page, send } = await site(WORKFLOW('legal'))
    const db = admin.server.db
    const legal = await signInAsGroup(admin, 'legal')
    open.push(legal)
    // The sole member of Legal sends their own page: nobody else could approve it.
    const own = await send(legal, await page(legal))
    expect(own.status).toBe(409)

    const users = new UserRepository(db)
    const member = (await users.byEmail('legal@example.com'))?.key as string
    expect(await approversIn(db, ['legal'])).toBe(1)
    await users.setApproved([member], false)
    expect(await approversIn(db, ['legal'])).toBe(0)
    await users.setApproved([member], true)
    // A service account in the group counts for nothing.
    const groupKey = (await new UserGroupRepository(db).byAlias('legal'))?.key as string
    await users.create({
      key: crypto.randomUUID(),
      name: 'Robot',
      userName: 'robot',
      email: '',
      kind: 'Api',
      groupKeys: [groupKey],
      languageIsoCode: null,
    })
    expect(await approversIn(db, ['legal'])).toBe(1)
    // The same count sets what "all" needs: a disabled member holds nothing up.
    expect(approvalsNeeded('all', await approversIn(db, ['legal']))).toBe(1)
  })

  test('a page waiting there says so, the status check names it, and administrators are told once', async () => {
    const { admin, email, page, send } = await site(WORKFLOW('legal'))
    const db = admin.server.db
    const writer = await signInAsGroup(admin, 'writer')
    const legal = await signInAsGroup(admin, 'legal')
    open.push(writer, legal)
    const key = await page(writer)
    const sent = await send(writer, key)
    expect(sent.status, await sent.clone().text()).toBe(200)
    const view = (await sent.json()) as { key: string; stages: Array<{ nobody?: string }> }
    expect(view.stages[0]?.nobody).toBeUndefined()

    // Its only approver leaves the group.
    const users = new UserRepository(db)
    const member = (await users.byEmail('legal@example.com')) as NonNullable<
      Awaited<ReturnType<typeof users.byEmail>>
    >
    await users.update(member.key, {
      name: member.name,
      userName: member.userName,
      email: member.email,
      languageIsoCode: member.languageIsoCode,
      groupKeys: [],
    })
    const now = (
      await admin.json<{ request: { stages: Array<{ nobody?: string }> } }>(`${API}/page/${key}`)
    ).request
    expect(now.stages[0]?.nobody).toBe(
      'Nobody can approve "Legal review": Legal has nobody who can approve.',
    )

    const ran = await admin.post(`${V1}/health-check-group/Content/check`, {})
    expect(ran.status).toBe(200)
    const results = JSON.stringify(await ran.json())
    expect(results).toContain('Legal has nobody who can approve')
    expect(results).toContain('1 page(s) wait there')

    // The schedules job looks for stalled requests too.
    await admin.server.jobs.runScheduledPublishing(new Date())
    const told = () => email.sent.filter((m) => m.subject.startsWith('Nobody can approve'))
    expect(told()).toHaveLength(1)
    expect(told()[0]?.to.map((t) => t.email)).toContain('admin@crombolo.local')
    await admin.server.jobs.runScheduledPublishing(new Date())
    expect(told()).toHaveLength(1)
    const history = await new ApprovalRepository(db).history(
      (await new ApprovalRepository(db).openFor(key))?.id as number,
    )
    expect(history.some((h) => h.kind === 'stalled')).toBe(true)
  })
})
