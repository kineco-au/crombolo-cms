/**
 * Story 028: approval before publishing, end to end through the API — the gate on publishing
 * in Main, a graph of stages run in parallel and joined, send-backs, and a workflow changed in
 * flight. Since story 692 a page is sent in a workspace: each test sends one of its own.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ChangeRepository, ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { bringBack } from './support/bring-back.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { allWaitingOnLocks, holdRow } from './support/held-row.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api/approvals`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const POLICY = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const policy = pageType({
  name: 'Policy',
  allowAtRoot: true,
  get allowChildren() {
    return [policy]
  },
  properties: { body: { type: textarea, name: 'Body' } },
})
`

/** An approver group of the site's own, which `site` gives a writer's rights. */
const group = (alias: string) =>
  `import { userGroup } from '@crombolo/crombolo/schema'\n\nexport const ${alias} = userGroup({ name: '${alias}', sections: ['site'] })\n`

const entries = (settings: Record<string, string>) =>
  Object.entries(settings).map(([k, v]) => `, ${k}: ${v}`)

/** A stage, its settings written as TypeScript. */
const stage = (alias: string, approvers: string, settings: Record<string, string> = {}) =>
  `    { alias: '${alias}', approvers: [${approvers
    .split(',')
    .map((a) => `'${a.trim()}'`)
    .join(', ')}]${entries(settings).join('')} },\n`

/** A workflow over Policy, as the site's file says it. */
const workflowFile = (
  alias: string,
  name: string,
  settings: Record<string, string>,
  stages: string,
) => `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [policy] }${entries(settings).join('')},
  stages: [
${stages}  ],
})
`

const WORKFLOW = (settings: Record<string, string> = {}) =>
  workflowFile(
    'policySignOff',
    'Policy sign-off',
    {
      publishersMaySkip: 'false',
      selfApproval: "'refused'",
      comments: "'on-send-back'",
      unpublish: 'true',
      onChange: "'restart'",
      ...settings,
    },
    stage('legal', 'legal', { next: "['brand', 'editorial']", sendBack: "'editor'" }) +
      stage('brand', 'brand', { next: "['final']", sendBack: "'legal'" }) +
      stage('editorial', 'editor', { next: "['final']" }) +
      stage('final', 'admin', { required: "'all'" }),
  )

/** The covering workflow's part of a workspace's request, as these tests read it. */
interface View {
  key: string
  /** The workspace's own state: waiting, merged, sent back or withdrawn. */
  whole: string
  state: string
  stages: Array<{ alias: string; state: string; approvals: number; needed: number }>
  history: Array<{ kind: string; stage: string | null; comment: string | null }>
  can: { approve: string[]; sendBack: string[] }
}

interface Sent {
  key: string
  state: string
  workflows: Array<Omit<View, 'key' | 'whole'>>
}

const viewOf = (sent: Sent): View => {
  const part = sent.workflows[0] as Omit<View, 'key' | 'whole'>
  return { ...part, key: sent.key, whole: sent.state }
}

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

