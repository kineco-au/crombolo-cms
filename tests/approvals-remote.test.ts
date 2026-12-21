/**
 * Story 240: approvals over the remote protocol, as the command line reaches them: the
 * workspaces waiting listed with names, and a command-line token never deciding one. Since
 * story 692 a page is sent only in a workspace; `workspace-requests.test.ts` decides them.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokens } from '@crombolo/auth'
import { CliTokenPermissions } from '@crombolo/core'
import { ContentTypeRepository, UserGroupRepository, UserRepository } from '@crombolo/data'
import { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

interface Shown {
  key: string
  workspace: { key: string; name: string }
  state: string
  sentBy: { key: string; name: string }
  workflows: Array<{ waitingOn: string[]; stages: Array<{ alias: string; name: string }> }>
}

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'approvals-remote-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/policySignOff.ts': WORKFLOW,
  })
  const admin = await signedInServer({
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    server: { asBefore669: true },
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(admin)
  const groups = new UserGroupRepository(admin.server.db)
  // Command-line tokens, for the test of what a script may do.
  for (const alias of ['writer', 'admin']) {
    const group = (await groups.byAlias(alias)) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    await groups.save({
      ...group,
      permissions: [...new Set([...group.permissions, CliTokenPermissions.Create])],
    })
  }
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  for (const alias of ['legal', 'brand'])
    expect(
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias,
        name: alias,
        sections: [...writer.sections, 'approvals'],
      }),
    ).toBe('saved')
  const people = {
    admin,
    writer: await signInAsGroup(admin, 'writer'),
    legal: await signInAsGroup(admin, 'legal'),
    brand: await signInAsGroup(admin, 'brand'),
  }
  open.push(people.writer, people.legal, people.brand)
  const typeKey = (await new ContentTypeRepository(admin.server.db).byAlias('policy'))
    ?.key as string
  const page = async (name: string) => {
    const created = await people.writer.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const remote = (
    by: Harness,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = { cookie: by.cookie() },
  ) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  /** The page published in a workspace named as it is, sent for approval by the writer. */
  const send = async (name: string) => {
    const key = await page(name)
    const made = await people.writer.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const space = ((await made.json()) as { key: string }).key
    const published = await people.writer.call(`${V1}/document/${key}/publish`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': space },
      body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
    })
    expect(published.status, await published.clone().text()).toBe(200)
    const sent = await people.writer.post(`${BACKOFFICE}/crombolo/api/workspaces/${space}/send`, {
      accept: (
        await people.writer.json<{ findings: Array<{ id: string }> }>(
          `${BACKOFFICE}/crombolo/api/workspaces/${space}/merge`,
        )
      ).findings.map((f) => f.id),
    })
    expect(sent.status, await sent.clone().text()).toBe(201)
    return space
  }
  const act = (by: Harness, space: string, verb: string, body: unknown = {}) =>
    remote(by, 'POST', `approvals/workspaces/${space}/${verb}`, body)
  return { admin, people, page, send, remote, act }
}

describe(`approvals over the remote protocol (${dialectUnderTest}, story 240)`, () => {
  test('the workspaces waiting are listed with names, and no page of its own', async () => {
    const s = await site()
    const discovery = (await (
      await s.admin.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('approval-requests')
    await s.send('Privacy')
    const listed = (await (
      await s.remote(s.people.legal, 'GET', 'approvals?mine=true')
    ).json()) as { total: number; workspaces: Shown[]; items?: unknown }
    expect(listed.items).toBeUndefined()
    expect(listed.total).toBe(1)
    expect(
      listed.workspaces.map((r) => [r.workspace.name, r.workflows[0]?.stages[0]?.name]),
    ).toEqual([['Privacy', 'Legal']])
    expect(listed.workspaces[0]?.sentBy.name).not.toBe(listed.workspaces[0]?.sentBy.key)
    const none = (await (await s.remote(s.people.brand, 'GET', 'approvals?mine=true')).json()) as {
      workspaces: Shown[]
    }
    expect(none.workspaces).toEqual([])
  }, 30_000)

  test('a command-line token never decides a workspace', async () => {
    const s = await site()
    const me = await s.people.legal.json<{ id: string }>(`${V1}/user/current`)
    const user = await new UserRepository(s.admin.server.db).byKey(me.id)
    const made = await new CliTokens(s.admin.server.db, { enabled: true, maxDays: 90 }).issue(
      user?.id as number,
      'script',
    )
    if (!made.ok) throw new Error(made.message)
    const space = await s.send('Cookies')
    for (const verb of ['approve', 'send-back']) {
      const refused = await s.remote(
        s.people.legal,
        'POST',
        `approvals/workspaces/${space}/${verb}`,
        { note: 'x' },
        { authorization: `Bearer ${made.token}` },
      )
      expect(refused.status).toBe(403)
      expect(((await refused.json()) as { title: string }).title).toContain('command-line token')
    }
    expect((await s.act(s.people.legal, space, 'approve')).status).toBe(200)
  }, 30_000)

  test('nobody signed in reads approvals', async () => {
    const s = await site()
    const anonymous = await s.remote(s.admin, 'GET', 'approvals', undefined, {})
    expect(anonymous.status).toBe(401)
  })
})
