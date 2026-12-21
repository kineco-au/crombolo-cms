/**
 * Story 028: approval before publishing, end to end through the API — the gate
 * on publishing and saving, a graph of stages run in parallel and joined,
 * send-backs, edits while waiting, and a workflow changed in flight. Story 029:
 * a request that says when to publish, and the schedule job that does it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChangeRepository,
  ContentTypeRepository,
  DocumentRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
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
      onEdit: "'withdraw'",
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

interface View {
  key: string
  state: string
  schedule: Array<{
    culture: string | null
    publishTime: string | null
    unpublishTime: string | null
  }> | null
  stages: Array<{ alias: string; state: string; approvals: number; needed: number }>
  history: Array<{ kind: string; stage: string | null; comment: string | null }>
  can: { approve: string[]; sendBack: string[]; withdraw: boolean }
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

/** A site with a Policy type under the workflow, its approver groups, and a client per person. */
/** A site with the workflow given; with null, none: a host taking another site's changes. */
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
        sections: [...writer.sections, 'approvals'],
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
  const send = async (key: string, by: Harness = people.writer, action = 'publish') => {
    const response = await by.post(`${API}/page/${key}/send`, { action })
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json()) as View
  }
  const act = (request: string, verb: string, by: Harness, body: unknown = {}) =>
    by.post(`${API}/request/${request}/${verb}`, body)
  const published = async (key: string) =>
    (await admin.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state
  return { root, people, page, send, act, published }
}

const states = (view: View) => Object.fromEntries(view.stages.map((s) => [s.alias, s.state]))