/** A site with a Policy type under the workflow given, its approver groups, and a client per person. */
async function site(workflow: string | null = WORKFLOW()) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'approvals-'))
  dirs.push(root)
  const alias = workflow ? (/export const (\w+)/.exec(workflow)?.[1] as string) : undefined
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/user-groups/legal.ts': group('legal'),
    'schema/user-groups/brand.ts': group('brand'),
    ...(workflow ? { [`components/workflows/${alias}.ts`]: workflow } : {}),
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
  })
  const admin = await signedInServer({
    eachPublished: true,
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    server: { asBefore669: true },
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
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
  // Two approver groups that may edit content and not publish it.
  const groups = new UserGroupRepository(admin.server.db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  for (const alias of ['legal', 'brand'])
    expect(
      await groups.save({
        ...writer,
        key: ((await groups.byAlias(alias))?.key as string) ?? crypto.randomUUID(),
        alias,
        name: alias,
        sections: [...writer.sections],
      }),
    ).toBe('saved')
  const people = {
    admin,
    writer: await signInAsGroup(admin, 'writer'),
    legal: await signInAsGroup(admin, 'legal'),
    brand: await signInAsGroup(admin, 'brand'),
    editor: await signInAsGroup(admin, 'editor'),
  }
  open.push(people.writer, people.legal, people.brand, people.editor)
  const typeKey = (await new ContentTypeRepository(admin.server.db).byAlias('policy'))
    ?.key as string
  const page = async (name: string, by: Harness = people.writer) => {
    const created = await by.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: null,
      values: [{ alias: 'body', culture: null, segment: null, value: `${name} text` }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  /** Each request's workspace, by the request's key. */
  const spaces = new Map<string, string>()
  /** The page published, or taken down, in a workspace of its own named as it is, and sent. */
  const send = async (key: string, by: Harness = people.writer, action = 'publish') => {
    const name = (await admin.json<{ variants: Array<{ name: string }> }>(`${V1}/document/${key}`))
      .variants[0]?.name as string
    const made = await by.post(WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const space = ((await made.json()) as { key: string }).key
    if (action === 'publish') await bringBack(by, key, space)
    else {
      const done = await by.call(`${V1}/document/${key}/${action}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': space },
        body: JSON.stringify({ cultures: null }),
      })
      expect(done.status, await done.clone().text()).toBe(200)
    }
    const response = await by.post(`${WORKSPACES}/${space}/send`, {
      accept: (
        await by.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${space}/publish`)
      ).findings.map((f) => f.id),
    })
    expect(response.status, await response.clone().text()).toBe(201)
    const sent = (await response.json()) as Sent
    spaces.set(sent.key, space)
    return viewOf(sent)
  }
  /** A decision, as the Inbox and the command line make it; its answer read as a `View`. */
  const act = async (
    request: string,
    verb: string,
    by: Harness,
    body: Record<string, unknown> = {},
  ) => {
    const { comment, ...rest } = body
    const answer = await admin.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/approvals/workspaces/${spaces.get(request)}/${verb}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: by.cookie() },
          body: JSON.stringify({ ...rest, ...(comment ? { note: comment } : {}) }),
        },
      ),
    )
    const said = (await answer.json()) as Sent & { title?: string; detail?: string }
    return Response.json(
      answer.ok ? viewOf(said) : { ...said, message: said.detail ?? said.title },
      { status: answer.status },
    )
  }
  /** The request as someone sees it now. */
  const requestOf = async (request: string, by: Harness = admin) =>
    viewOf(await by.json<Sent>(`${API}/workspace/${request}`))
  const published = async (key: string) =>
    (await admin.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state
  return { root, people, page, send, act, requestOf, published }
}

const states = (view: View) => Object.fromEntries(view.stages.map((s) => [s.alias, s.state]))

