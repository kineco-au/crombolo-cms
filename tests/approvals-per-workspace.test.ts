/**
 * Story 676: what approvals carried over when requests became a workspace's. Approval webhooks
 * fire per workspace request, naming the workspace, its workflows and its pages; a locked site
 * takes a change a workflow let through where it was made, and the change carries which
 * workflows did; a stage nobody can approve is refused as a workspace is sent and named by
 * `crombolo workflows check`; the approvals commands take a workspace wherever they took a page.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ChangeRepository, ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH, subscribersFor, webhookPayload } from '@crombolo/server'
import { readChangeBundle } from '@crombolo/transfer'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const KEY = 'a-secret-key-that-is-long-enough-to-use-0123'

const type = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const workflow = (alias: string, name: string, typeAlias: string, group: string, skip = false) =>
  `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  publishersMaySkip: ${skip},
  stages: [{ alias: '${group}', name: '${name} stage', approvers: ['${group}'], sendBack: 'editor' }],
})
`

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/policy.type.ts': type('policy', 'Policy'),
  'components/content-types/policy.tsx': 'export default () => <main />\n',
  'components/content-types/notice.type.ts': type('notice', 'Notice'),
  'components/content-types/notice.tsx': 'export default () => <main />\n',
  'components/workflows/legalReview.ts': workflow('legalReview', 'Legal', 'policy', 'legal'),
  'components/workflows/brandReview.ts': workflow('brandReview', 'Brand', 'notice', 'brand', true),
  // Nobody is in the group its one stage names.
  'components/content-types/leaflet.type.ts': type('leaflet', 'Leaflet'),
  'components/content-types/leaflet.tsx': 'export default () => <main />\n',
  'components/workflows/boardReview.ts': workflow('boardReview', 'Board', 'leaflet', 'board'),
}

const EVENTS = [
  'Crombolo.ApprovalSent',
  'Crombolo.ApprovalStageReached',
  'Crombolo.ApprovalApproved',
  'Crombolo.ApprovalSentBack',
  'Crombolo.ApprovalWithdrawn',
  'Crombolo.ApprovalFinished',
  'Crombolo.ApprovalSkipped',
  'Crombolo.MergedWithoutApproval',
]

interface Said {
  event: string
  body: {
    Id: string
    Approval: {
      Request: string
      Workspace: { Key: string; Name: string }
      Workflows: Array<{ Alias: string; Name: string }>
      Pages: Array<{ Key: string; Name: string }>
      Workflow?: { Alias: string; Name: string }
      Stage?: { Alias: string; Name: string; Groups: string[] }
      By?: { Key: string; Name: string }
      At: string
      PublishAt?: string
      Outcome?: string
      Page?: unknown
    }
  }
}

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
  const received: Said[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      received.push({
        event: request.headers.get('webhook-event') ?? '',
        body: (await request.json()) as Said['body'],
      })
      return new Response('thanks')
    },
  })
  listeners.push(server)
  return { url: `${server.url}hook`, received }
}

async function site(options: { locked?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'approvals-per-workspace-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const admin = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      secretKey: KEY,
      webhooks: { headerVariables: [] },
      allowPrivateAddresses: true,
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
  if (options.locked) admin.server.config.contentEditing = 'locked'
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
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
    editor: await signInAsGroup(admin, 'editor'),
    legal: await signInAsGroup(admin, 'legal'),
    brand: await signInAsGroup(admin, 'brand'),
  }
  open.push(people.editor, people.legal, people.brand)
  const types = new ContentTypeRepository(db)
  const typeKey = async (alias: string) => (await types.byAlias(alias))?.key as string
  const call = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  /** The editor's workspace, with a new page of each type made and published in it. */
  const workspace = async (name: string, pages: Array<[string, string]>) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    const keys: string[] = []
    for (const [alias, page] of pages) {
      const done = await ok(
        await call(
          people.editor,
          'POST',
          `${V1}/document`,
          {
            documentType: { id: await typeKey(alias) },
            template: null,
            parent: null,
            values: [{ alias: 'body', culture: null, segment: null, value: `${page} text` }],
            variants: [{ culture: null, segment: null, name: page }],
          },
          key,
        ),
        201,
      )
      const pageKey = done.headers.get('umb-generated-resource') as string
      await ok(
        await call(
          people.editor,
          'PUT',
          `${V1}/document/${pageKey}/publish`,
          { publishSchedules: [{ culture: null }] },
          key,
        ),
      )
      keys.push(pageKey)
    }
    return { key, pages: keys }
  }
  const findings = async (key: string) =>
    (
      await people.editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/merge`)
    ).findings.map((f) => f.id)
  const send = async (key: string, body: Record<string, unknown> = {}) =>
    ok(
      await call(people.editor, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: await findings(key),
        ...body,
      }),
      201,
    )
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const decide = (by: Harness, ref: string, verb: string, body: unknown = {}) =>
    remote(by, 'POST', `approvals/workspaces/${encodeURIComponent(ref)}/${verb}`, body)
  const hook = async (url: string, narrowed: { types?: string[]; workflows?: string[] } = {}) => {
    const made = await admin.post(`${V1}/webhook`, {
      enabled: true,
      contentTypeKeys: narrowed.types ?? [],
      headers: {},
      url,
      events: EVENTS,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    if (narrowed.workflows)
      await ok(
        await call(admin, 'PUT', `${BACKOFFICE}/crombolo/api/webhooks/${key}/workflows`, {
          workflows: narrowed.workflows,
        }),
      )
    return key
  }
  const deliver = async () => {
    await Bun.sleep(20)
    await admin.server.jobs.runWebhooks()
  }
  return {
    admin,
    db,
    people,
    call,
    ok,
    typeKey,
    workspace,
    send,
    remote,
    decide,
    hook,
    deliver,
  }
}

type Site = Awaited<ReturnType<typeof site>>

describe(`approval webhooks fire per workspace request (${dialectUnderTest}, story 676)`, () => {
  test('sent, each stage reached, approved and merged: each names the workspace, its workflows and its pages', async () => {
    const heard = receiver()
    const s = await site()
    await s.hook(heard.url)
    const { key, pages } = await s.workspace('Spring sale', [
      ['policy', 'Privacy'],
      ['notice', 'Banner'],
    ])
    await s.send(key, { note: 'between us: the banner is not final' })
    await s.ok(
      await s.decide(s.people.legal, 'Spring sale', 'approve', { note: 'fine, privately' }),
    )
    await s.ok(await s.decide(s.people.brand, 'Spring sale', 'approve'))
    await s.deliver()

    const said = heard.received
    expect(said.map((r) => r.event)).toEqual([
      'Crombolo.ApprovalSent',
      'Crombolo.ApprovalStageReached',
      'Crombolo.ApprovalStageReached',
      'Crombolo.ApprovalApproved',
      'Crombolo.ApprovalApproved',
      'Crombolo.ApprovalFinished',
    ])
    const request = said[0]?.body.Id as string
    for (const { body } of said) {
      expect(body.Id).toBe(request)
      expect(body.Approval.Request).toBe(request)
      expect(body.Approval.Workspace).toEqual({ Key: key, Name: 'Spring sale' })
      expect(body.Approval.Workflows.map((w) => w.Name).sort()).toEqual(['Brand', 'Legal'])
      expect(body.Approval.Pages.map((p) => `${p.Key} ${p.Name}`).sort()).toEqual(
        [`${pages[0]} Privacy`, `${pages[1]} Banner`].sort(),
      )
      // Nothing of a page's request: a workspace's events are its own.
      expect(body.Approval.Page).toBeUndefined()
    }
    expect(said[0]?.body.Approval.By?.Name).toBe('editor@example.com')
    expect(
      said
        .filter((r) => r.event === 'Crombolo.ApprovalStageReached')
        .map((r) => [r.body.Approval.Workflow?.Name, r.body.Approval.Stage?.Groups])
        .sort(),
    ).toEqual([
      ['Brand', ['brand']],
      ['Legal', ['legal']],
    ])
    expect(
      said
        .filter((r) => r.event === 'Crombolo.ApprovalApproved')
        .map((r) => [r.body.Approval.Workflow?.Name, r.body.Approval.Stage?.Alias]),
    ).toEqual([
      ['Legal', 'legal'],
      ['Brand', 'brand'],
    ])
    expect(said.at(-1)?.body.Approval.Outcome).toBe('merged')
    expect(JSON.stringify(said)).not.toContain('between us')
    expect(JSON.stringify(said)).not.toContain('privately')
    // No page's event is raised for a workspace's request.
    const kinds = (
      await s.db.q
        .selectFrom('content_event')
        .select('facts')
        .where('kind', 'like', 'approval:%')
        .execute()
    ).map((e) => JSON.parse(String(e.facts)).webhook)
    expect(kinds.every((w) => w.workspaceApproval && !w.approval)).toBe(true)
  })

  test('sent back through a workflow, then sent again and withdrawn', async () => {
    const heard = receiver()
    const s = await site()
    await s.hook(heard.url)
    const { key } = await s.workspace('Recall', [['policy', 'Terms']])
    await s.send(key)
    await s.ok(await s.decide(s.people.legal, key, 'send-back', { note: 'the price is wrong' }))
    await s.send(key)
    await s.ok(await s.decide(s.people.editor, 'Recall', 'withdraw'))
    await s.deliver()
    expect(heard.received.map((r) => r.event)).toEqual([
      'Crombolo.ApprovalSent',
      'Crombolo.ApprovalStageReached',
      'Crombolo.ApprovalSentBack',
      'Crombolo.ApprovalSent',
      'Crombolo.ApprovalStageReached',
      'Crombolo.ApprovalWithdrawn',
    ])
    const back = heard.received[2]?.body.Approval
    expect([back?.Workflow?.Name, back?.Stage?.Alias, back?.By?.Name]).toEqual([
      'Legal',
      'legal',
      'legal@example.com',
    ])
    expect(heard.received[5]?.body.Approval.By?.Name).toBe('editor@example.com')
    expect(JSON.stringify(heard.received)).not.toContain('price is wrong')
  })

  test('a workflow skipped, and the rest merged without approval, with no reason said', async () => {
    const heard = receiver()
    const s = await site()
    await s.hook(heard.url)
    const { key } = await s.workspace('Launch', [
      ['policy', 'Terms'],
      ['notice', 'Banner'],
    ])
    await s.send(key, { skip: ['Brand'] })
    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/without-approval`, {
        reason: 'a product recall, in confidence',
      }),
    )
    await s.deliver()
    expect(heard.received.map((r) => r.event)).toEqual([
      'Crombolo.ApprovalSkipped',
      'Crombolo.ApprovalSent',
      'Crombolo.ApprovalStageReached',
      'Crombolo.MergedWithoutApproval',
    ])
    const [skipped, , , merged] = heard.received.map((r) => r.body.Approval)
    expect([skipped?.Workflow?.Name, skipped?.By?.Name]).toEqual(['Brand', 'editor@example.com'])
    expect(merged?.Workflows.map((w) => w.Name).sort()).toEqual(['Brand', 'Legal'])
    expect(merged?.By?.Key).toBeTruthy()
    expect(JSON.stringify(heard.received)).not.toContain('in confidence')
  })

  test('narrowed to a workflow or a page type, a webhook hears a workspace holding one', async () => {
    const [legal, brand, notices, policies] = [receiver(), receiver(), receiver(), receiver()]
    const s = await site()
    await s.hook(legal.url, { workflows: ['legalReview'] })
    await s.hook(brand.url, { workflows: ['brandReview'] })
    await s.hook(notices.url, { types: [await s.typeKey('notice')] })
    await s.hook(policies.url, { types: [await s.typeKey('policy')] })
    const { key } = await s.workspace('Terms only', [['policy', 'Terms']])
    await s.send(key)
    await s.ok(await s.decide(s.people.legal, key, 'approve'))
    await s.deliver()
    expect(legal.received.map((r) => r.event)).toContain('Crombolo.ApprovalFinished')
    expect(policies.received.map((r) => r.event)).toContain('Crombolo.ApprovalFinished')
    expect(brand.received).toEqual([])
    expect(notices.received).toEqual([])
  })
})