describe(`approval before publishing (${dialectUnderTest})`, () => {
  test('a covered page cannot be published directly, even by someone who may publish', async () => {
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
      'published',
    ])
    expect(await published(key)).toBe('Published')
  })

  test('the person who made the change cannot approve it', async () => {
    const { people, page, send, act } = await site()
    // Story 229: someone else in Legal, or nobody could approve it and sending is refused.
    open.push(await signInAsGroup(people.admin, 'legal', 'second-legal@example.com'))
    const key = await page('Mine', people.legal)
    const sent = await send(key, people.legal)
    const refused = await act(sent.key, 'approve', people.legal)
    expect(refused.status).toBe(403)
    expect((await refused.json()).message).toContain('someone else has to approve it')
  })

  test('sending back needs a reason, and goes where the stage says', async () => {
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

  test('saving a waiting page withdraws it; an administrator’s edit does not', async () => {
    const { people, page, send } = await site()
    const key = await page('Terms')
    await send(key)
    const save = (by: Harness, text: string) =>
      by.put(`${V1}/document/${key}`, {
        template: null,
        values: [{ alias: 'body', culture: null, segment: null, value: text }],
        variants: [{ culture: null, segment: null, name: 'Terms' }],
      })
    expect((await save(people.admin, 'fixed a typo')).status).toBe(200)
    let tab = await people.writer.json<{ request?: View }>(`${API}/page/${key}`)
    expect(tab.request?.history.map((h) => h.kind)).toEqual(['sent', 'edited'])

    expect((await save(people.writer, 'changed it')).status).toBe(200)
    tab = await people.writer.json<{ request?: View; past: View[] }>(`${API}/page/${key}`)
    expect(tab.request).toBeUndefined()
  })

  test('a locked page refuses an edit while it waits', async () => {
    const { people, page, send } = await site(WORKFLOW({ onEdit: "'lock'" }))
    const key = await page('Locked')
    await send(key)
    const refused = await people.writer.put(`${V1}/document/${key}`, {
      template: null,
      values: [{ alias: 'body', culture: null, segment: null, value: 'no' }],
      variants: [{ culture: null, segment: null, name: 'Locked' }],
    })
    expect(refused.status).toBe(400)
    expect((await refused.json()).detail).toContain('waiting for approval')
  })

  test('taking a page down goes through the workflow too', async () => {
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
    const { people, page, send, act } = await site()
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

    const tab = await people.writer.json<{ request: View }>(`${API}/page/${key}`)
    expect(tab.request.stages.map((s) => s.alias)).toEqual(['legal', 'editorial', 'final'])
    expect(states(tab.request)).toMatchObject({ legal: 'waiting', editorial: 'pending' })
    expect(tab.request.history.map((h) => h.kind)).toContain('restarted')

    // A loop is refused before anything is written.
    const looped = {
      ...changed,
      stages: changed.stages.map((s) => (s.alias === 'final' ? { ...s, next: ['legal'] } : s)),
    }
    const refused = await people.admin.put(`${API}/workflows/policySignOff`, { workflow: looped })
    expect(refused.status).toBe(400)
  })

  test('what waits for me, and what is in flight', async () => {
    const { people, page, send } = await site()
    await send(await page('One'))
    await send(await page('Two'))
    const mine = await people.legal.json<{ items: View[] }>(`${API}/waiting`)
    expect(mine.items).toHaveLength(2)
    expect((await people.brand.json<{ items: View[] }>(`${API}/waiting`)).items).toEqual([])
    expect((await people.admin.json<{ items: View[] }>(`${API}/in-flight`)).items).toHaveLength(2)
  })

  test('one list of requests: pending first, decided after, by the page', async () => {
    const { people, page, send, act } = await site()
    const one = await send(await page('One'))
    await send(await page('Two'))
    await send(await page('Three'))
    expect((await act(one.key, 'withdraw', people.writer)).status).toBe(200)
    const list = (query: string) =>
      people.admin.json<{ total: number; items: View[] }>(`${API}/requests?${query}`)

    // Pending alone by default.
    const pending = await list('')
    expect(pending.total).toBe(2)
    expect(pending.items.map((v) => v.state)).toEqual(['waiting', 'waiting'])
    const all = await list('decided=true&take=2')
    expect(all.total).toBe(3)
    expect(all.items.map((v) => v.state)).toEqual(['waiting', 'waiting'])
    const second = await list('decided=true&take=2&skip=2')
    expect(second.items.map((v) => v.state)).toEqual(['withdrawn'])
    const decided = await list('pending=false&decided=true')
    expect(decided.total).toBe(1)
    expect(decided.items.map((v) => v.key)).toEqual([one.key])
    expect((await list('pending=false')).total).toBe(0)
  })

  test('asking about a page needs Read and Update on it, inside one’s start nodes (088)', async () => {
    const { people, page } = await site()
    const theirs = await page('Theirs')
    const mine = await page('Mine')
    const group = async (alias: string, startNode: string | null, verbs: string[]) => {
      const created = await people.admin.post(`${V1}/user-group`, {
        name: alias,
        alias,
        sections: ['Umb.Section.Content', 'Crombolo.Section.Approvals'],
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

    for (const action of ['publish', 'unpublish'])
      expect((await elsewhere.post(`${API}/page/${theirs}/send`, { action })).status, action).toBe(
        403,
      )
    expect((await elsewhere.call(`${API}/page/${theirs}`)).status).toBe(403)
    expect((await readers.post(`${API}/page/${theirs}/send`, { action: 'publish' })).status).toBe(
      403,
    )
    expect((await readers.call(`${API}/page/${theirs}`)).status).toBe(200)
    // Nothing was recorded
    expect(
      (await people.admin.json<{ request?: View }>(`${API}/page/${theirs}`)).request,
    ).toBeUndefined()

    // Inside its start node, the same group may ask
    expect((await elsewhere.call(`${API}/page/${mine}`)).status).toBe(200)
    expect((await elsewhere.post(`${API}/page/${mine}/send`, { action: 'publish' })).status).toBe(
      200,
    )
  })
})

/** Legal alone, nothing else set: a workflow that does not allow a time. */
const ONE_STAGE_PLAIN = workflowFile(
  'plain',
  'Plain sign-off',
  { publishersMaySkip: 'false' },
  stage('legal', 'legal'),
)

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
    const { people, page } = await site(ONE_STAGE({ publishersMaySkip: 'true' }))
    const key = await page('Skippable')
    expect(
      (await people.editor.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status,
    ).toBe(200)
  })

  test('a stage needing two waits for a second, different, approver', async () => {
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
    const { people, page, send, published } = await site(
      ONE_STAGE({ publishersMaySkip: 'false', selfApproval: "'automatic'" }),
    )
    const key = await page('Auto', people.legal)
    const sent = await send(key, people.legal)
    expect(sent.state).toBe('approved')
    expect(sent.history.map((h) => h.kind)).toEqual(['sent', 'approved', 'published'])
    expect(await published(key)).toBe('Published')
  })

  test('comments always: an approval needs one too', async () => {
    const { people, page, send, act } = await site(
      ONE_STAGE({ publishersMaySkip: 'false', comments: "'always'" }),
    )
    const sent = await send(await page('Say why'))
    expect((await act(sent.key, 'approve', people.legal)).status).toBe(400)
    expect((await act(sent.key, 'approve', people.legal, { comment: 'fine' })).status).toBe(200)
  })

  test('approve-latest: an edit goes into the request, and the latest is what publishes', async () => {
    const { people, page, send, act } = await site(
      ONE_STAGE({ publishersMaySkip: 'false', onEdit: "'approve-latest'" }),
    )
    const key = await page('Latest')
    const sent = await send(key)
    await people.writer.put(`${V1}/document/${key}`, {
      template: null,
      values: [{ alias: 'body', culture: null, segment: null, value: 'the latest words' }],
      variants: [{ culture: null, segment: null, name: 'Latest' }],
    })
    await act(sent.key, 'approve', people.legal)
    const live = await people.admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/document/${key}/published`,
    )
    expect(live.values.find((v) => v.alias === 'body')?.value).toBe('the latest words')
  })

  test('lock-after-first-approval: editable until someone approves', async () => {
    const { people, page, send, act } = await site(
      ONE_STAGE(
        { publishersMaySkip: 'false', onEdit: "'lock-after-first-approval'" },
        { next: "['final']" },
        stage('final', 'admin'),
      ),
    )
    const key = await page('Lockable')
    const sent = await send(key)
    const save = (text: string) =>
      people.writer.put(`${V1}/document/${key}`, {
        template: null,
        values: [{ alias: 'body', culture: null, segment: null, value: text }],
        variants: [{ culture: null, segment: null, name: 'Lockable' }],
      })
    expect((await save('still editable')).status).toBe(200)
    await act(sent.key, 'approve', people.legal)
    expect((await save('too late')).status).toBe(400)
  })

  test('on-change keep and withdraw', async () => {
    for (const rule of ['keep', 'withdraw'] as const) {
      const { people, page, send } = await site(
        ONE_STAGE({ publishersMaySkip: 'false', onChange: `'${rule}'` }),
      )
      const key = await page(`On change ${rule}`)
      await send(key)
      const { items } = await people.admin.json<{ items: Array<Record<string, unknown>> }>(
        `${API}/workflows`,
      )
      const saved = await people.admin.put(`${API}/workflows/policySignOff`, {
        workflow: { ...items[0], comments: 'always' },
      })
      expect(saved.status).toBe(200)
      const tab = await people.writer.json<{ request?: View }>(`${API}/page/${key}`)
      if (rule === 'keep') expect(tab.request?.state).toBe('waiting')
      else expect(tab.request).toBeUndefined()
    }
    // Two sites, booted one after the other: more than the default allows on a busy Postgres.
  }, 20_000)

  test('deleting a workflow withdraws what waits under it, whatever on-change says (234)', async () => {
    const { people, page, send } = await site(
      ONE_STAGE({ publishersMaySkip: 'false', onChange: "'keep'" }),
    )
    const key = await page('Under a deleted workflow')
    const sent = await send(key)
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
    const tab = await people.writer.json<{ request?: View; past: View[] }>(`${API}/page/${key}`)
    expect(tab.request).toBeUndefined()
    expect(tab.past[0]?.state).toBe('withdrawn')
    expect(tab.past[0]?.history.at(-1)).toMatchObject({
      kind: 'withdrawn',
      comment: 'the workflow was removed',
    })
    // No workflow and nothing open: Approvals and the page's tab go.
    expect(await active()).toBe(false)
  })

  test('a branch is covered by the workflow naming it, nearest first; new pages are gated too', async () => {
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

describe(`scheduled publishing through approval (${dialectUnderTest})`, () => {
  /** Legal alone, a request may carry a time; other settings as given. */
  const TIMED = (settings: Record<string, string> = {}) =>
    workflowFile(
      'timed',
      'Timed sign-off',
      { publishersMaySkip: 'false', scheduling: 'true', ...settings },
      stage('legal', 'legal'),
    )

  const inAnHour = () => new Date(Date.now() + 3600_000)
  const later = (date: Date, ms = 1000) => new Date(date.getTime() + ms)

  async function timedSite(settings: Record<string, string> = {}) {
    const s = await site(TIMED(settings))
    const sendAt = (
      key: string,
      schedule: unknown,
      action = 'publish',
      cultures: string[] | null = null,
    ) => s.people.writer.post(`${API}/page/${key}/send`, { action, schedule, cultures })
    const tab = (key: string) =>
      s.people.writer.json<{ request?: View; past: View[] }>(`${API}/page/${key}`)
    const run = (now: Date) => s.people.admin.server.jobs.runScheduledPublishing(now)
    const save = (by: Harness, key: string, text: string, name = 'Timed') =>
      by.put(`${V1}/document/${key}`, {
        template: null,
        values: [{ alias: 'body', culture: null, segment: null, value: text }],
        variants: [{ culture: null, segment: null, name }],
      })
    return { ...s, sendAt, tab, run, save }
  }

  test('a time is refused when the workflow does not allow one, or it makes no sense', async () => {
    const plain = await site(ONE_STAGE_PLAIN)
    const key = await plain.page('No times')
    const refused = await plain.people.writer.post(`${API}/page/${key}/send`, {
      action: 'publish',
      schedule: [{ culture: null, publishTime: inAnHour().toISOString() }],
    })
    expect(refused.status).toBe(400)
    expect((await refused.json()).message).toContain('does not let a request say when')

    const { page, sendAt } = await timedSite({ unpublish: 'true' })
    const page2 = await page('Bad times')
    const message = async (response: Response) => {
      expect(response.status).toBe(400)
      return (await response.json()).message as string
    }
    const hour = inAnHour()
    expect(
      await message(
        await sendAt(page2, [{ culture: null, publishTime: new Date(Date.now() - 1000) }]),
      ),
    ).toContain('in the future')
    expect(
      await message(
        await sendAt(page2, [
          { culture: null, publishTime: hour, unpublishTime: new Date(hour.getTime() - 60_000) },
        ]),
      ),
    ).toContain('taken down after it is published')
    expect(
      await message(await sendAt(page2, [{ culture: null, publishTime: hour }], 'unpublish')),
    ).toContain('only say when to take it down')
    expect(await message(await sendAt(page2, [{ culture: 'en-US', publishTime: hour }]))).toContain(
      'not one of the languages',
    )
    expect(await message(await sendAt(page2, [{ culture: null, publishTime: 'soon' }]))).toContain(
      'in the future',
    )
  }, 20_000)

  test('approval schedules it; the job publishes at the time, not before', async () => {
    const { people, page, sendAt, act, published, tab, run } = await timedSite()
    const key = await page('Launch')
    const at = inAnHour()
    const sent = await sendAt(key, [{ culture: null, publishTime: at.toISOString() }])
    expect(sent.status, await sent.clone().text()).toBe(200)
    const view = (await sent.json()) as View
    expect(view.schedule).toEqual([
      { culture: null, publishTime: at.toISOString(), unpublishTime: null },
    ])
    expect(view.history[0]?.comment).toContain('to be published at')

    const decided = (await (await act(view.key, 'approve', people.legal)).json()) as View
    expect(decided.state).toBe('scheduled')
    expect(decided.history.map((h) => h.kind)).toEqual(['sent', 'approved', 'scheduled'])
    expect(await published(key)).not.toBe('Published')
    // Approvers see it in flight, with the time; a scheduled request is not waiting on them.
    const flight = await people.legal.json<{ items: View[] }>(`${API}/in-flight`)
    expect(flight.items.map((i) => i.state)).toEqual(['scheduled'])
    expect((await people.legal.json<{ items: View[] }>(`${API}/waiting`)).items).toEqual([])

    expect((await run(new Date(at.getTime() - 60_000))).published).toEqual([])
    expect((await tab(key)).request?.state).toBe('scheduled')
    expect((await run(later(at))).published).toEqual([key])
    expect(await published(key)).toBe('Published')
    const done = await tab(key)
    expect(done.request).toBeUndefined()
    expect(done.past[0]?.state).toBe('approved')
    expect(done.past[0]?.history.map((h) => h.kind)).toEqual([
      'sent',
      'approved',
      'scheduled',
      'published',
    ])
  })

  test('a time that passed before approval publishes at once, and says so', async () => {
    const { people, page, sendAt, act, published } = await timedSite()
    const key = await page('Late')
    const sent = (await (
      await sendAt(key, [{ culture: null, publishTime: new Date(Date.now() + 1200) }])
    ).json()) as View
    await Bun.sleep(1300)
    const done = (await (await act(sent.key, 'approve', people.legal)).json()) as View
    expect(done.state).toBe('approved')
    expect(done.history.at(-1)).toMatchObject({
      kind: 'published',
      comment: 'the requested time had passed when it was approved',
    })
    expect(await published(key)).toBe('Published')
  })

  test('a publish time with a take-down time: the take-down stays scheduled once it is live', async () => {
    const { people, page, sendAt, act, published, tab, run } = await timedSite()
    const key = await page('Campaign')
    const at = inAnHour()
    const down = later(at, 3600_000)
    const sent = (await (
      await sendAt(key, [{ culture: null, publishTime: at, unpublishTime: down }])
    ).json()) as View
    await act(sent.key, 'approve', people.legal)
    await run(later(at))
    expect(await published(key)).toBe('Published')
    expect((await tab(key)).past[0]?.state).toBe('approved')
    expect((await run(later(down))).unpublished).toEqual([key])
    expect(await published(key)).not.toBe('Published')
  })

  test('a request to take the page down at a time', async () => {
    const { people, page, sendAt, act, published, run } = await timedSite({ unpublish: 'true' })
    const key = await page('Retire')
    const first = (await (await sendAt(key, null)).json()) as View
    await act(first.key, 'approve', people.legal)
    expect(await published(key)).toBe('Published')
    const at = inAnHour()
    const sent = (await (
      await sendAt(key, [{ culture: null, unpublishTime: at }], 'unpublish')
    ).json()) as View
    const decided = (await (await act(sent.key, 'approve', people.legal)).json()) as View
    expect(decided.state).toBe('scheduled')
    expect(await published(key)).toBe('Published')
    expect((await run(later(at))).unpublished).toEqual([key])
    expect(await published(key)).not.toBe('Published')
  })

  test('withdraw: saving a scheduled page ends the request and its schedule', async () => {
    const { people, page, sendAt, act, published, tab, run, save } = await timedSite()
    const key = await page('Edited')
    const at = inAnHour()
    const sent = (await (await sendAt(key, [{ culture: null, publishTime: at }])).json()) as View
    await act(sent.key, 'approve', people.legal)
    // An administrator's edit goes into the request.
    expect((await save(people.admin, key, 'tidied')).status).toBe(200)
    expect((await tab(key)).request?.history.at(-1)?.kind).toBe('edited')
    expect((await save(people.writer, key, 'unapproved words')).status).toBe(200)
    const after = await tab(key)
    expect(after.request).toBeUndefined()
    expect(after.past[0]?.state).toBe('withdrawn')
    expect((await run(later(at))).published).toEqual([])
    expect(await published(key)).not.toBe('Published')
  })

  test('lock: a scheduled page cannot be changed until its time', async () => {
    const { people, page, sendAt, act, save } = await timedSite({ onEdit: "'lock'" })
    const key = await page('Locked in')
    const sent = (await (
      await sendAt(key, [{ culture: null, publishTime: inAnHour() }])
    ).json()) as View
    await act(sent.key, 'approve', people.legal)
    const refused = await save(people.writer, key, 'no')
    expect(refused.status).toBe(400)
    expect((await refused.json()).detail).toContain('approved and will be published at')
  })

  test('approve-latest: an edit while scheduled is what goes out', async () => {
    const { people, page, sendAt, act, run, save } = await timedSite({
      onEdit: "'approve-latest'",
    })
    const key = await page('Latest')
    const at = inAnHour()
    const sent = (await (await sendAt(key, [{ culture: null, publishTime: at }])).json()) as View
    await act(sent.key, 'approve', people.legal)
    expect((await save(people.writer, key, 'the final words')).status).toBe(200)
    await run(later(at))
    const live = await people.admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/document/${key}/published`,
    )
    expect(live.values.find((v) => v.alias === 'body')?.value).toBe('the final words')
  })

  test('withdrawing a scheduled request clears its schedule; sending again takes a new time', async () => {
    const { people, page, sendAt, act, published, run } = await timedSite()
    const key = await page('Moved')
    const at = inAnHour()
    const sent = (await (await sendAt(key, [{ culture: null, publishTime: at }])).json()) as View
    await act(sent.key, 'approve', people.legal)
    const again = await sendAt(key, [{ culture: null, publishTime: later(at, 60_000) }])
    expect(again.status).toBe(409)
    expect((await again.json()).message).toContain('Withdraw that request')
    expect((await act(sent.key, 'withdraw', people.writer)).status).toBe(200)
    expect((await run(later(at))).published).toEqual([])
    expect(await published(key)).not.toBe('Published')
    expect((await sendAt(key, [{ culture: null, publishTime: later(at, 60_000) }])).status).toBe(
      200,
    )
  })

  test('a direct publish by someone who may skip the workflow supersedes it', async () => {
    const { people, page, sendAt, act, tab } = await timedSite({ publishersMaySkip: 'true' })
    const key = await page('Overtaken')
    const sent = (await (
      await sendAt(key, [{ culture: null, publishTime: inAnHour() }])
    ).json()) as View
    await act(sent.key, 'approve', people.legal)
    expect(
      (await people.editor.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status,
    ).toBe(200)
    const after = await tab(key)
    expect(after.request).toBeUndefined()
    expect(after.past[0]?.state).toBe('superseded')
    expect(after.past[0]?.history.at(-1)?.comment).toContain('published it directly')
  })

  test('a page that cannot be published at its time goes back to its editor', async () => {
    const { people, page, sendAt, act, tab, run } = await timedSite({
      publishersMaySkip: 'true',
    })
    const parent = await page('Parent', people.admin)
    expect(
      (await people.admin.put(`${V1}/document/${parent}/publish`, { publishSchedules: [] })).status,
    ).toBe(200)
    const typeKey = (await new ContentTypeRepository(people.admin.server.db).byAlias('policy'))?.key
    const created = await people.writer.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: { id: parent },
      values: [],
      variants: [{ culture: null, segment: null, name: 'Child' }],
    })
    expect(created.status).toBe(201)
    const child = created.headers.get('umb-generated-resource') as string
    const at = inAnHour()
    const sent = (await (await sendAt(child, [{ culture: null, publishTime: at }])).json()) as View
    await act(sent.key, 'approve', people.legal)
    expect(
      (await people.admin.put(`${V1}/document/${parent}/unpublish`, { cultures: null })).status,
    ).toBe(200)
    expect((await run(later(at))).failed.map((f) => f.key)).toEqual([child])
    const after = await tab(child)
    expect(after.past[0]?.state).toBe('sent-back')
    expect(after.past[0]?.history.at(-1)?.comment).toContain('could not be published')
  })

  test('a scheduled page moved to the recycle bin: the request ends', async () => {
    const { people, page, sendAt, act, run } = await timedSite()
    const key = await page('Binned')
    const sent = (await (
      await sendAt(key, [{ culture: null, publishTime: inAnHour() }])
    ).json()) as View
    await act(sent.key, 'approve', people.legal)
    expect((await people.admin.put(`${V1}/document/${key}/move-to-recycle-bin`, {})).status).toBe(
      200,
    )
    await run(new Date())
    const history = await people.admin.json<{ items: View[] }>(`${API}/history`)
    const ended = history.items.find((i) => i.key === sent.key)
    expect(ended?.state).toBe('withdrawn')
    expect(ended?.history.at(-1)?.comment).toBe('the page was moved to the recycle bin')
  })

  test('a schedule removed some other way (an import, the command line) ends the request', async () => {
    const { people, page, sendAt, act } = await timedSite()
    const key = await page('Cleared')
    const sent = (await (
      await sendAt(key, [{ culture: null, publishTime: inAnHour() }])
    ).json()) as View
    await act(sent.key, 'approve', people.legal)
    await new DocumentRepository(people.admin.server.db).setSchedule(key, [
      { culture: null, publishTime: null, unpublishTime: null },
    ])
    await people.admin.server.jobs.runScheduledPublishing(new Date())
    const history = await people.admin.json<{ items: View[] }>(`${API}/history`)
    const ended = history.items.find((i) => i.key === sent.key)
    expect(ended?.state).toBe('withdrawn')
    expect(ended?.history.at(-1)?.comment).toBe('the schedule was removed')
  })

  test('a workflow change leaves a scheduled request alone', async () => {
    const { people, page, sendAt, act, tab } = await timedSite({ onChange: "'withdraw'" })
    const key = await page('Steady')
    const sent = (await (
      await sendAt(key, [{ culture: null, publishTime: inAnHour() }])
    ).json()) as View
    await act(sent.key, 'approve', people.legal)
    const { items } = await people.admin.json<{ items: Array<Record<string, unknown>> }>(
      `${API}/workflows`,
    )
    const preview = await people.admin.post(`${API}/workflows/timed/preview`, {
      workflow: { ...items[0], comments: 'always' },
    })
    expect((await preview.json()).affected ?? []).toEqual([])
    const saved = await people.admin.put(`${API}/workflows/timed`, {
      workflow: { ...items[0], comments: 'always' },
    })
    expect(saved.status).toBe(200)
    expect((await tab(key)).request?.state).toBe('scheduled')
  })
})