describe(`approval before publishing (${dialectUnderTest})`, () => {
  test('a covered page cannot be published directly, even by someone who may publish', async () => {
    aboutMain('1123')
    const { people, page } = await site()
    const key = await page('Privacy')
    // A writer may not publish anything, workflow or not; an editor may, and is told why not here.
    expect(
      (await people.writer.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status,
    ).toBe(403)
    const refused = await people.editor.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [],
    })
    expect(refused.status).toBe(400)
    expect((await refused.json()).detail).toContain('needs approval through "Policy sign-off"')
    const branch = await people.editor.put(`${V1}/document/${key}/publish-with-descendants`, {
      cultures: [],
      includeUnpublishedDescendants: true,
    })
    expect(branch.status).toBe(400)
  })

  test('stages run in parallel, the join waits for both, and the last approval publishes', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site()
    const key = await page('Privacy')
    const sent = await send(key)
    expect(states(sent)).toEqual({
      legal: 'waiting',
      brand: 'pending',
      editorial: 'pending',
      final: 'pending',
    })

    // Only the stage's own group may act on it.
    expect((await act(sent.key, 'approve', people.brand)).status).toBe(403)
    const afterLegal = (await (await act(sent.key, 'approve', people.legal)).json()) as View
    expect(states(afterLegal)).toMatchObject({
      legal: 'approved',
      brand: 'waiting',
      editorial: 'waiting',
      final: 'pending',
    })

    const afterBrand = (await (await act(sent.key, 'approve', people.brand)).json()) as View
    expect(states(afterBrand).final).toBe('pending')
    const afterEditorial = (await (await act(sent.key, 'approve', people.editor)).json()) as View
    expect(states(afterEditorial).final).toBe('waiting')
    expect(await published(key)).not.toBe('Published')

    const done = (await (await act(sent.key, 'approve', people.admin)).json()) as View
    expect(done.state).toBe('approved')
    expect(done.history.map((h) => h.kind)).toEqual([
      'sent',
      'approved',
      'approved',
      'approved',
      'approved',
    ])
    expect(await published(key)).toBe('Published')
  })

  test('the person who made the change cannot approve it', async () => {
    aboutMain('1123')
    const { people, page, send, act } = await site()
    // Story 229: someone else in Legal, or nobody could approve it and sending is refused.
    open.push(await signInAsGroup(people.admin, 'legal', 'second-legal@example.com'))
    const key = await page('Mine', people.legal)
    const sent = await send(key, people.legal)
    const refused = await act(sent.key, 'approve', people.legal)
    expect(refused.status).toBe(403)
    // Story 692: a workspace's sender is no approver of it where the workflow refuses that.
    expect((await refused.json()).message).toContain('There is no stage waiting for your decision')
  })

  test('sending back needs a reason, and goes where the stage says', async () => {
    aboutMain('1123')
    const { people, page, send, act } = await site()
    const key = await page('Cookies')
    const sent = await send(key)
    await act(sent.key, 'approve', people.legal)
    await act(sent.key, 'approve', people.editor)

    expect((await act(sent.key, 'send-back', people.brand)).status).toBe(400)
    // Brand sends back to Legal: Legal runs again, and so does everything after it.
    const back = (await (
      await act(sent.key, 'send-back', people.brand, { comment: 'the logo is wrong' })
    ).json()) as View
    expect(back.state).toBe('waiting')
    expect(states(back)).toMatchObject({
      legal: 'waiting',
      brand: 'discarded',
      editorial: 'discarded',
    })

    // Legal sends back to the editor: the request ends.
    const ended = (await (
      await act(sent.key, 'send-back', people.legal, { comment: 'start again' })
    ).json()) as View
    expect(ended.state).toBe('sent-back')
    expect(ended.history.filter((h) => h.kind === 'sent-back').map((h) => h.comment)).toEqual([
      'the logo is wrong',
      'start again',
    ])
  })
  test('taking a page down goes through the workflow too', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site()
    const key = await page('Old policy')
    let request = await send(key)
    for (const who of [people.legal, people.brand, people.editor, people.admin])
      await act(request.key, 'approve', who)
    expect(await published(key)).toBe('Published')
    expect(
      (await people.editor.put(`${V1}/document/${key}/unpublish`, { cultures: null })).status,
    ).toBe(400)
    request = await send(key, people.writer, 'unpublish')
    for (const who of [people.legal, people.brand, people.editor, people.admin])
      await act(request.key, 'approve', who)
    expect(await published(key)).not.toBe('Published')
  })

  test('the designer saves a workflow; requests in flight restart under the new one', async () => {
    aboutMain('1123')
    const { people, page, send, act, requestOf } = await site()
    const key = await page('Restart me')
    const sent = await send(key)
    await act(sent.key, 'approve', people.legal)

    const current = await people.admin.json<{
      items: Array<Record<string, unknown>>
      editable: boolean
    }>(`${API}/workflows`)
    expect(current.editable).toBe(true)
    const workflow = current.items[0] as Record<string, unknown> & {
      stages: Array<Record<string, unknown>>
    }
    // Drop the brand stage: legal goes straight to editorial.
    const changed = {
      ...workflow,
      stages: workflow.stages
        .filter((s) => s.alias !== 'brand')
        .map((s) => (s.alias === 'legal' ? { ...s, next: ['editorial'] } : s)),
    }
    const preview = await people.admin.post(`${API}/workflows/policySignOff/preview`, {
      workflow: changed,
    })
    expect((await preview.json()).affected).toEqual([
      { key: sent.key, page: 'Restart me', outcome: 'restart' },
    ])
    expect(
      (await people.writer.put(`${API}/workflows/policySignOff`, { workflow: changed })).status,
    ).toBe(403)
    const saved = await people.admin.put(`${API}/workflows/policySignOff`, { workflow: changed })
    expect(saved.status, await saved.clone().text()).toBe(200)

    const now = await requestOf(sent.key)
    expect(now.stages.map((s) => s.alias)).toEqual(['legal', 'editorial', 'final'])
    expect(states(now)).toMatchObject({ legal: 'waiting', editorial: 'pending' })
    expect(now.history.map((h) => h.kind)).toContain('restarted')

    // A loop is refused before anything is written.
    const looped = {
      ...changed,
      stages: changed.stages.map((s) => (s.alias === 'final' ? { ...s, next: ['legal'] } : s)),
    }
    const refused = await people.admin.put(`${API}/workflows/policySignOff`, { workflow: looped })
    expect(refused.status).toBe(400)
  })
  test('what covers a page is read with Read on it, inside one’s start nodes (088)', async () => {
    aboutMain('1123')
    const { people, page } = await site()
    const theirs = await page('Theirs')
    const mine = await page('Mine')
    const group = async (alias: string, startNode: string | null, verbs: string[]) => {
      const created = await people.admin.post(`${V1}/user-group`, {
        name: alias,
        alias,
        sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: startNode === null,
        documentStartNode: startNode ? { id: startNode } : null,
        mediaRootAccess: false,
        mediaStartNode: null,
        elementRootAccess: false,
        elementStartNode: null,
        fallbackPermissions: verbs,
        permissions: [],
      })
      expect(created.status).toBe(201)
      const person = await signInAsGroup(people.admin, alias)
      open.push(person)
      return person
    }
    const elsewhere = await group('elsewhere', mine, ['Umb.Document.Read', 'Umb.Document.Update'])
    const readers = await group('readers', null, ['Umb.Document.Read'])
    // Story 692: what the Info tab reads of the workflow covering it.
    expect((await elsewhere.call(`${API}/covering/${theirs}`)).status).toBe(404)
    expect((await readers.call(`${API}/covering/${theirs}`)).status).toBe(200)
    expect((await elsewhere.call(`${API}/covering/${mine}`)).status).toBe(200)
    const covering = await readers.json<{
      workflows: Array<{
        name: string
        stages: Array<{ approvers: Array<{ alias: string; name: string }> }>
      }>
      mayDesign: boolean
    }>(`${API}/covering/${theirs}`)
    expect(covering.workflows.map((w) => w.name)).toEqual(['Policy sign-off'])
    expect(covering.workflows[0]?.stages[0]?.approvers).toEqual([{ alias: 'legal', name: 'legal' }])
    expect(covering.mayDesign).toBe(false)
  })
})

