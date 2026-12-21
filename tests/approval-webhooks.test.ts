/**
 * Story 441: a webhook may be narrowed to some workflows, as to some page types. Each step's
 * event, facts only, is `approvals-per-workspace.test.ts`'s since story 692 sends a page only
 * in a workspace.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { readWebhookFile } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const KEY = 'a-secret-key-that-is-long-enough-to-use-0123'

const POLICY = `import { pageType } from '@crombolo/crombolo/schema'

export const policy = pageType({ name: 'Policy', allowAtRoot: true })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { branches: [], contentTypes: [policy] },
  publishersMaySkip: false,
  onEdit: 'withdraw',
  selfApproval: 'refused',
  comments: 'optional',
  unpublish: false,
  onChange: 'restart',
  stages: [{ alias: 'legal', name: 'Legal review', approvers: ['legal'] }],
})
`

const open: Harness[] = []
const dirs: string[] = []
const listeners: Array<{ stop(force?: boolean): void }> = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (listeners.length > 0) listeners.pop()?.stop(true)
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

function receiver() {
  const received: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      received.push({
        headers: Object.fromEntries(request.headers),
        body: (await request.json()) as Record<string, unknown>,
      })
      return new Response('thanks')
    },
  })
  listeners.push(server)
  return { url: `${server.url}hook`, received }
}

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'approval-webhooks-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/signOff.ts': WORKFLOW,
  })
  const admin = await signedInServer({
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    server: { asBefore669: true },
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      secretKey: KEY,
      webhooks: { headerVariables: [] },
      allowPrivateAddresses: true,
    },
  })
  open.push(admin)
  const groups = new UserGroupRepository(admin.server.db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  await groups.save({
    ...writer,
    key: crypto.randomUUID(),
    alias: 'legal',
    name: 'Legal',
    sections: [...writer.sections, 'approvals'],
  })
  const editor = await signInAsGroup(admin, 'writer')
  const legal = await signInAsGroup(admin, 'legal')
  open.push(editor, legal)
  const typeKey = (await new ContentTypeRepository(admin.server.db).byAlias('policy'))
    ?.key as string
  const page = async () => {
    const created = await editor.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Privacy' }],
    })
    expect(created.status).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const hook = async (url: string, extra: Record<string, unknown> = {}) => {
    const made = await admin.post(`${V1}/webhook`, {
      enabled: true,
      contentTypeKeys: [],
      headers: {},
      url,
      events: [
        'Crombolo.ApprovalSent',
        'Crombolo.ApprovalStageReached',
        'Crombolo.ApprovalApproved',
        'Crombolo.ApprovalFinished',
        'Crombolo.ApprovalWithdrawn',
      ],
      ...extra,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const deliver = async () => {
    await Bun.sleep(20)
    await admin.server.jobs.runWebhooks()
  }
  return { admin, editor, legal, page, hook, deliver, typeKey }
}

describe(`approval webhooks (${dialectUnderTest})`, () => {
  test('narrowed to a workflow, or a page type, it hears only those', async () => {
    const other = receiver()
    const mine = receiver()
    const typed = receiver()
    const { admin, editor, page, hook, deliver, typeKey } = await site()
    const otherHook = await hook(other.url)
    await hook(mine.url)
    await hook(typed.url, { contentTypeKeys: [crypto.randomUUID()] })
    const narrowed = await admin.call(
      `${BACKOFFICE}/crombolo/api/webhooks/${otherHook}/workflows`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ workflows: ['some-other-workflow'] }),
      },
    )
    expect(narrowed.status).toBe(400)
    // An empty list hears every workflow; one naming another workflow hears none of these.
    await admin.server.db.q
      .updateTable('webhook')
      .set({ workflows: JSON.stringify(['some-other-workflow']) })
      .where('key', '=', otherHook)
      .execute()
    const shown = await admin.json<{ chosen: string[]; available: Array<{ alias: string }> }>(
      `${BACKOFFICE}/crombolo/api/webhooks/${otherHook}/workflows`,
    )
    expect(shown.available.map((w) => w.alias)).toEqual(['signOff'])
    const key = await page()
    const space = (
      (await (await editor.post(WORKSPACES, { name: 'Privacy' })).json()) as {
        key: string
      }
    ).key
    const published = await editor.call(`${V1}/document/${key}/publish`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': space },
      body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
    })
    expect(published.status, await published.clone().text()).toBe(200)
    expect(
      (
        await editor.post(`${WORKSPACES}/${space}/send`, {
          accept: (
            await editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${space}/merge`)
          ).findings.map((f) => f.id),
        })
      ).status,
    ).toBe(201)
    await deliver()
    expect(other.received).toEqual([])
    expect(typed.received).toEqual([])
    expect(mine.received.length).toBeGreaterThan(0)
    void typeKey
  })

  test('a webhook file names its workflows', () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'approval-webhooks-file-'))
    dirs.push(dir)
    writeFiles(dir, {
      'tickets.ts': `import { webhook } from '@crombolo/crombolo/schema'

export const tickets = webhook({
  url: 'https://tickets.example/hook',
  events: ['Crombolo.ApprovalSent'],
  workflows: ['signOff'],
})
`,
    })
    const read = readWebhookFile(dir, 'tickets.ts')
    expect(read.problems).toEqual([])
    expect(read.webhook?.workflows).toEqual(['signOff'])
  })
})