describe('a workspace request’s webhook, by the rules alone (story 676)', () => {
  const hook = (more: Record<string, unknown> = {}) => ({
    key: 'w',
    name: null,
    description: null,
    url: 'https://example.test/hook',
    enabled: true,
    events: ['Crombolo.ApprovalApproved'],
    contentTypeKeys: [],
    headers: {},
    ...more,
  })
  const event = {
    alias: 'Crombolo.ApprovalApproved',
    key: 'r',
    workspaceApproval: {
      workflow: { alias: 'legal', name: 'Legal' },
      workflows: [
        { alias: 'legal', name: 'Legal' },
        { alias: 'brand', name: 'Brand' },
      ],
    },
    contentTypeKeys: ['t1', 't2'],
  }
  test('the workflow that acted narrows it; without one, any of its workflows', () => {
    expect(subscribersFor(event, undefined, [hook({ workflows: ['legal'] })], [])).toEqual(['w'])
    expect(subscribersFor(event, undefined, [hook({ workflows: ['brand'] })], [])).toEqual([])
    const sent = { ...event, workspaceApproval: { workflows: event.workspaceApproval.workflows } }
    expect(subscribersFor(sent, undefined, [hook({ workflows: ['brand'] })], [])).toEqual(['w'])
  })

  test('any of its pages’ types narrows it', () => {
    expect(subscribersFor(event, undefined, [hook({ contentTypeKeys: ['t2'] })], [])).toEqual(['w'])
    expect(subscribersFor(event, undefined, [hook({ contentTypeKeys: ['t3'] })], [])).toEqual([])
  })

  test('the payload is the same whichever a webhook asks for', () => {
    const facts = {
      alias: 'Crombolo.ApprovalSent',
      key: 'r',
      workspaceApproval: {
        request: 'r',
        workspace: { key: 'k', name: 'Spring' },
        workflows: [{ alias: 'legal', name: 'Legal' }],
        pages: [{ key: 'p', name: 'Privacy' }],
        at: '2026-12-20T00:00:00.000Z',
        publishAt: '2026-12-21T00:00:00.000Z',
      },
    }
    const expected = {
      Id: 'r',
      Approval: {
        Request: 'r',
        Workspace: { Key: 'k', Name: 'Spring' },
        Workflows: [{ Alias: 'legal', Name: 'Legal' }],
        Pages: [{ Key: 'p', Name: 'Privacy' }],
        At: '2026-12-20T00:00:00.000Z',
        PublishAt: '2026-12-21T00:00:00.000Z',
      },
    }
    expect(webhookPayload(facts, 'minimal')).toEqual(expected)
    expect(webhookPayload(facts, 'crombolo')).toEqual(expected)
  })
})