describe(`each workflow's settings (${dialectUnderTest})`, () => {
  /** Legal alone, then final: the smallest graph each setting can be seen on. */
  const ONE_STAGE = (
    settings: Record<string, string>,
    legal: Record<string, string> = {},
    after = '',
  ) =>
    workflowFile(
      'policySignOff',
      'Policy sign-off',
      settings,
      stage('legal', 'legal', legal) + after,
    )

  test('publishers may skip, when the workflow lets them', async () => {
    aboutMain('1123')
    const { people, page } = await site(ONE_STAGE({ publishersMaySkip: 'true' }))
    const key = await page('Skippable')
    expect(
      (await people.editor.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status,
    ).toBe(200)
  })

  test('a stage needing two waits for a second, different, approver', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site(
      ONE_STAGE({ publishersMaySkip: 'false' }, { required: '2' }),
    )
    const second = await signInAsGroup(people.admin, 'legal', 'legal2@example.com')
    open.push(second)
    const key = await page('Twice')
    const sent = await send(key)
    const once = (await (await act(sent.key, 'approve', people.legal)).json()) as View
    expect(once.stages[0]).toMatchObject({ state: 'waiting', approvals: 1, needed: 2 })
    expect((await act(sent.key, 'approve', people.legal)).status).toBe(403)
    await act(sent.key, 'approve', second)
    expect(await published(key)).toBe('Published')
  })

  test('automatic: a stage the sender belongs to counts them as approving', async () => {
    aboutMain('1123')
    const { people, page, send, published } = await site(
      ONE_STAGE({ publishersMaySkip: 'false', selfApproval: "'automatic'" }),
    )
    const key = await page('Auto', people.legal)
    const sent = await send(key, people.legal)
    expect(sent.state).toBe('approved')
    expect(sent.history.map((h) => h.kind)).toEqual(['sent', 'approved'])
    expect(await published(key)).toBe('Published')
  })

  test('comments always: an approval needs one too', async () => {
    aboutMain('1123')
    const { people, page, send, act } = await site(
      ONE_STAGE({ publishersMaySkip: 'false', comments: "'always'" }),
    )
    const sent = await send(await page('Say why'))
    expect((await act(sent.key, 'approve', people.legal)).status).toBe(400)
    expect((await act(sent.key, 'approve', people.legal, { comment: 'fine' })).status).toBe(200)
  })
  test('on-change keep and withdraw', async () => {
    aboutMain('1123')
    for (const rule of ['keep', 'withdraw'] as const) {
      const { people, page, send, requestOf } = await site(
        ONE_STAGE({ publishersMaySkip: 'false', onChange: `'${rule}'` }),
      )
      const sent = await send(await page(`On change ${rule}`))
      const { items } = await people.admin.json<{ items: Array<Record<string, unknown>> }>(
        `${API}/workflows`,
      )
      const saved = await people.admin.put(`${API}/workflows/policySignOff`, {
        workflow: { ...items[0], comments: 'always' },
      })
      expect(saved.status).toBe(200)
      const now = await requestOf(sent.key)
      expect(now.whole).toBe(rule === 'keep' ? 'waiting' : 'withdrawn')
    }
    // Two sites, booted one after the other: more than the default allows on a busy Postgres.
  }, 20_000)

  test('deleting a workflow withdraws what waits under it, whatever on-change says (234)', async () => {
    aboutMain('1123')
    const { people, page, send, requestOf } = await site(
      ONE_STAGE({ publishersMaySkip: 'false', onChange: "'keep'" }),
    )
    const sent = await send(await page('Under a deleted workflow'))
    const active = async () =>
      (await people.writer.json<{ active: boolean }>(`${API}/active`)).active
    expect(await active()).toBe(true)

    const preview = await people.admin.json<{ affected: unknown[] }>(
      `${API}/workflows/policySignOff/preview`,
      { method: 'DELETE' },
    )
    expect(preview.affected).toEqual([
      { key: sent.key, page: 'Under a deleted workflow', outcome: 'withdraw' },
    ])
    const listed = await people.admin.json<{ items: unknown[] }>(`${API}/workflows`)
    expect(listed.items).toHaveLength(1)

    expect((await people.writer.del(`${API}/workflows/policySignOff`)).status).toBe(403)
    // Story 674: the withdrawal is a finding to accept, raised as it is deleted.
    expect((await people.admin.del(`${API}/workflows/policySignOff`)).status).toBe(409)
    expect(
      (
        await people.admin.call(`${API}/workflows/policySignOff`, {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ accept: ['workflow-requests-withdrawn'] }),
        })
      ).status,
    ).toBe(200)
    const now = await requestOf(sent.key)
    expect([now.whole, now.state]).toEqual(['withdrawn', 'withdrawn'])
    expect(now.history.at(-1)).toMatchObject({
      kind: 'withdrawn',
      comment: 'the workflow was removed',
    })
    // No workflow: the Inbox says none is set up.
    expect(await active()).toBe(false)
  })

  test('a branch is covered by the workflow naming it, nearest first; new pages are gated too', async () => {
    aboutMain('1123')
    const { people, page } = await site(ONE_STAGE({ publishersMaySkip: 'false' }))
    // Narrow the workflow from the type to one branch.
    const root = await page('Policies', people.admin)
    const { items } = await people.admin.json<{ items: Array<Record<string, unknown>> }>(
      `${API}/workflows`,
    )
    const saved = await people.admin.put(`${API}/workflows/policySignOff`, {
      workflow: { ...items[0], appliesTo: { branches: [root], contentTypes: [] } },
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const outside = await page('Elsewhere', people.admin)
    expect(
      (await people.editor.put(`${V1}/document/${outside}/publish`, { publishSchedules: [] }))
        .status,
    ).toBe(200)
    const typeKey = (await new ContentTypeRepository(people.admin.server.db).byAlias('policy'))?.key
    const inside = await people.editor.post(`${V1}/document/create-and-publish`, {
      documentType: { id: typeKey },
      template: null,
      parent: { id: root },
      values: [],
      variants: [{ culture: null, segment: null, name: 'Child' }],
    })
    expect(inside.status).toBe(400)
    expect((await inside.json()).detail).toContain('needs approval through "Policy sign-off"')
  })
})

