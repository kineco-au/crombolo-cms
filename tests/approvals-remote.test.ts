/**
 * Story 240: page approvals over the remote protocol, as the command line reaches them: the
 * requests listed with names, a page sent for approval, approved stage by stage, sent back
 * and withdrawn, under the Approvals section's rules; a token sends and withdraws its own,
 * and never decides; a held push's decision keeps its comment.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { CliTokens } from '@crombolo/auth'
import { CliTokenPermissions } from '@crombolo/core'
import { ContentTypeRepository, UserGroupRepository, UserRepository } from '@crombolo/data'
import { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const POLICY = `import { pageType } from '@crombolo/crombolo/schema'

export const policy = pageType({ name: 'Policy', allowAtRoot: true })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'
import { brand } from '../../groups/brand.ts'
import { legal } from '../../groups/legal.ts'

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
    { alias: 'legal', name: 'Legal', approvers: [legal], next: ['brand'], sendBack: 'editor' },
    { alias: 'brand', name: 'Brand', approvers: [brand], next: [], sendBack: 'legal' },
  ],
})
`

/** A group the workflow names, outside `schema/user-groups/`: the test makes it. */
const GROUP = (alias: string) => `import { userGroup } from '@crombolo/crombolo/schema'

export const ${alias} = userGroup({ name: '${alias}', sections: ['content'] })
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
  page: { key: string; name: string }
  state: string
  waitingOn: string[]
  sentBy: { key: string; name: string }
  stages: Array<{ alias: string; name: string; state: string }>
  history: Array<{ kind: string; by: { name: string } | null; comment: string | null }>
}

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'approvals-remote-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/policySignOff.ts': WORKFLOW,
    'groups/legal.ts': GROUP('legal'),
    'groups/brand.ts': GROUP('brand'),
  })
  const admin = await signedInServer({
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
        sections: [...writer.sections, 'workflow'],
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
  const act = (by: Harness, key: string, verb: string, body: unknown = {}) =>
    remote(by, 'POST', `approvals/pages/${key}/${verb}`, body)
  return { admin, people, page, remote, act }
}

describe(`page approvals over the remote protocol (${dialectUnderTest}, story 240)`, () => {
  test('sent, listed with names, approved stage by stage, and published', async () => {
    const s = await site()
    const discovery = (await (
      await s.admin.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('approval-requests')
    const key = await s.page('Privacy')
    const sent = await s.act(s.people.writer, key, 'send', { comment: 'Ready' })
    expect(sent.status, await sent.clone().text()).toBe(201)
    expect(((await sent.json()) as Shown).waitingOn).toEqual(['legal'])

    const listed = (await (
      await s.remote(s.people.legal, 'GET', 'approvals?mine=true')
    ).json()) as {
      items: Shown[]
    }
    expect(listed.items.map((r) => [r.page.name, r.waitingOn, r.stages[0]?.name])).toEqual([
      ['Privacy', ['legal'], 'Legal'],
    ])
    expect(listed.items[0]?.sentBy.name).not.toBe(listed.items[0]?.sentBy.key)
    const none = (await (await s.remote(s.people.brand, 'GET', 'approvals?mine=true')).json()) as {
      items: Shown[]
    }
    expect(none.items).toEqual([])

    // By path as well as by key.
    expect((await s.act(s.people.legal, encodeURIComponent('/privacy'), 'approve')).status).toBe(
      200,
    )
    const done = await s.act(s.people.brand, key, 'approve', { comment: 'On brand' })
    expect(done.status, await done.clone().text()).toBe(200)
    const page = await s.admin.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)
    expect(page.variants[0]?.state).toBe('Published')
    const history = (await (
      await s.remote(s.people.admin, 'GET', 'approvals?history=true')
    ).json()) as { items: Shown[] }
    expect(history.items[0]?.history.map((h) => h.kind)).toContain('approved')
    expect(history.items[0]?.history.find((h) => h.comment === 'On brand')?.by?.name).toBeTruthy()
  }, 30_000)

  test("the section's rules: a stage that isn't yours, a reason to send back, and withdrawing", async () => {
    const s = await site()
    const key = await s.page('Terms')
    expect((await s.act(s.people.writer, key, 'send')).status).toBe(201)
    const notYours = await s.act(s.people.brand, key, 'approve')
    expect(notYours.status).toBe(403)
    expect(((await notYours.json()) as { code: string }).code).toBe('forbidden')
    const noReason = await s.act(s.people.legal, key, 'send-back')
    expect(noReason.status).toBe(400)
    expect(((await noReason.json()) as { title: string }).title).toContain('Say why')
    const back = await s.act(s.people.legal, key, 'send-back', { comment: 'Missing a clause' })
    expect(back.status).toBe(200)
    expect(((await back.json()) as Shown).state).toBe('sent-back')
    const nothing = await s.act(s.people.legal, key, 'approve')
    expect(nothing.status).toBe(404)
    expect(((await nothing.json()) as { code: string }).code).toBe('not-waiting')

    expect((await s.act(s.people.writer, key, 'send')).status).toBe(201)
    expect((await s.act(s.people.legal, key, 'withdraw')).status).toBe(403)
    const withdrawn = await s.act(s.people.writer, key, 'withdraw')
    expect(withdrawn.status).toBe(200)
    expect(((await withdrawn.json()) as Shown).state).toBe('withdrawn')
  }, 30_000)

  test('a command-line token sends and withdraws its own, and never decides', async () => {
    const s = await site()
    const token = async (by: Harness) => {
      const me = await by.json<{ id: string }>(`${V1}/user/current`)
      const user = await new UserRepository(s.admin.server.db).byKey(me.id)
      const made = await new CliTokens(s.admin.server.db, { enabled: true, maxDays: 90 }).issue(
        user?.id as number,
        'script',
      )
      if (!made.ok) throw new Error(made.message)
      return made.token
    }
    const bearer = (t: string) => ({ authorization: `Bearer ${t}` })
    const writer = await token(s.people.writer)
    const legal = await token(s.people.legal)
    const key = await s.page('Cookies')
    const sent = await s.remote(
      s.people.writer,
      'POST',
      `approvals/pages/${key}/send`,
      {},
      bearer(writer),
    )
    expect(sent.status, await sent.clone().text()).toBe(201)
    for (const verb of ['approve', 'send-back']) {
      const refused = await s.remote(
        s.people.legal,
        'POST',
        `approvals/pages/${key}/${verb}`,
        { comment: 'x' },
        bearer(legal),
      )
      expect(refused.status).toBe(403)
      expect(((await refused.json()) as { title: string }).title).toContain('command-line token')
    }
    // An administrator's token withdraws only what its own person sent.
    const adminToken = await token(s.admin)
    const notOwn = await s.remote(
      s.admin,
      'POST',
      `approvals/pages/${key}/withdraw`,
      {},
      bearer(adminToken),
    )
    expect(notOwn.status).toBe(403)
    const own = await s.remote(
      s.people.writer,
      'POST',
      `approvals/pages/${key}/withdraw`,
      {},
      bearer(writer),
    )
    expect(own.status).toBe(200)
  }, 30_000)

  test('nobody signed in reads approvals', async () => {
    const s = await site()
    const anonymous = await s.remote(s.admin, 'GET', 'approvals', undefined, {})
    expect(anonymous.status).toBe(401)
  })
})