// Story 413: an approved publish is passed on as the editor's change, naming the approver.
describe(`an approved publish is passed on (${dialectUnderTest}, story 413)`, () => {
  const TIMED = workflowFile(
    'timed',
    'Timed sign-off',
    { publishersMaySkip: 'false', scheduling: 'true', unpublish: 'true' },
    stage('legal', 'legal'),
  )
  type Told = {
    key: string
    by?: string
    kind?: string
    workflow?: string
    approvedBy?: { key: string; name: string }
    schedule?: unknown[]
  }
  /** The changes announced since it last looked: events have no order of their own. */
  const announcements = (h: Harness) => {
    const seen = new Set<string>()
    return async (): Promise<Told[]> => {
      const rows = await h.server.db.q
        .selectFrom('content_event')
        .select(['id', 'facts'])
        .where('kind', '=', 'change-published')
        .orderBy('occurred_at')
        .execute()
      const fresh = rows.filter((r) => !seen.has(String(r.id)))
      for (const r of fresh) seen.add(String(r.id))
      return fresh.map(
        (e) => (JSON.parse(String(e.facts)) as { webhook: { change: Told } }).webhook.change,
      )
    }
  }

  test('approving a publish raises the editor’s change once, naming the approver and the workflow', async () => {
    const { people, page, send, act, published } = await site(TIMED)
    const key = await page('Policy')
    const fresh = announcements(people.admin)
    await fresh()
    const sent = await send(key)
    expect(await fresh()).toEqual([])
    await act(sent.key, 'approve', people.legal)
    expect(await published(key)).toBe('Published')
    // Story 593: the writer's change, then the approval's own.
    const told = await fresh()
    expect(told).toHaveLength(2)
    expect(told[0]?.approvedBy).toBeUndefined()
    expect(told[1]).toMatchObject({
      by: 'person',
      workflow: 'Timed sign-off',
      approvedBy: { name: expect.any(String) },
    })
    expect(told[1]?.kind).toBeUndefined()
    const changes = new ChangeRepository(people.admin.server.db)
    const edit = await changes.byId(await runOf(people.admin, told[0]?.key as string))
    expect(edit?.kind).toBe('edit')
    expect(edit?.closedAt).not.toBeNull()
    expect((await changes.byId(await runOf(people.admin, told[1]?.key as string)))?.kind).toBe(
      'approval',
    )

    // Taking it down through the workflow says so.
    const down = await send(key, people.writer, 'unpublish')
    await act(down.key, 'approve', people.legal)
    expect(await published(key)).not.toBe('Published')
    const after = await fresh()
    expect(after).toEqual([
      expect.objectContaining({ kind: 'unpublish', workflow: 'Timed sign-off' }),
    ])
  })

  test('approving with a time raises it at approval, saying schedule with its times', async () => {
    const { people, page, act } = await site(TIMED)
    const key = await page('Launch')
    const at = new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000)
    const fresh = announcements(people.admin)
    await fresh()
    const sent = await people.writer.post(`${API}/page/${key}/send`, {
      action: 'publish',
      schedule: [{ culture: null, publishTime: at.toISOString() }],
      cultures: null,
    })
    const view = (await sent.json()) as View
    await act(view.key, 'approve', people.legal)
    const told = (await fresh()).slice(1)
    expect(told).toEqual([
      expect.objectContaining({
        kind: 'schedule',
        workflow: 'Timed sign-off',
        schedule: [{ culture: null, publishTime: at.toISOString(), unpublishTime: null }],
      }),
    ])
    // As it fires, the schedule names the same change (414).
    await people.admin.server.jobs.runScheduledPublishing(new Date(at.getTime() + 1000))
    const fired = await fresh()
    expect(fired).toEqual([expect.objectContaining({ key: told[0]?.key })])
  })

  test('a request sent back raises nothing', async () => {
    const { people, page, send, act } = await site(TIMED)
    const key = await page('Draft')
    const fresh = announcements(people.admin)
    await fresh()
    const sent = await send(key)
    await act(sent.key, 'send-back', people.legal, { comment: 'Not yet' })
    expect(await fresh()).toEqual([])
  })
})