const remote = (h: Harness, path: string, init: RequestInit = {}) =>
  h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

/** Closes a site: its databases are one on Postgres, so the next opens only once it has. */
async function closeSite(people: Record<string, Harness>) {
  for (const h of Object.values(people)) open.splice(open.indexOf(h), 1)
  await people.admin?.db.close()
}

describe(`a workspace taken elsewhere (${dialectUnderTest}, stories 593, 695)`, () => {
  const TIMED = workflowFile(
    'timed',
    'Timed sign-off',
    { publishersMaySkip: 'false', scheduling: 'true', unpublish: 'true' },
    stage('legal', 'legal'),
  )
  test('where content is locked, a workspace taken before it is merged is sent for approval there', async () => {
    const { people } = await site(TIMED)
    people.admin.server.config.workspaces = true
    const opened = await people.editor.post(`${BACKOFFICE}/crombolo/api/workspaces`, {
      name: 'Not merged',
    })
    expect(opened.status, await opened.clone().text()).toBeLessThan(300)
    const { key: workspace } = (await opened.json()) as { key: string }
    const headers = { 'crombolo-workspace': workspace, 'content-type': 'application/json' }
    const types = await people.admin.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-type/allowed-at-root?skip=0&take=10`,
    )
    const made = await people.editor.call(`${V1}/document`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        documentType: { id: types.items[0]?.id },
        template: null,
        parent: null,
        values: [{ alias: 'body', culture: null, segment: null, value: 'Unapproved' }],
        variants: [{ culture: null, segment: null, name: 'Unapproved' }],
      }),
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const taken = await remote(people.admin, `workspaces/${workspace}/change`)
    expect(taken.status, await taken.clone().text()).toBe(200)
    const out = {
      bytes: new Uint8Array(await taken.arrayBuffer()),
      sha: taken.headers.get('crombolo-sha256') as string,
    }
    await closeSite(people)

    const there = (await site(TIMED)).people.admin
    there.server.config.contentEditing = 'locked'
    // Story 695: not approved where it was made, a covered publish waits for approval here.
    const applied = await remote(there, 'changes', {
      method: 'PUT',
      body: out.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': out.sha, 'content-type': 'application/gzip' },
    })
    expect(applied.status, await applied.clone().text()).toBe(200)
    const outcome = (await applied.json()) as {
      changeId: string | null
      request?: { workflows: string[] } | null
    }
    expect(outcome.changeId).toBeNull()
    expect(outcome.request?.workflows).toContain('Timed sign-off')
    expect((await there.call(`${V1}/document/${key}`)).status).toBe(404)
  })

  test('a change that only publishes a covered page is sent for approval there (story 782)', async () => {
    aboutMain('1123')
    const { people, page } = await site(null)
    const key = await page('Privacy', people.admin)
    // Passed on already, so its publish is a change of its own.
    await new ChangeRepository(people.admin.server.db).closeHolding(
      (await people.admin.json<{ id: string }>(`${V1}/user/current`)).id,
      key,
    )
    const published = await people.admin.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    const { items } = (await (await remote(people.admin, 'changes')).json()) as {
      items: Array<{ id: string }>
    }
    const taken = await remote(people.admin, `changes/${items[0]?.id}/bundle`)
    expect(taken.status, await taken.clone().text()).toBe(200)
    const out = {
      bytes: new Uint8Array(await taken.arrayBuffer()),
      sha: taken.headers.get('crombolo-sha256') as string,
    }
    await closeSite(people)

    const target = await site(TIMED)
    const there = target.people.admin
    there.server.config.workspaces = true
    const type = await new ContentTypeRepository(there.server.db).byAlias('policy')
    const made = await there.post(`${V1}/document`, {
      id: key,
      documentType: { id: type?.key },
      template: null,
      parent: null,
      values: [{ alias: 'body', culture: null, segment: null, value: 'Privacy text' }],
      variants: [{ culture: null, segment: null, name: 'Privacy' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const applied = await remote(there, 'changes', {
      method: 'PUT',
      body: out.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': out.sha, 'content-type': 'application/gzip' },
    })
    expect(applied.status, await applied.clone().text()).toBe(200)
    const outcome = (await applied.json()) as {
      changeId: string | null
      request?: { workflows: string[] } | null
    }
    expect(outcome.changeId).toBeNull()
    expect(outcome.request?.workflows).toEqual(['Timed sign-off'])
    expect(await target.published(key)).toBe('Draft')
  })
})

describe(`approver groups named by alias (story 552, ${dialectUnderTest})`, () => {
  test('the designer saves a group the site made with no file, by alias', async () => {
    const { root, people } = await site()
    const groups = new UserGroupRepository(people.admin.server.db)
    const writer = (await groups.byAlias('writer')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    expect(
      await groups.save({ ...writer, key: crypto.randomUUID(), alias: 'desk', name: 'Desk' }),
    ).toBe('saved')
    const { items } = await people.admin.json<{
      items: Array<{ alias: string; stages: Array<{ alias: string; approvers: string[] }> }>
    }>(`${API}/workflows`)
    const workflow = items[0] as NonNullable<(typeof items)[0]>
    const saved = await people.admin.put(`${API}/workflows/${workflow.alias}`, {
      workflow: {
        ...workflow,
        stages: workflow.stages.map((s) =>
          s.alias === 'legal' ? { ...s, approvers: ['legal', 'desk'] } : s,
        ),
      },
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const text = readFileSync(join(root, 'components', 'workflows', `${workflow.alias}.ts`), 'utf8')
    expect(text).toContain("approvers: ['legal', 'desk']")
    expect(text).toContain("approvers: ['admin']")
    expect(text).not.toContain('user-groups')

    const unknown = await people.admin.put(`${API}/workflows/${workflow.alias}`, {
      workflow: {
        ...workflow,
        stages: workflow.stages.map((s) => ({ ...s, approvers: ['nobody'] })),
      },
    })
    expect(unknown.status).toBe(400)
  })
})

/** A workflow over Policy with these stages, under the plainest settings. */
const SHAPE = (stages: string, settings: Record<string, string> = {}) =>
  workflowFile('shape', 'Shape', { publishersMaySkip: 'false', ...settings }, stages)

/** The stages waiting on a request, as an approver sees it now. */
const waitingOn = async (by: Harness, request: string) =>
  viewOf(await by.json<Sent>(`${API}/workspace/${request}`))
    .stages.filter((s) => s.state === 'waiting')
    .map((s) => s.alias)
    .sort()

describe(`a branching workflow's other shapes (${dialectUnderTest}, story 705)`, () => {
  test('two end stages and no join: it is approved only once both have', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site(
      SHAPE(
        stage('legal', 'legal', { next: "['brand', 'editorial']" }) +
          stage('brand', 'brand') +
          stage('editorial', 'editor'),
      ),
    )
    const key = await page('Ends')
    const sent = await send(key)
    await act(sent.key, 'approve', people.legal)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['brand', 'editorial'])
    const one = (await (await act(sent.key, 'approve', people.brand)).json()) as View
    expect(one.state).toBe('waiting')
    expect(await waitingOn(people.admin, sent.key)).toEqual(['editorial'])
    expect(await published(key)).not.toBe('Published')
    const both = (await (await act(sent.key, 'approve', people.editor)).json()) as View
    expect(both.state).toBe('approved')
    expect(await published(key)).toBe('Published')
  })

  test('branches of different lengths: the join waits for the longer one', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site(
      SHAPE(
        stage('a', 'legal', { next: "['b', 'd']" }) +
          stage('b', 'brand', { next: "['c']" }) +
          stage('c', 'legal', { next: "['e']" }) +
          stage('d', 'editor', { next: "['e']" }) +
          stage('e', 'admin'),
      ),
    )
    const key = await page('Lengths')
    const sent = await send(key)
    await act(sent.key, 'approve', people.legal)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['b', 'd'])
    await act(sent.key, 'approve', people.editor)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['b'])
    await act(sent.key, 'approve', people.brand)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['c'])
    await act(sent.key, 'approve', people.legal)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['e'])
    const done = (await (await act(sent.key, 'approve', people.admin)).json()) as View
    expect(done.state).toBe('approved')
    expect(await published(key)).toBe('Published')
  })

  test('a split inside a split: the inner join, then the outer one', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site(
      SHAPE(
        stage('a', 'legal', { next: "['b', 'c']" }) +
          stage('b', 'brand', { next: "['d', 'e']" }) +
          stage('c', 'editor', { next: "['g']" }) +
          stage('d', 'legal', { next: "['f']" }) +
          stage('e', 'editor', { next: "['f']" }) +
          stage('f', 'brand', { next: "['g']" }) +
          stage('g', 'admin'),
      ),
    )
    const key = await page('Nested')
    const sent = await send(key)
    await act(sent.key, 'approve', people.legal)
    await act(sent.key, 'approve', people.editor, { stage: 'c' })
    expect(await waitingOn(people.admin, sent.key)).toEqual(['b'])
    await act(sent.key, 'approve', people.brand)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['d', 'e'])
    await act(sent.key, 'approve', people.legal)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['e'])
    await act(sent.key, 'approve', people.editor)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['f'])
    await act(sent.key, 'approve', people.brand)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['g'])
    expect(await published(key)).not.toBe('Published')
    const done = (await (await act(sent.key, 'approve', people.admin)).json()) as View
    expect(done.state).toBe('approved')
    expect(await published(key)).toBe('Published')
  })

  test('a send-back from one branch while the other still waits: the other waits no more', async () => {
    aboutMain('1123')
    const { people, page, send, act } = await site()
    const sent = await send(await page('Halfway'))
    await act(sent.key, 'approve', people.legal)
    // Brand sends back to Legal before Editorial has decided.
    const back = (await (
      await act(sent.key, 'send-back', people.brand, { comment: 'the logo' })
    ).json()) as View
    expect(back.state).toBe('waiting')
    expect(states(back)).toMatchObject({
      legal: 'waiting',
      brand: 'discarded',
      editorial: 'discarded',
      final: 'pending',
    })
    expect((await act(sent.key, 'approve', people.editor)).status).toBe(403)
    await act(sent.key, 'approve', people.legal)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['brand', 'editorial'])

    // Editorial sends back to the editor while Brand waits: the request ends, nothing waits.
    const ended = (await (
      await act(sent.key, 'send-back', people.editor, { comment: 'start again' })
    ).json()) as View
    expect(ended.state).toBe('sent-back')
    expect(ended.stages.filter((s) => s.state === 'waiting')).toEqual([])
    // Sent back, the workspace waits for nobody.
    expect((await act(sent.key, 'approve', people.brand)).status).toBe(404)
  })

  test('the join sends it back to a stage before the split: every stage runs again', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site(
      SHAPE(
        stage('legal', 'legal', { next: "['brand', 'editorial']" }) +
          stage('brand', 'brand', { next: "['final']" }) +
          stage('editorial', 'editor', { next: "['final']" }) +
          stage('final', 'admin', { sendBack: "'legal'" }),
      ),
    )
    const key = await page('Again')
    const sent = await send(key)
    for (const who of [people.legal, people.brand, people.editor])
      await act(sent.key, 'approve', who)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['final'])
    const back = (await (
      await act(sent.key, 'send-back', people.admin, { comment: 'not yet' })
    ).json()) as View
    expect(states(back)).toMatchObject({
      legal: 'waiting',
      brand: 'discarded',
      editorial: 'discarded',
      final: 'discarded',
    })
    expect((await act(sent.key, 'approve', people.brand)).status).toBe(403)
    await act(sent.key, 'approve', people.legal)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['brand', 'editorial'])
    await act(sent.key, 'approve', people.brand)
    await act(sent.key, 'approve', people.editor)
    const done = (await (await act(sent.key, 'approve', people.admin)).json()) as View
    expect(done.state).toBe('approved')
    expect(await published(key)).toBe('Published')
  })

  test('a branch stage needing two approvers holds the join until both have', async () => {
    aboutMain('1123')
    const { people, page, send, act } = await site(
      SHAPE(
        stage('legal', 'legal', { next: "['brand', 'editorial']" }) +
          stage('brand', 'brand', { next: "['final']", required: '2' }) +
          stage('editorial', 'editor', { next: "['final']" }) +
          stage('final', 'admin'),
      ),
    )
    const second = await signInAsGroup(people.admin, 'brand', 'second-brand@example.com')
    open.push(second)
    const sent = await send(await page('Pair'))
    await act(sent.key, 'approve', people.legal)
    await act(sent.key, 'approve', people.brand)
    const half = (await (await act(sent.key, 'approve', people.editor)).json()) as View
    expect(half.stages.find((s) => s.alias === 'brand')).toMatchObject({
      state: 'waiting',
      approvals: 1,
      needed: 2,
    })
    expect(await waitingOn(people.admin, sent.key)).toEqual(['brand'])
    // The same approver again counts once.
    expect((await act(sent.key, 'approve', people.brand)).status).toBe(403)
    await act(sent.key, 'approve', second)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['final'])
  })

  test('a branch whose group holds the sender is counted for them, and the join waits on the other', async () => {
    aboutMain('1123')
    const { people, page, send, act, published } = await site(
      SHAPE(
        stage('legal', 'legal', { next: "['brand', 'desk']" }) +
          stage('brand', 'brand', { next: "['final']" }) +
          stage('desk', 'writer', { next: "['final']" }) +
          stage('final', 'admin'),
        { selfApproval: "'automatic'" },
      ),
    )
    const key = await page('Own')
    const sent = await send(key)
    const after = (await (await act(sent.key, 'approve', people.legal)).json()) as View
    expect(states(after)).toMatchObject({ brand: 'waiting', desk: 'approved', final: 'pending' })
    expect(after.history.find((h) => h.stage === 'desk')?.comment).toContain(
      'counted automatically',
    )
    await act(sent.key, 'approve', people.brand)
    expect(await waitingOn(people.admin, sent.key)).toEqual(['final'])
    await act(sent.key, 'approve', people.admin)
    expect(await published(key)).toBe('Published')
  })
})