/** A change's bundle, as a host told of it takes it. */
async function bundleOf(s: Site, changeKey: string) {
  const run = String(
    (
      await s.db.q
        .selectFrom('content_transfer_run')
        .select('id')
        .where('change_key', '=', changeKey)
        .executeTakeFirstOrThrow()
    ).id,
  )
  const taken = await s.remote(s.admin, 'GET', `changes/${run}/bundle`)
  expect(taken.status, await taken.clone().text()).toBe(200)
  const bytes = new Uint8Array(await taken.arrayBuffer())
  const dir = mkdtempSync(join(process.cwd(), 'output', 'approvals-per-workspace-bundle-'))
  dirs.push(dir)
  await new Bun.Archive(bytes).extract(dir)
  return {
    bytes,
    sha: taken.headers.get('crombolo-sha256') as string,
    change: readChangeBundle(join(dir, 'package')).change,
  }
}

/** Closes a site: its databases are one on Postgres, so the next opens only once it has. */
async function closeSite(s: Site) {
  for (const h of [s.admin, ...Object.values(s.people)]) open.splice(open.indexOf(h), 1)
  await s.admin.db.close()
}

describe(`a locked site takes what a workflow let through where it was made (${dialectUnderTest}, story 676)`, () => {
  const state = async (h: Harness, key: string) =>
    (await h.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state

  test('approved and skipped, the change carries both, and the same workflows there ask nothing', async () => {
    const s = await site()
    const { key, pages } = await s.workspace('Spring sale', [
      ['policy', 'Privacy'],
      ['notice', 'Banner'],
    ])
    await s.send(key, { skip: ['Brand'] })
    const merged = (await (await s.ok(await s.decide(s.people.legal, key, 'approve'))).json()) as {
      state: string
      changeKey: string
    }
    expect(merged.state).toBe('merged')
    const taken = await bundleOf(s, merged.changeKey)
    expect(
      taken.change.approvals?.map((a) => [a.workflow, a.approvedBy.length, !!a.skippedBy]).sort(),
    ).toEqual([
      ['Brand', 0, true],
      ['Legal', 1, false],
    ])
    expect([...(taken.change.covered?.publish ?? [])].sort()).toEqual([...pages].sort())
    await closeSite(s)

    const there = await site({ locked: true })
    const put = await there.admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/changes`, {
        method: 'PUT',
        body: taken.bytes as Uint8Array<ArrayBuffer>,
        headers: {
          cookie: there.admin.cookie(),
          'crombolo-sha256': taken.sha,
          'content-type': 'application/gzip',
        },
      }),
    )
    expect(put.status, await put.clone().text()).toBe(200)
    for (const page of pages) expect(await state(there.admin, page)).toBe('Published')
    // Its record there says who let it through where it was made.
    const change = (await new ChangeRepository(there.db).list(0, 10)).items.find(
      (c) => c.key === merged.changeKey,
    )
    expect(change?.approvals?.map((a) => a.workflow).sort()).toEqual(['Brand', 'Legal'])
  })

  test('applied as it came on a site that is not locked, a workflow there sends it for approval (story 695)', async () => {
    const s = await site()
    const { key } = await s.workspace('Spring sale', [['policy', 'Privacy']])
    await s.send(key)
    const merged = (await (await s.ok(await s.decide(s.people.legal, key, 'approve'))).json()) as {
      changeKey: string
    }
    const taken = await bundleOf(s, merged.changeKey)
    await closeSite(s)

    const there = await site()
    const put = await there.admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/changes`, {
        method: 'PUT',
        body: taken.bytes as Uint8Array<ArrayBuffer>,
        headers: {
          cookie: there.admin.cookie(),
          'crombolo-sha256': taken.sha,
          'content-type': 'application/gzip',
        },
      }),
    )
    expect(put.status, await put.clone().text()).toBe(200)
    const outcome = (await put.json()) as {
      ok: boolean
      changeId: string | null
      workspace?: string
      request?: { workflows: string[] } | null
    }
    expect(outcome).toMatchObject({ ok: true, changeId: null })
    expect(outcome.workspace).toBeTruthy()
    expect(outcome.request?.workflows.length).toBeGreaterThan(0)
    expect(
      (await new ChangeRepository(there.db).list(0, 10)).items.map((c) => c.key),
    ).not.toContain(merged.changeKey)
  })

  test('a change carries as covered only the pages the workflows that let it through cover', async () => {
    const s = await site()
    const { key, pages } = await s.workspace('Spring sale', [
      ['policy', 'Privacy'],
      ['notice', 'Banner'],
    ])
    await s.send(key, { skip: ['Brand'] })
    const merged = (await (await s.ok(await s.decide(s.people.legal, key, 'approve'))).json()) as {
      changeKey: string
    }
    const changes = new ChangeRepository(s.db)
    const run = (await changes.list(0, 10)).items.find((c) => c.key === merged.changeKey)
    // As if Brand had not let it through: its page is not the change's to vouch for.
    await changes.setApprovals(
      run?.id as string,
      (run?.approvals ?? []).filter((a) => a.workflow === 'Legal'),
    )
    const taken = await bundleOf(s, merged.changeKey)
    expect(taken.change.approvals?.map((a) => a.workflow)).toEqual(['Legal'])
    expect(taken.change.covered?.publish).toEqual([pages[0] as string])
  })
})

describe(`a stage nobody can approve is checked as a workspace is sent (${dialectUnderTest}, story 676)`, () => {
  test('sending is refused, naming the stage and its group', async () => {
    const s = await site()
    const { key } = await s.workspace('Flyers', [['leaflet', 'Flyer']])
    const refused = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/send`, {
      accept: [],
    })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toContain(
      'Nobody can approve "Board stage": "board" is not a group here.',
    )
  })
})