/** A change's run, by the key it is announced with. */
const runOf = async (h: Harness, key: string) =>
  String(
    (
      await h.server.db.q
        .selectFrom('content_transfer_run')
        .select('id')
        .where('change_key', '=', key)
        .executeTakeFirstOrThrow()
    ).id,
  )

/** Every change announced here, oldest first: what a host told of each would take. */
const allAnnounced = async (h: Harness) =>
  (
    await h.server.db.q
      .selectFrom('content_event')
      .select('facts')
      .where('kind', '=', 'change-published')
      .orderBy('occurred_at')
      .execute()
  ).map(
    (e) =>
      (JSON.parse(String(e.facts)) as { webhook: { change: { key: string } } }).webhook.change.key,
  )

const remote = (h: Harness, path: string, init: RequestInit = {}) =>
  h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

interface Taken {
  bytes: Uint8Array
  sha: string
}

/** Each change's bundle, in order, as a host told of them would take it. */
async function bundles(from: Harness, keys: readonly string[]): Promise<Taken[]> {
  const out: Taken[] = []
  for (const key of keys) {
    const taken = await remote(from, `changes/${await runOf(from, key)}/bundle`)
    expect(taken.status, await taken.clone().text()).toBe(200)
    out.push({
      bytes: new Uint8Array(await taken.arrayBuffer()),
      sha: taken.headers.get('crombolo-sha256') as string,
    })
  }
  return out
}