describe(`decisions given at the same moment (${dialectUnderTest}, story 705)`, () => {
  /** Holds the request's row as a decision would, and starts `work` while it is held. */
  async function atOnce(admin: Harness, request: string, work: () => Promise<Response>[]) {
    // Story 705: a decision takes the workspace's request's row first.
    const hold = await holdRow('SELECT id FROM workspace_request WHERE key = ? FOR NO KEY UPDATE', [
      request,
    ])
    let waited = false
    let started: Promise<Response>[] = []
    try {
      started = work()
      waited = await allWaitingOnLocks(admin.server.db, started)
    } finally {
      await hold.letGo()
    }
    return { waited, answers: await Promise.all(started) }
  }

  test.skipIf(dialectUnderTest !== 'postgres')(
    'the two branches of a split approved at the same moment both count, and the join is reached',
    async () => {
      aboutMain('1123')
      const { people, page, send, act, published } = await site()
      const key = await page('Together')
      const sent = await send(key)
      await act(sent.key, 'approve', people.legal)
      const { waited, answers } = await atOnce(people.admin, sent.key, () => [
        act(sent.key, 'approve', people.brand),
        act(sent.key, 'approve', people.editor),
      ])
      // Each waits for the request's row, so each reads what the other approved.
      expect(waited).toBe(true)
      expect(answers.map((a) => a.status)).toEqual([200, 200])
      expect(await waitingOn(people.admin, sent.key)).toEqual(['final'])
      const done = (await (await act(sent.key, 'approve', people.admin)).json()) as View
      expect(done.state).toBe('approved')
      expect(await published(key)).toBe('Published')
    },
  )

  test.skipIf(dialectUnderTest !== 'postgres')(
    'an approval and a send-back at the same moment: one wins, and nothing waits that nothing will reach',
    async () => {
      aboutMain('1123')
      const { people, page, send, act } = await site()
      const sent = await send(await page('Crossed'))
      await act(sent.key, 'approve', people.legal)
      const { waited, answers } = await atOnce(people.admin, sent.key, () => [
        act(sent.key, 'send-back', people.brand, { comment: 'the logo' }),
        act(sent.key, 'approve', people.editor),
      ])
      expect(waited).toBe(true)
      expect(answers[0]?.status).toBe(200)
      // Editorial's approval came first and was discarded, or came second and found no stage.
      expect([200, 403]).toContain(answers[1]?.status as number)
      const now = viewOf(await people.admin.json<Sent>(`${API}/workspace/${sent.key}`))
      expect(now.state).toBe('waiting')
      expect(states(now)).toMatchObject({
        legal: 'waiting',
        brand: 'discarded',
        editorial: 'discarded',
        final: 'pending',
      })
      await act(sent.key, 'approve', people.legal)
      expect(await waitingOn(people.admin, sent.key)).toEqual(['brand', 'editorial'])
    },
  )
})