/** Applies each bundle, in order. */
async function apply(to: Harness, taken: readonly Taken[]) {
  for (const t of taken) {
    const applied = await remote(to, 'changes', {
      method: 'PUT',
      body: t.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': t.sha, 'content-type': 'application/gzip' },
    })
    expect(applied.status, await applied.clone().text()).toBe(200)
  }
}

/** Closes a site: its databases are one on Postgres, so the next opens only once it has. */
async function closeSite(people: Record<string, Harness>) {
  for (const h of Object.values(people)) open.splice(open.indexOf(h), 1)
  await people.admin?.db.close()
}

describe(`an approved page arrives as the approval left it (${dialectUnderTest}, story 593)`, () => {
  const TIMED = workflowFile(
    'timed',
    'Timed sign-off',
    { publishersMaySkip: 'false', scheduling: 'true', unpublish: 'true' },
    stage('legal', 'legal'),
  )
  const state = async (h: Harness, key: string) =>
    (await h.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state

  test('a direct edit approved arrives published, and taken down arrives taken down', async () => {
    const { people, page, send, act, published } = await site(TIMED)
    const key = await page('Policy')
    await act((await send(key)).key, 'approve', people.legal)
    expect(await published(key)).toBe('Published')
    const up = await allAnnounced(people.admin)
    expect(up).toHaveLength(2)
    await act((await send(key, people.writer, 'unpublish')).key, 'approve', people.legal)
    // A host that took those takes the take-down's alone.
    const down = (await allAnnounced(people.admin)).slice(up.length)
    expect(down).toHaveLength(1)
    const [first, second] = [await bundles(people.admin, up), await bundles(people.admin, down)]
    await closeSite(people)

    const there = (await site(null)).people.admin
    await apply(there, first)
    expect(await state(there, key)).toBe('Published')
    await apply(there, second)
    expect(await state(there, key)).not.toBe('Published')
  })

  test('reverting an approval’s change takes the page down and leaves the writer’s change', async () => {
    const { people, page, send, act, published } = await site(TIMED)
    const key = await page('Policy')
    await act((await send(key)).key, 'approve', people.legal)
    const [edit, approval] = await allAnnounced(people.admin)
    const reverted = await people.admin.post(
      `${BACKOFFICE}/crombolo/api/changes/${await runOf(people.admin, approval as string)}/revert`,
      {},
    )
    expect(reverted.status, await reverted.clone().text()).toBe(200)
    expect(await published(key)).toBe('Draft')
    const changes = new ChangeRepository(people.admin.server.db)
    expect((await changes.byId(await runOf(people.admin, edit as string)))?.status).toBe('applied')
  })

  test('reverting an approval’s change to a live page serves what it served (story 594)', async () => {
    const { people, page, send, act, published } = await site(TIMED)
    const key = await page('Policy')
    await act((await send(key)).key, 'approve', people.legal)
    const docs = new DocumentRepository(people.admin.server.db)
    const live = async () => (await docs.byKeyPublished(key))?.values[0]?.value
    expect(await live()).toBe('Policy text')
    const saved = await people.writer.put(`${V1}/document/${key}`, {
      template: null,
      values: [{ alias: 'body', culture: null, segment: null, value: 'Changed' }],
      variants: [{ culture: null, segment: null, name: 'Policy' }],
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    await act((await send(key)).key, 'approve', people.legal)
    expect(await live()).toBe('Changed')
    const approval = (await allAnnounced(people.admin)).at(-1) as string
    const reverted = await people.admin.post(
      `${BACKOFFICE}/crombolo/api/changes/${await runOf(people.admin, approval)}/revert`,
      {},
    )
    expect(reverted.status, await reverted.clone().text()).toBe(200)
    expect(await live()).toBe('Policy text')
    // The writer's change stands, so their text is the draft again.
    const shown = await people.admin.json<{ values: Array<{ value: unknown }> }>(
      `${V1}/document/${key}`,
    )
    expect(shown.values[0]?.value).toBe('Changed')
    expect(await published(key)).toBe('PublishedPendingChanges')
  })

  test('where content is locked, the same workflow there does not ask again', async () => {
    const { people, page, send, act } = await site(TIMED)
    const [key, timed] = [await page('Policy'), await page('Launch')]
    await act((await send(key)).key, 'approve', people.legal)
    const at = new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000)
    const sent = await people.writer.post(`${API}/page/${timed}/send`, {
      action: 'publish',
      schedule: [{ culture: null, publishTime: at.toISOString() }],
      cultures: null,
    })
    await act(((await sent.json()) as View).key, 'approve', people.legal)
    const up = await allAnnounced(people.admin)
    await act((await send(key, people.writer, 'unpublish')).key, 'approve', people.legal)
    const down = (await allAnnounced(people.admin)).slice(up.length)
    const [first, second] = [await bundles(people.admin, up), await bundles(people.admin, down)]
    await closeSite(people)

    const there = (await site(TIMED)).people.admin
    there.server.config.contentEditing = 'locked'
    await apply(there, first)
    expect(await state(there, key)).toBe('Published')
    const times = await new DocumentRepository(there.server.db).schedules(timed)
    expect(times.map((s) => [s.action, s.date.toISOString()])).toEqual([
      ['Release', at.toISOString()],
    ])
    await apply(there, second)
    expect(await state(there, key)).not.toBe('Published')
    expect((await there.json<{ items: View[] }>(`${API}/waiting`)).items).toEqual([])
  })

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
    const published = await people.editor.call(`${V1}/document/${key}/publish`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
    })
    expect(published.status, await published.clone().text()).toBe(200)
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

  test('where content is locked, an approved change opened there to edit asks again', async () => {
    const { people, page, send, act } = await site(TIMED)
    const key = await page('Policy')
    await act((await send(key)).key, 'approve', people.legal)
    const taken = await bundles(people.admin, await allAnnounced(people.admin))
    await closeSite(people)

    const there = (await site(TIMED)).people.admin
    there.server.config.contentEditing = 'locked'
    let into = ''
    for (const t of taken) {
      const staged = await remote(there, `changes?stage=true${into ? `&into=${into}` : ''}`, {
        method: 'PUT',
        body: t.bytes as Uint8Array<ArrayBuffer>,
        headers: { 'crombolo-sha256': t.sha, 'content-type': 'application/gzip' },
      })
      expect(staged.status, await staged.clone().text()).toBe(200)
      into = ((await staged.json()) as { workspace: string }).workspace
    }
    const api = `${BACKOFFICE}/crombolo/api/workspaces/${into}`
    expect((await there.post(`${api}/editable`, {})).status).toBe(200)
    // Story 664: opened to work in, it is a workspace a workflow covers: sent for approval.
    const merged = await there.post(`${api}/merge`, { accept: [] })
    expect(merged.status).toBe(409)
    expect(await merged.text()).toContain('A workflow covers this workspace: send it for approval.')
    const sent = await there.post(`${api}/send`, { accept: [] })
    expect(sent.status, await sent.clone().text()).toBe(201)
    expect(((await sent.json()) as { state: string }).state).toBe('waiting')
    // Nothing of it is in Main until it is approved.
    expect((await there.call(`${V1}/document/${key}`)).status).toBe(404)
  })

  test('a timed approval arrives with its times', async () => {
    const { people, page, act } = await site(TIMED)
    const key = await page('Launch')
    const at = new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000)
    const sent = await people.writer.post(`${API}/page/${key}/send`, {
      action: 'publish',
      schedule: [{ culture: null, publishTime: at.toISOString() }],
      cultures: null,
    })
    await act(((await sent.json()) as View).key, 'approve', people.legal)
    const taken = await bundles(people.admin, await allAnnounced(people.admin))
    await closeSite(people)

    const there = (await site(null)).people.admin
    await apply(there, taken)
    const shown = await new DocumentRepository(there.server.db).schedules(key)
    expect(shown.map((s) => [s.action, s.date.toISOString()])).toEqual([
      ['Release', at.toISOString()],
    ])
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
  (await by.json<{ request: View }>(`${API}/request/${request}`)).request.stages
    .filter((s) => s.state === 'waiting')
    .map((s) => s.alias)
    .sort()

describe(`a branching workflow's other shapes (${dialectUnderTest}, story 705)`, () => {
  test('two end stages and no join: it is approved only once both have', async () => {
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
    expect((await act(sent.key, 'approve', people.brand)).status).toBe(409)
  })

  test('the join sends it back to a stage before the split: every stage runs again', async () => {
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
    const hold = await holdRow('SELECT id FROM approval_request WHERE key = ? FOR NO KEY UPDATE', [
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
      const now = (await people.admin.json<{ request: View }>(`${API}/request/${sent.key}`)).request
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
