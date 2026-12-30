/**
 * Story 664: a workspace sent for approval as one request. Every workflow covering it runs
 * side by side; while it waits the workspace is read only; its sender withdraws it; any
 * workflow sending it back sends all of it back; the last approval rehearses the merge again
 * and merges it as its sender, now or with what it publishes scheduled for a time.
 * Story 665: its approval stands in for its sender's Publish on the pages it covers.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { previewWorkspaceMerge } from '@crombolo/content'
import { DocumentPermissions as D, INBOX_SECTION } from '@crombolo/core'
import {
  ChangeRepository,
  ContentTypeRepository,
  UserGroupRepository,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  exportSite,
  extractTarball,
  installBundleContent,
  REMOTE_API_PATH,
  workspaceCoverage,
} from '@crombolo/server'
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
import { timeHeldInWorkspace } from './support/page-times.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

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

const workflow = (alias: string, name: string, typeAlias: string, group: string) =>
  `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  publishersMaySkip: false,
  scheduling: true,
  stages: [{ alias: '${group}', name: '${name} stage', approvers: ['${group}'], sendBack: 'editor' }],
})
`

/** Legal, covering a leaflet's take-down as well as its publish. */
const LEAFLETS = `import { workflow } from '@crombolo/crombolo/schema'
import { leaflet } from '../../components/content-types/leaflet.type.ts'

export const leafletReview = workflow({
  name: 'Leaflets',
  appliesTo: { contentTypes: [leaflet] },
  publishersMaySkip: false,
  unpublish: true,
  stages: [{ alias: 'legal', name: 'Leaflets stage', approvers: ['legal'], sendBack: 'editor' }],
})
`

/** Legal, then Brand, which sends back to Legal. */
const TWO_STAGES = `import { workflow } from '@crombolo/crombolo/schema'
import { guide } from '../../components/content-types/guide.type.ts'

export const guideReview = workflow({
  name: 'Guide',
  appliesTo: { contentTypes: [guide] },
  publishersMaySkip: false,
  stages: [
    { alias: 'first', name: 'First', approvers: ['legal'], next: ['second'], sendBack: 'editor' },
    { alias: 'second', name: 'Second', approvers: ['brand'], next: [], sendBack: 'first' },
  ],
})
`

interface Shown {
  key: string
  state: string
  outcome: string | null
  changeKey: string | null
  publishAt: string | null
  workspace: { key: string; name: string }
  sentBy: { name: string }
  workflows: Array<{
    workflow: { alias: string; name: string }
    state: string
    waitingOn: string[]
    history: Array<{ kind: string; by: { name: string } | null; comment: string | null }>
  }>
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

async function site(files: Record<string, string> = {}, extraGroups: string[] = []) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-requests-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': type('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/notice.type.ts': type('notice', 'Notice'),
    'components/content-types/notice.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': type('note', 'Note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/workflows/legalReview.ts': workflow('legalReview', 'Legal', 'policy', 'legal'),
    'components/workflows/brandReview.ts': workflow('brandReview', 'Brand', 'notice', 'brand'),
    'components/content-types/guide.type.ts': type('guide', 'Guide'),
    'components/content-types/guide.tsx': 'export default () => <main />\n',
    'components/workflows/guideReview.ts': TWO_STAGES,
    'components/content-types/leaflet.type.ts': type('leaflet', 'Leaflet'),
    'components/content-types/leaflet.tsx': 'export default () => <main />\n',
    'components/workflows/leafletReview.ts': LEAFLETS,
    ...files,
  })
  const admin = await signedInServer({
    eachPublished: true,
    // Story 669: its pages are made in Main, as a site an upgrade finds has them.
    server: { asBefore669: true },
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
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
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  for (const alias of ['legal', 'brand', ...extraGroups])
    expect(
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias,
        name: alias,
        sections: [...writer.sections],
      }),
    ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    other: await signInAsGroup(admin, 'editor', 'other@example.com'),
    legal: await signInAsGroup(admin, 'legal'),
    brand: await signInAsGroup(admin, 'brand'),
  }
  open.push(people.editor, people.other, people.legal, people.brand)
  const also: Record<string, Harness> = {}
  for (const alias of extraGroups) {
    also[alias] = await signInAsGroup(admin, alias)
    open.push(also[alias])
  }
  const types = new ContentTypeRepository(db)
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
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  /** A page in Main, saved, not published. */
  const page = async (typeAlias: string, name: string) => {
    const made = await ok(
      await call(admin, 'POST', `${V1}/document`, {
        documentType: { id: (await types.byAlias(typeAlias))?.key },
        template: null,
        parent: null,
        values: values(`${name} first`),
        variants: [{ culture: null, segment: null, name }],
      }),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  const edit = (key: string, text: string, workspace?: string, who: Harness = people.editor) =>
    call(
      who,
      'PUT',
      `${V1}/document/${key}`,
      {
        template: null,
        values: values(text),
        variants: [{ culture: null, segment: null, name: text.split(' ')[0] as string }],
      },
      workspace,
    )
  const publish = async (key: string, workspace: string) => bringBack(people.editor, key, workspace)
  /** The editor's workspace with each page changed and going live with it. */
  const workspace = async (name: string, pages: Array<[string, string]>) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    for (const [page, text] of pages) {
      await ok(await edit(page, text, key))
      await publish(page, key)
    }
    return key
  }
  /** What a merge would ask to be accepted: a page Main never published, here. */
  const findings = async (key: string) =>
    (
      await people.editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/publish`)
    ).findings.map((f) => f.id)
  const send = async (
    key: string,
    body: Record<string, unknown> = {},
    who: Harness = people.editor,
  ) => call(who, 'POST', `${WORKSPACES}/${key}/send`, { accept: await findings(key), ...body })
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
  const viewOf = async (key: string) =>
    await people.editor.json<{
      sent: boolean
      state: string
      mayPublish: boolean
      covered: boolean
    }>(`${WORKSPACES}/${key}`)
  const request = async (key: string) =>
    await people.editor.json<{ request: Shown | null; past: Shown[] }>(
      `${WORKSPACES}/${key}/request`,
    )
  /** A page as Main has it: its body, and whether it is published. */
  const inMain = async (key: string) => {
    const doc = await admin.json<{
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ state: string }>
    }>(`${V1}/document/${key}`)
    return {
      body: doc.values.find((v) => v.alias === 'body')?.value,
      state: doc.variants[0]?.state,
    }
  }
  /** Story 783: the pages a workspace's `WorkspaceMerged` event names. */
  const mergedPages = async (key: string) =>
    (
      await db.q
        .selectFrom('content_event')
        .select('facts')
        .where('entity_type', '=', 'Workspace')
        .where('kind', '=', 'workspace-merged')
        .execute()
    )
      .map(
        (e) =>
          (JSON.parse(String(e.facts)) as { webhook: { key: string; pages?: unknown } }).webhook,
      )
      .filter((w) => w.key === key)
      .map((w) => w.pages)
  const audit = async (key: string) =>
    (
      await db.q
        .selectFrom('audit_entry')
        .select(['action', 'detail'])
        .where('entity_key', '=', key)
        .orderBy('id')
        .execute()
    ).map((a) => a.action)
  return {
    admin,
    db,
    people,
    also,
    call,
    ok,
    page,
    edit,
    workspace,
    send,
    findings,
    decide,
    remote,
    viewOf,
    request,
    inMain,
    audit,
    mergedPages,
  }
}

const inAnHour = () => new Date(Date.now() + 3600_000)

describe(`a workspace sent for approval (${dialectUnderTest}, story 664)`, () => {
  test('two workflows side by side: both approve, and the last approval merges it as its sender', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const banner = await s.page('notice', 'Banner')
    const key = await s.workspace('Spring sale', [
      [privacy, 'Privacy new'],
      [banner, 'Banner new'],
    ])
    const found = (await new WorkspaceRepository(s.db).byKey(key)) as Workspace
    const coverage = await workspaceCoverage(
      s.db,
      found,
      await previewWorkspaceMerge(s.db, undefined, found),
    )
    expect(coverage.workflows.map((w) => w.workflow.name).sort()).toEqual(['Brand', 'Legal'])
    expect(coverage.workflows.flatMap((w) => w.items.map((i) => i.does)).sort()).toEqual([
      ['change', 'publish'],
      ['change', 'publish'],
    ])
    expect(coverage.uncovered).toEqual([])

    const sent = (await (await s.ok(await s.send(key, { note: 'Ready' }), 201)).json()) as Shown
    expect(sent.state).toBe('waiting')
    expect(sent.workflows.map((w) => [w.workflow.name, w.state]).sort()).toEqual([
      ['Brand', 'waiting'],
      ['Legal', 'waiting'],
    ])
    expect((await s.viewOf(key)).sent).toBe(true)
    // It waits beside the pages, for those who decide it.
    const listed = (await (
      await s.remote(s.people.legal, 'GET', 'approvals?mine=true')
    ).json()) as {
      workspaces: Shown[]
    }
    expect(listed.workspaces.map((r) => r.workspace.name)).toEqual(['Spring sale'])

    const legal = (await (
      await s.ok(await s.decide(s.people.legal, 'Spring sale', 'approve'))
    ).json()) as Shown
    expect(legal.state).toBe('waiting')
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    // Legal has nothing left to decide.
    expect((await s.decide(s.people.legal, 'Spring sale', 'approve')).status).toBe(403)

    const merged = (await (
      await s.ok(await s.decide(s.people.brand, key, 'approve'))
    ).json()) as Shown
    expect(merged.state).toBe('published')
    expect(merged.changeKey).toBeTruthy()
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
    expect(await s.inMain(banner)).toEqual({ body: 'Banner new', state: 'Published' })
    expect((await s.viewOf(key)).state).toBe('published')
    // Story 783: its event says each page was published.
    expect(await s.mergedPages(key)).toEqual([
      [
        { key: privacy, name: 'Privacy', did: 'published' },
        { key: banner, name: 'Banner', did: 'published' },
      ],
    ])
    // The change it made records each workflow and who approved it.
    const changes = new ChangeRepository(s.db)
    const change = (await changes.list(0, 10)).items.find((c) => c.key === merged.changeKey)
    expect(change?.approvals?.map((a) => [a.workflow, a.approvedBy.length]).sort()).toEqual([
      ['Brand', 1],
      ['Legal', 1],
    ])
    const audited = await s.audit(key)
    expect(audited).toContain('Sent for approval')
    expect(audited).toContain('Published on approval')
    expect(audited).toContain('Publish')
    expect(audited.filter((a) => a === 'Approved')).toHaveLength(2)
  })

  test('one open at the upgrade tells its approvers which pages now go live, and the last approval publishes them (story 793)', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Spring sale', [[privacy, 'Privacy new']])
    const type = await new ContentTypeRepository(s.db).byAlias('policy')
    const made = await s.ok(
      await s.call(
        s.people.editor,
        'POST',
        `${V1}/document`,
        {
          documentType: { id: type?.key },
          template: null,
          parent: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'Returns first' }],
          variants: [{ culture: null, segment: null, name: 'Returns' }],
        },
        key,
      ),
      201,
    )
    const returns = made.headers.get('umb-generated-resource') as string
    await s.db.q
      .updateTable('workspace')
      .set({ now_live: JSON.stringify({ pages: [returns] }) })
      .where('key', '=', key)
      .execute()
    await s.ok(await s.send(key), 201)
    expect((await s.request(key)).request).toMatchObject({ nowLive: ['Returns'] })
    const shown = (await (
      await s.remote(s.people.legal, 'GET', `approvals/workspaces/${key}`)
    ).json()) as { nowLive?: string[] }
    expect(shown.nowLive).toEqual(['Returns'])
    await s.ok(await s.decide(s.people.legal, key, 'approve'))
    expect(await s.inMain(returns)).toEqual({ body: 'Returns first', state: 'Published' })
    expect((await s.request(key)).past[0]).not.toHaveProperty('nowLive')
  })

  test('any workflow sending it back sends all of it back, and it opens again', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const banner = await s.page('notice', 'Banner')
    const key = await s.workspace('Launch', [
      [privacy, 'Privacy new'],
      [banner, 'Banner new'],
    ])
    await s.ok(await s.send(key), 201)
    await s.ok(await s.decide(s.people.legal, 'Launch', 'approve'))
    const back = (await (
      await s.ok(await s.decide(s.people.brand, 'Launch', 'send-back', { note: 'Wrong colour' }))
    ).json()) as Shown
    expect(back.state).toBe('sent-back')
    expect(back.outcome).toContain('Wrong colour')
    expect(back.workflows.every((w) => w.state !== 'waiting')).toBe(true)
    expect((await s.viewOf(key)).sent).toBe(false)
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    // Open again: it is changed and sent once more.
    await s.ok(await s.edit(banner, 'Banner fixed', key))
    const again = (await (await s.ok(await s.send(key), 201)).json()) as Shown
    expect(again.workflows.every((w) => w.state === 'waiting')).toBe(true)
    expect((await s.request(key)).past.map((r) => r.state)).toEqual(['sent-back'])
    expect(await s.audit(key)).toContain('Sent back')
  })

  test('sent back to an earlier stage, it keeps waiting and stays read only', async () => {
    const s = await site()
    const guide = await s.page('guide', 'Howto')
    const key = await s.workspace('Guides', [[guide, 'Howto new']])
    await s.ok(await s.send(key), 201)
    await s.ok(await s.decide(s.people.legal, 'Guides', 'approve'))
    const back = (await (
      await s.ok(await s.decide(s.people.brand, 'Guides', 'send-back', { note: 'Again' }))
    ).json()) as Shown
    expect(back.state).toBe('waiting')
    expect(back.workflows[0]?.waitingOn).toEqual(['first'])
    expect((await s.viewOf(key)).sent).toBe(true)
    expect((await s.edit(guide, 'Howto later', key)).status).toBe(409)
    await s.ok(await s.decide(s.people.legal, 'Guides', 'approve'))
    const merged = (await (
      await s.ok(await s.decide(s.people.brand, 'Guides', 'approve'))
    ).json()) as Shown
    expect(merged.state).toBe('published')
    expect((await s.inMain(guide)).body).toBe('Howto new')
  })

  test('while it waits it is read only; only its sender withdraws it', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Frozen', [[privacy, 'Privacy new']])
    await s.ok(await s.send(key), 201)
    expect((await s.send(key)).status).toBe(409)
    // Story 668: the marks say so, for the banner and the read-only screens.
    const marks = async () =>
      await s.people.editor.json<{ sent: boolean; readOnly: boolean }>(`${WORKSPACES}/${key}/marks`)
    expect(await marks()).toMatchObject({ sent: true, readOnly: true })

    const refused = async (response: Response) => {
      expect(response.status, await response.clone().text()).toBe(409)
      expect(await response.text()).toContain("Waiting for approval, so it can't be changed.")
    }
    await refused(await s.edit(privacy, 'Privacy later', key))
    await refused(
      await s.call(
        s.people.editor,
        'POST',
        `${V1}/document`,
        {
          documentType: { id: (await new ContentTypeRepository(s.db).byAlias('note'))?.key },
          template: null,
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name: 'Extra' }],
        },
        key,
      ),
    )
    await refused(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/publish`, {}))
    await refused(await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`))
    await refused(
      await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}/changes`, { page: privacy }),
    )
    // Its name is not what is approved.
    await s.ok(
      await s.call(s.people.editor, 'PATCH', `${WORKSPACES}/${key}`, { description: 'Waiting' }),
    )

    // A member who did not send it does not withdraw it.
    const otherKey = (await s.people.other.json<{ id: string }>(`${V1}/user/current`)).id
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/members`, { userKey: otherKey }),
    )
    const notTheirs = await s.call(s.people.other, 'POST', `${WORKSPACES}/${key}/withdraw`)
    expect(notTheirs.status).toBe(403)
    expect(await notTheirs.text()).toContain('Only the person who sent it can withdraw it.')
    const withdrawn = (await (
      await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/withdraw`))
    ).json()) as Shown
    expect(withdrawn.state).toBe('withdrawn')
    expect(withdrawn.workflows.map((w) => w.state)).toEqual(['withdrawn'])
    expect((await s.viewOf(key)).sent).toBe(false)
    expect(await marks()).toMatchObject({ sent: false, readOnly: false })
    await s.ok(await s.edit(privacy, 'Privacy later', key))
    expect((await s.decide(s.people.legal, 'Frozen', 'approve')).status).toBe(404)
    expect(await s.audit(key)).toContain('Withdrew approval request')
  })

  test('Main changing while it waits sends it back at the last approval, naming the conflict', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Stale', [[privacy, 'Privacy new']])
    await s.ok(await s.send(key), 201)
    await s.ok(await s.edit(privacy, 'Privacy main', undefined, s.admin))
    const decided = (await (
      await s.ok(await s.decide(s.people.legal, 'Stale', 'approve'))
    ).json()) as Shown
    expect(decided.state).toBe('sent-back')
    expect(decided.outcome).toContain('Main changed while it waited')
    expect((await s.inMain(privacy)).body).toBe('Privacy main')
    expect((await s.viewOf(key)).sent).toBe(false)
  })

  test('a time on the request: its last approval schedules it, and nothing is live (story 788)', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Timed', [[privacy, 'Privacy new']])
    const at = inAnHour()
    const sent = (await (
      await s.ok(await s.send(key, { at: at.toISOString() }), 201)
    ).json()) as Shown
    expect(sent.publishAt).toBe(at.toISOString())
    expect((await s.send(key, { at: '2001-01-01T00:00:00Z' })).status).toBe(409)
    const decided = (await (
      await s.ok(await s.decide(s.people.legal, 'Timed', 'approve'))
    ).json()) as Shown
    expect(decided).toMatchObject({ state: 'approved', publishAt: at.toISOString() })
    expect(await s.mergedPages(key)).toEqual([])
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    await s.admin.server.runScheduledWorkspaces(new Date(at.getTime() + 1000))
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
  })

  test('a time in the past is refused', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Late', [[privacy, 'Privacy new']])
    const response = await s.send(key, { at: '2001-01-01T00:00:00Z' })
    expect(response.status).toBe(400)
    expect(await response.text()).toContain('Pick a time in the future.')
  })

  test('a workspace no workflow covers is not sent: it merges as now', async () => {
    const s = await site()
    const note = await s.page('note', 'Memo')
    const key = await s.workspace('Plain', [[note, 'Memo new']])
    expect(await s.viewOf(key)).toMatchObject({ covered: false, mayPublish: true })
    const response = await s.send(key)
    expect(response.status).toBe(409)
    expect(await response.text()).toContain(
      'No workflow covers this workspace: publish it instead.',
    )
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/publish`, {
        accept: await s.findings(key),
      }),
    )
    expect(await s.inMain(note)).toEqual({ body: 'Memo new', state: 'Published' })
  })

  test('a workspace a workflow covers is not merged directly: it is sent for approval', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const note = await s.page('note', 'Memo')
    const covered = await s.workspace('Covered', [[privacy, 'Privacy new']])
    const plain = await s.workspace('Plain', [[note, 'Memo new']])
    expect(await s.viewOf(covered)).toMatchObject({ covered: true, mayPublish: false })
    const listed = await s.people.editor.json<{
      items: Array<{ key: string; covered: boolean; mayPublish: boolean }>
    }>(WORKSPACES)
    expect(listed.items.find((w) => w.key === covered)).toMatchObject({
      covered: true,
      mayPublish: false,
    })
    expect(listed.items.find((w) => w.key === plain)).toMatchObject({
      covered: false,
      mayPublish: true,
    })
    const preview = await s.people.editor.json<{ mayPublish: boolean; refusals: string[] }>(
      `${WORKSPACES}/${covered}/publish`,
    )
    expect(preview.mayPublish).toBe(false)
    expect(preview.refusals).toContain('A workflow covers this workspace: send it for approval.')

    const one = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${covered}/publish`, {
      accept: await s.findings(covered),
    })
    expect(one.status).toBe(409)
    expect(((await one.json()) as { message: string }).message).toBe(
      'A workflow covers this workspace: send it for approval.',
    )
    // Merged together with one no workflow covers, neither goes.
    const both = await s.call(s.people.editor, 'POST', `${WORKSPACES}/publish`, {
      workspaces: [plain, covered],
      accept: [...(await s.findings(covered)), ...(await s.findings(plain))],
    })
    expect(both.status).toBe(409)
    expect(((await both.json()) as { message: string }).message).toBe(
      'In "Covered": A workflow covers this workspace: send it for approval.',
    )
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    expect((await s.inMain(note)).body).toBe('Memo first')

    // Sent and approved, its merge is made.
    await s.ok(await s.send(covered), 201)
    const merged = (await (
      await s.ok(await s.decide(s.people.legal, 'Covered', 'approve'))
    ).json()) as Shown
    expect(merged.state).toBe('published')
    expect((await s.inMain(privacy)).body).toBe('Privacy new')
  })
})

describe(`approval stands in for Publish when a workspace is sent (${dialectUnderTest}, story 665)`, () => {
  const PAGES = ['Umb.Section.Content', 'Crombolo.Section.Pages']
  const WRITES = [D.Read, D.Update, D.PropertyValueWrite]
  type Site = Awaited<ReturnType<typeof site>>
  /** A group with these page verbs, from `start` when given, and one person in it. */
  const writer = async (s: Site, alias: string, verbs: string[], start: string | null = null) => {
    const body = (granted: string[]) => ({
      name: alias,
      alias,
      sections: PAGES,
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: start === null,
      documentStartNode: start ? { id: start } : null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: true,
      elementStartNode: null,
      fallbackPermissions: granted,
      permissions: [],
    })
    const made = await s.admin.post(`${V1}/user-group`, body(verbs))
    expect(made.status, await made.clone().text()).toBe(201)
    const id = made.headers.get('umb-generated-resource') as string
    const who = await signInAsGroup(s.admin, alias)
    open.push(who)
    const key = (await who.json<{ id: string }>(`${V1}/user/current`)).id
    /** The group's verbs changed to these. */
    const regrant = async (granted: string[]) =>
      s.ok(await s.admin.put(`${V1}/user-group/${id}`, body(granted)))
    return { who, key, regrant }
  }
  /** A workspace the administrator makes, with `member` in it. */
  const shared = async (s: Site, name: string, member: string) => {
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    await s.ok(await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/members`, { userKey: member }))
    return key
  }
  const inWorkspace = (s: Site, who: Harness, key: string) => ({
    edit: async (page: string, text: string) => s.ok(await s.edit(page, text, key, who)),
    bringBack: (page: string) => bringBack(who, page, key),
    schedule: (page: string, schedule: { publishTime: string }) =>
      timeHeldInWorkspace(s.db, key, page, schedule.publishTime),
    unpublish: async (page: string) =>
      s.ok(await s.call(who, 'PUT', `${V1}/document/${page}/unpublish`, {}, key)),
  })
  /** A publish, take-down or schedule as `who` asks it, in a workspace or in Main. */
  const asked = (s: Site, who: Harness, page: string, act: string, key?: string) =>
    s.call(
      who,
      'PUT',
      `${V1}/document/${page}/${act}`,
      act === 'publish' ? { publishSchedules: [{ culture: null }] } : {},
      key,
    )
  const sendAs = async (s: Site, who: Harness, key: string, body: Record<string, unknown> = {}) => {
    const { findings } = await who.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    return s.call(who, 'POST', `${WORKSPACES}/${key}/send`, {
      accept: findings.map((f) => f.id),
      ...body,
    })
  }
  const sent = async (s: Site, key: string) =>
    (await s.admin.json<{ sent: boolean }>(`${WORKSPACES}/${key}`)).sent
  const refusalOf = async (response: Response) => {
    const said = (await response.json()) as {
      message: string
      blockers?: string[]
      workflows?: unknown[]
      asksSender?: boolean
      toAccept?: unknown[]
    }
    return { status: response.status, ...said }
  }
  /** Published in Main through its workflow: sent in a workspace and approved (story 692). */
  const publishInMain = async (s: Site, page: string) => {
    const key = await s.workspace(`Publish ${crypto.randomUUID().slice(0, 8)}`, [
      [page, String((await s.inMain(page)).body ?? 'Text')],
    ])
    await s.ok(await s.send(key), 201)
    await s.ok(await s.decide(s.people.legal, key, 'approve'))
    expect((await s.inMain(page)).state).toBe('Published')
  }

  test('a writer without Publish sends a page a workflow covers: it merges and publishes on approval', async () => {
    aboutMain('1123')
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const w = await writer(s, 'savers', WRITES)
    const key = await shared(s, 'Mine', w.key)
    const here = inWorkspace(s, w.who, key)
    await here.edit(privacy, 'Privacy new')
    // In the workspace the approval stands in for Publish; in Main it does not.
    await here.bringBack(privacy)
    expect((await asked(s, w.who, privacy, 'publish')).status).toBe(403)

    // Checked, nothing sent.
    const checked = await s.ok(await sendAs(s, w.who, key, { check: true }))
    // Story 668: with what each covers here, as the send view lists it.
    expect(await checked.json()).toEqual({
      workflows: [
        {
          alias: 'legalReview',
          name: 'Legal',
          items: [{ kind: 'page', key: privacy, name: 'Privacy', does: expect.any(Array) }],
          maySkip: false,
        },
      ],
      asksSender: false,
      toAccept: [expect.objectContaining({ kind: 'publishes-shared-draft' })],
    })
    expect(await sent(s, key)).toBe(false)

    await s.ok(await sendAs(s, w.who, key), 201)
    const merged = (await (
      await s.ok(await s.decide(s.people.legal, 'Mine', 'approve'))
    ).json()) as Shown
    expect(merged.state, merged.outcome ?? '').toBe('published')
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
  })

  test('a page no workflow covers still needs Publish; a change they may not make is named', async () => {
    aboutMain('1123')
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const memo = await s.page('note', 'Memo')
    const cookies = await s.page('policy', 'Cookies')
    const w = await writer(s, 'savers', WRITES)
    const key = await shared(s, 'Mixed', w.key)
    const here = inWorkspace(s, w.who, key)
    await here.edit(privacy, 'Privacy new')
    await here.bringBack(privacy)
    await here.edit(memo, 'Memo new')
    // No workflow covers Memo: publishing it needs Publish, in the workspace too.
    const back = await s.call(
      w.who,
      'POST',
      `${BACKOFFICE}/crombolo/api/publishing/bring-back`,
      { page: memo },
      key,
    )
    expect(await back.json()).toMatchObject({ outcome: 'refused', kind: 'forbidden' })
    await inWorkspace(s, s.admin, key).bringBack(memo)
    const refused = await refusalOf(await sendAs(s, w.who, key))
    expect(refused).toEqual({
      status: 403,
      message: 'You may not make every change it holds.',
      blockers: ['You can’t publish Memo'],
      asksSender: false,
      toAccept: [expect.any(Object), expect.any(Object)],
      // Story 668: who it would go to, beside what to settle; Memo is no workflow's.
      workflows: [
        {
          alias: 'legalReview',
          name: 'Legal',
          items: [{ kind: 'page', key: privacy, name: 'Privacy', does: expect.any(Array) }],
          maySkip: false,
        },
      ],
    })
    // The check answers the same.
    expect(await refusalOf(await sendAs(s, w.who, key, { check: true }))).toEqual({
      ...refused,
      toAccept: [expect.any(Object), expect.any(Object)],
    })
    expect(await sent(s, key)).toBe(false)

    // Someone starting at Privacy may not change Cookies at all.
    const started = await writer(s, 'started', WRITES, privacy)
    const other = await shared(s, 'Outside', started.key)
    const there = inWorkspace(s, s.admin, other)
    await there.edit(privacy, 'Privacy again')
    await there.edit(cookies, 'Cookies new')
    expect((await refusalOf(await sendAs(s, started.who, other))).blockers).toEqual([
      'You may not make these changes to the page "Cookies".',
    ])
  })

  test('a take-down needs Unpublish unless its workflow covers take-downs', async () => {
    aboutMain('1123')
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const terms = await s.page('policy', 'Terms')
    const leaflet = await s.page('leaflet', 'Flyer')
    for (const page of [privacy, leaflet]) await publishInMain(s, page)
    const w = await writer(s, 'savers', WRITES)

    // Legal does not cover taking a policy down.
    const key = await shared(s, 'Down', w.key)
    const here = inWorkspace(s, w.who, key)
    await here.edit(terms, 'Terms new')
    await here.bringBack(terms)
    expect((await asked(s, w.who, privacy, 'unpublish', key)).status).toBe(403)
    await inWorkspace(s, s.admin, key).unpublish(privacy)
    expect((await refusalOf(await sendAs(s, w.who, key))).blockers).toEqual([
      'You may not make these changes to the page "Privacy".',
    ])

    // Leaflets does: it is sent, and taken down on approval.
    const flyer = await shared(s, 'Flyer down', w.key)
    await inWorkspace(s, w.who, flyer).unpublish(leaflet)
    expect((await asked(s, w.who, leaflet, 'unpublish')).status).toBe(403)
    await s.ok(await sendAs(s, w.who, flyer), 201)
    const merged = (await (
      await s.ok(await s.decide(s.people.legal, 'Flyer down', 'approve'))
    ).json()) as Shown
    expect(merged.state, merged.outcome ?? '').toBe('published')
    expect((await s.inMain(leaflet)).state).not.toBe('Published')
  })

  test('a schedule on a covered page is sent and set on approval without Publish', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const w = await writer(s, 'savers', WRITES)
    const key = await shared(s, 'Later', w.key)
    const here = inWorkspace(s, w.who, key)
    const at = inAnHour()
    await here.edit(privacy, 'Privacy new')
    await here.schedule(privacy, { publishTime: at.toISOString() })
    await s.ok(await sendAs(s, w.who, key), 201)
    const merged = (await (
      await s.ok(await s.decide(s.people.legal, 'Later', 'approve'))
    ).json()) as Shown
    expect(merged.state, merged.outcome ?? '').toBe('published')
    expect((await s.inMain(privacy)).state).not.toBe('Published')
    await s.admin.server.jobs.runScheduledPublishing(new Date(at.getTime() + 1000))
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
  })

  test('a workspace holding only a schedule on a covered page is sent, and set on approval', async () => {
    aboutMain('1122')
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const w = await writer(s, 'savers', WRITES)
    const key = await shared(s, 'Only later', w.key)
    const at = inAnHour()
    await inWorkspace(s, w.who, key).schedule(privacy, { publishTime: at.toISOString() })
    const checked = await s.ok(await sendAs(s, w.who, key, { check: true }))
    expect(await checked.json()).toEqual({
      asksSender: false,
      toAccept: [],
      workflows: [
        {
          alias: 'legalReview',
          name: 'Legal',
          items: [{ kind: 'page', key: privacy, name: 'Privacy', does: ['publish'] }],
          maySkip: false,
        },
      ],
    })
    await s.ok(await sendAs(s, w.who, key), 201)
    const merged = (await (
      await s.ok(await s.decide(s.people.legal, 'Only later', 'approve'))
    ).json()) as Shown
    expect(merged.state, merged.outcome ?? '').toBe('published')
    expect((await s.inMain(privacy)).state).not.toBe('Published')
    await s.admin.server.jobs.runScheduledPublishing(new Date(at.getTime() + 1000))
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy first', state: 'Published' })
  })

  test('a sender who lost a permission while it waited has it sent back, naming it', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const w = await writer(s, 'savers', WRITES)
    const key = await shared(s, 'Lost', w.key)
    const here = inWorkspace(s, w.who, key)
    await here.edit(privacy, 'Privacy new')
    await here.bringBack(privacy)
    await s.ok(await sendAs(s, w.who, key), 201)
    await w.regrant([D.Read])
    const decided = (await (
      await s.ok(await s.decide(s.people.legal, 'Lost', 'approve'))
    ).json()) as Shown
    expect(decided.state).toBe('sent-back')
    expect(decided.outcome).toMatch(
      /^Approved, but .+ can no longer make all of its changes: You may not make these changes to the page "Privacy"\.$/,
    )
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    expect(await sent(s, key)).toBe(false)
  })

  test('someone it is only shown to cannot send it', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Shown', [[privacy, 'Privacy new']])
    await s.db.q
      .updateTable('workspace')
      .set({ visibility: 'editors' })
      .where('key', '=', key)
      .execute()
    expect((await s.people.other.call(`${WORKSPACES}/${key}`)).status).toBe(200)
    for (const body of [{}, { check: true }])
      expect([403, 404]).toContain((await s.send(key, body, s.people.other)).status)
    expect((await s.request(key)).request).toBeNull()
  })
})

describe(`a workflow changed in Main reaches a waiting workspace (${dialectUnderTest}, story 674)`, () => {
  const WORKFLOWS = `${BACKOFFICE}/crombolo/api/approvals/workflows`
  /** Main's Legal workflow, changed by `change`, saved with the workspace's header ignored. */
  const changeLegal = async (
    s: Awaited<ReturnType<typeof site>>,
    workspace: string,
    change: (w: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const listed = await s.admin.json<{ items: Array<Record<string, unknown>> }>(WORKFLOWS)
    const legal = listed.items.find((w) => w.alias === 'legalReview') as Record<string, unknown>
    return s.ok(
      await s.call(
        s.admin,
        'PUT',
        `${WORKFLOWS}/legalReview`,
        { workflow: change(legal) },
        workspace,
      ),
    )
  }

  test('restart: its part starts again under the new stages, and is decided by them', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Restarted', [[privacy, 'Privacy new']])
    await s.ok(await s.send(key), 201)
    await changeLegal(s, key, (w) => ({
      ...w,
      onChange: 'restart',
      stages: [
        { alias: 'brand', name: 'Brand now', approvers: ['brand'], next: [], sendBack: 'editor' },
      ],
    }))
    const shown = (await s.request(key)).request as Shown
    expect(shown.state).toBe('waiting')
    expect(shown.workflows[0]?.history.map((h) => h.kind)).toContain('restarted')
    expect(shown.workflows[0]?.waitingOn).toEqual(['brand'])
    expect((await s.decide(s.people.legal, key, 'approve')).status).toBe(403)
    const merged = (await (
      await s.ok(await s.decide(s.people.brand, key, 'approve'))
    ).json()) as Shown
    expect(merged.state).toBe('published')
    expect((await s.inMain(privacy)).body).toBe('Privacy new')
  })

  test('withdraw: the whole request is withdrawn, and the workspace may be sent again', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const banner = await s.page('notice', 'Banner')
    const key = await s.workspace('Withdrawn', [
      [privacy, 'Privacy new'],
      [banner, 'Banner new'],
    ])
    await s.ok(await s.send(key), 201)
    await changeLegal(s, key, (w) => ({ ...w, name: 'Legal again', onChange: 'withdraw' }))
    const { request, past } = await s.request(key)
    expect(request).toBeNull()
    expect(past[0]?.state).toBe('withdrawn')
    expect(past[0]?.outcome).toBe('Withdrawn: the workflow "Legal again" changed.')
    expect(past[0]?.workflows.map((w) => w.state)).toEqual(['withdrawn', 'withdrawn'])
    expect((await s.viewOf(key)).sent).toBe(false)
    await s.ok(await s.send(key), 201)
  })

  test("a whole site's file replacing Main's workflow applies its onChange (story 689)", async () => {
    const changed = workflow('legalReview', 'Legal again', 'policy', 'legal').replace(
      'scheduling: true,',
      "scheduling: true,\n  onChange: 'withdraw',",
    )
    const source = await site({ 'components/workflows/legalReview.ts': changed })
    const out = join(dirs[dirs.length - 1] as string, 'site.tgz')
    await exportSite(source.db, source.admin.server.config, { out })
    const unpacked = join(dirs[dirs.length - 1] as string, 'unpacked')
    await extractTarball(out, unpacked)

    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Replaced', [[privacy, 'Privacy new']])
    await s.ok(await s.send(key), 201)
    const installed = await installBundleContent(s.db, s.admin.server.config, {
      bundle: unpacked,
      replace: 'replace',
      backupTaken: true,
      // Story 695: covered pages would go into a workspace; this is about the workflow file.
      skipWorkflows: true,
    })
    expect(installed.problems).toEqual([])
    const { request, past } = await s.request(key)
    expect(request).toBeNull()
    expect(past[0]?.outcome).toBe('Withdrawn: the workflow "Legal again" changed.')
  })

  test('deleted: its requests are named as it is deleted, accepted, then withdrawn', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Deleted', [[privacy, 'Privacy new']])
    await s.ok(await s.send(key), 201)
    const preview = await s.admin.json<{ affected: Array<{ page: string; outcome: string }> }>(
      `${WORKFLOWS}/legalReview/preview`,
      { method: 'DELETE' },
    )
    expect(preview.affected).toEqual([
      expect.objectContaining({ page: 'Deleted', outcome: 'withdraw' }),
    ])
    expect((await s.call(s.admin, 'DELETE', `${WORKFLOWS}/legalReview`)).status).toBe(409)
    expect((await s.request(key)).request?.state).toBe('waiting')
    await s.ok(
      await s.call(s.admin, 'DELETE', `${WORKFLOWS}/legalReview`, {
        accept: ['workflow-requests-withdrawn'],
      }),
    )
    const { request, past } = await s.request(key)
    expect(request).toBeNull()
    expect(past[0]?.outcome).toBe('Withdrawn: the workflow "Legal" was removed.')
  })
})

/**
 * Draft, then Brand and Compliance at once, then Marketing once both have approved. Compliance
 * sends back to Draft, Marketing to Brand.
 */
const BRANCHING = `import { workflow } from '@crombolo/crombolo/schema'
import { campaign } from '../../components/content-types/campaign.type.ts'

export const signOff = workflow({
  name: 'Sign off',
  appliesTo: { contentTypes: [campaign] },
  publishersMaySkip: false,
  stages: [
    { alias: 'draft', name: 'Draft', approvers: ['legal'], next: ['brand', 'compliance'], sendBack: 'editor' },
    { alias: 'brand', name: 'Brand', approvers: ['brand'], next: ['marketing'], sendBack: 'editor' },
    { alias: 'compliance', name: 'Compliance', approvers: ['compliance'], next: ['marketing'], sendBack: 'draft' },
    { alias: 'marketing', name: 'Marketing', approvers: ['marketing'], next: [], sendBack: 'brand' },
  ],
})
`

describe(`a workspace sent through a branching workflow (${dialectUnderTest}, story 697)`, () => {
  test('a split starts both stages, the join waits for both, a send-back runs its stage and those after again, and the last approval merges', async () => {
    const s = await site(
      {
        'components/content-types/campaign.type.ts': type('campaign', 'Campaign'),
        'components/content-types/campaign.tsx': 'export default () => <main />\n',
        'components/workflows/signOff.ts': BRANCHING,
      },
      ['compliance', 'marketing'],
    )
    const { legal, brand } = s.people
    const compliance = s.also.compliance as Harness
    const marketing = s.also.marketing as Harness
    const summer = await s.page('campaign', 'Summer')
    const key = await s.workspace('Campaign', [[summer, 'Summer new']])
    type Part = Shown['workflows'][number] & {
      stages: Array<{ alias: string; state: string; approvals: number }>
    }
    const part = (shown: Shown) => shown.workflows[0] as Part
    const states = (shown: Shown) =>
      Object.fromEntries(part(shown).stages.map((st) => [st.alias, st.state]))
    const decided = async (by: Harness, verb: string, body: unknown = {}) =>
      (await (await s.ok(await s.decide(by, key, verb, body))).json()) as Shown

    const sent = (await (await s.ok(await s.send(key), 201)).json()) as Shown
    expect(part(sent).waitingOn).toEqual(['draft'])

    // The split: Draft approved starts Brand and Compliance at once.
    let now = await decided(legal, 'approve')
    expect(part(now).waitingOn.sort()).toEqual(['brand', 'compliance'])
    // The join: Marketing waits for both.
    now = await decided(brand, 'approve')
    expect(part(now).waitingOn).toEqual(['compliance'])
    expect(states(now)).toMatchObject({ brand: 'approved', marketing: 'pending' })
    expect((await s.decide(marketing, key, 'approve')).status).toBe(403)

    // Compliance sends it back to Draft: Draft runs again, and every stage after it.
    now = await decided(compliance, 'send-back', { note: 'Check the small print' })
    expect(now.state).toBe('waiting')
    expect(part(now).waitingOn).toEqual(['draft'])
    expect(states(now).brand).not.toBe('approved')
    expect((await s.viewOf(key)).sent).toBe(true)
    expect((await s.decide(brand, key, 'approve')).status).toBe(403)
    now = await decided(legal, 'approve')
    expect(part(now).waitingOn.sort()).toEqual(['brand', 'compliance'])
    now = await decided(compliance, 'approve')
    expect(part(now).waitingOn).toEqual(['brand'])
    now = await decided(brand, 'approve')
    expect(part(now).waitingOn).toEqual(['marketing'])

    // Marketing sends it back to Brand: Brand runs again and Marketing after it; Compliance,
    // not after Brand, keeps its approval, so the join waits on Brand alone.
    now = await decided(marketing, 'send-back', { note: 'Brighter' })
    expect(part(now).waitingOn).toEqual(['brand'])
    expect(states(now)).toMatchObject({ draft: 'approved', compliance: 'approved' })
    expect((await s.inMain(summer)).body).toBe('Summer first')
    now = await decided(brand, 'approve')
    expect(part(now).waitingOn).toEqual(['marketing'])

    // The last approval merges it.
    const merged = await decided(marketing, 'approve')
    expect(merged.state).toBe('published')
    expect(part(merged).state).toBe('approved')
    expect(await s.inMain(summer)).toEqual({ body: 'Summer new', state: 'Published' })
  })

  test('its people see where its approvals stand: the graph, each approver, and each item by stage; nobody else reads it', async () => {
    const s = await site(
      {
        'components/content-types/campaign.type.ts': type('campaign', 'Campaign'),
        'components/content-types/campaign.tsx': 'export default () => <main />\n',
        'components/workflows/signOff.ts': BRANCHING,
      },
      ['compliance', 'marketing'],
    )
    const { legal, brand, editor, other } = s.people
    const compliance = s.also.compliance as Harness
    const summer = await s.page('campaign', 'Summer')
    const winter = await s.page('campaign', 'Winter')
    const note = await s.page('note', 'Hours')
    const key = await s.workspace('Campaign', [
      [summer, 'Summer new'],
      [winter, 'Winter new'],
      [note, 'Hours new'],
    ])
    await s.ok(await s.send(key), 201)
    await s.ok(await s.decide(legal, key, 'mark', { item: summer, mark: 'accepted' }))
    await s.ok(await s.decide(legal, key, 'approve'))
    await s.ok(await s.decide(brand, key, 'approve'))
    await s.ok(
      await s.decide(compliance, key, 'mark', {
        item: winter,
        mark: 'rejected',
        note: 'Say 30 days',
      }),
    )

    interface Standing {
      workflows: Array<{
        workflow: { name: string }
        stages: Array<{
          alias: string
          name: string
          state: string
          column: number
          after: string[]
          next: string[]
          approvals: number
          needed: number
          approvedBy: Array<{ name: string; at: string }>
          sentBack: { name: string; note: string | null } | null
        }>
        items: Array<{
          name: string
          cells: Array<{
            stage: string
            says: string
            by: { name: string } | null
            note: string | null
          }>
        }>
      }>
      uncovered: Array<{ name: string }>
    }
    const standing = async (who: Harness = editor) => {
      const answer = await who.json<{
        request: (Shown & { standing: Standing }) | null
        past: Array<Shown & { standing?: Standing }>
      }>(`${WORKSPACES}/${key}/request`)
      return (answer.request ?? answer.past[0])?.standing as Standing
    }
    const now = await standing()
    const flow = now.workflows[0] as Standing['workflows'][number]
    expect(flow.workflow.name).toBe('Sign off')
    expect(flow.stages.map((st) => [st.alias, st.column, st.state])).toEqual([
      ['draft', 0, 'approved'],
      ['brand', 1, 'approved'],
      ['compliance', 1, 'waiting'],
      ['marketing', 2, 'to-come'],
    ])
    expect(flow.stages[0]?.next).toEqual(['brand', 'compliance'])
    expect(flow.stages[3]?.after).toEqual(['brand', 'compliance'])
    expect(flow.stages[0]?.approvedBy.map((a) => a.name)).toEqual(['legal@example.com'])
    expect(flow.stages[1]?.approvedBy.map((a) => a.name)).toEqual(['brand@example.com'])
    expect(flow.stages[2]).toMatchObject({ approvals: 0, needed: 1, approvedBy: [] })
    const cells = (name: string) =>
      flow.items
        .find((i) => i.name === name)
        ?.cells.map((c) => [c.stage, c.says, c.by?.name ?? null])
    expect(cells('Summer')).toEqual([
      ['draft', 'accepted', 'legal@example.com'],
      ['brand', 'passed', null],
      ['compliance', 'not-yet', null],
      ['marketing', 'to-come', null],
    ])
    expect(cells('Winter')?.[2]).toEqual(['compliance', 'rejected', 'compliance@example.com'])
    expect(flow.items.find((i) => i.name === 'Winter')?.cells[2]?.note).toBe('Say 30 days')
    expect(now.uncovered.map((i) => i.name)).toEqual(['Hours'])
    // An approver reads it while it waits, and so does an administrator.
    expect((await standing(compliance)).workflows).toHaveLength(1)
    expect((await standing(s.admin)).workflows).toHaveLength(1)
    // Nobody outside it reads it, even where it is shown to every editor.
    expect((await s.call(other, 'GET', `${WORKSPACES}/${key}/request`)).status).toBe(404)
    await s.db.q
      .updateTable('workspace')
      .set({ visibility: 'editors' })
      .where('key', '=', key)
      .execute()
    expect((await s.call(other, 'GET', `${WORKSPACES}/${key}/request`)).status).toBe(404)

    // Sent back by Compliance to Draft, then by Draft to the editor: it stays shown, each stage
    // as that run left it, and the stage that sent it back named.
    await s.ok(await s.decide(compliance, key, 'send-back', { note: 'Fix Winter' }))
    await s.ok(await s.decide(legal, key, 'send-back', { note: 'Fix it all' }))
    const back = await standing()
    const after = back.workflows[0] as Standing['workflows'][number]
    expect(after.stages.map((st) => [st.alias, st.state])).toEqual([
      ['draft', 'sent-back'],
      ['brand', 'to-come'],
      ['compliance', 'to-come'],
      ['marketing', 'to-come'],
    ])
    expect(after.stages[0]?.sentBack).toMatchObject({
      name: 'legal@example.com',
      note: 'Fix it all',
    })
    expect(after.items.find((i) => i.name === 'Winter')?.cells[2]?.says).toBe('rejected')
    // The rejected item is put back as Main has it, from the view.
    await s.ok(await s.call(editor, 'DELETE', `${WORKSPACES}/${key}/changes`, { page: winter }))
    const undone = await standing()
    expect(undone.workflows[0]?.items.map((i) => i.name)).toEqual(['Summer'])
  })
})

/** Draft, then Brand and Compliance at once, each an end: no join. */
const TWO_ENDS = `import { workflow } from '@crombolo/crombolo/schema'
import { flyer } from '../../components/content-types/flyer.type.ts'

export const flyerReview = workflow({
  name: 'Flyers',
  appliesTo: { contentTypes: [flyer] },
  publishersMaySkip: false,
  stages: [
    { alias: 'draft', name: 'Draft', approvers: ['legal'], next: ['brand', 'compliance'], sendBack: 'editor' },
    { alias: 'brand', name: 'Brand', approvers: ['brand'], next: [], sendBack: 'editor' },
    { alias: 'compliance', name: 'Compliance', approvers: ['compliance'], next: [], sendBack: 'editor' },
  ],
})
`

/** Draft, then Brand beside a desk its sender is in, counted for them, then Final. */
const OWN_BRANCH = `import { workflow } from '@crombolo/crombolo/schema'
import { memo } from '../../components/content-types/memo.type.ts'

export const memoReview = workflow({
  name: 'Memos',
  appliesTo: { contentTypes: [memo] },
  publishersMaySkip: false,
  selfApproval: 'automatic',
  stages: [
    { alias: 'draft', name: 'Draft', approvers: ['legal'], next: ['brand', 'desk'], sendBack: 'editor' },
    { alias: 'brand', name: 'Brand', approvers: ['brand'], next: ['final'], sendBack: 'editor' },
    { alias: 'desk', name: 'Desk', approvers: ['editor'], next: ['final'], sendBack: 'editor' },
    { alias: 'final', name: 'Final', approvers: ['compliance'], next: [], sendBack: 'editor' },
  ],
})
`

const shapes = () =>
  site(
    {
      'components/content-types/flyer.type.ts': type('flyer', 'Flyer'),
      'components/content-types/flyer.tsx': 'export default () => <main />\n',
      'components/workflows/flyerReview.ts': TWO_ENDS,
      'components/content-types/memo.type.ts': type('memo', 'Memo'),
      'components/content-types/memo.tsx': 'export default () => <main />\n',
      'components/workflows/memoReview.ts': OWN_BRANCH,
    },
    ['compliance'],
  )

describe(`a workspace through a branching workflow's other shapes (${dialectUnderTest}, story 705)`, () => {
  test('two end stages and no join: it merges only once both have approved', async () => {
    const s = await shapes()
    const compliance = s.also.compliance as Harness
    const flyer = await s.page('flyer', 'Autumn')
    const key = await s.workspace('Flyers', [[flyer, 'Autumn new']])
    await s.ok(await s.send(key), 201)
    await s.ok(await s.decide(s.people.legal, key, 'approve'))
    const one = (await (await s.ok(await s.decide(s.people.brand, key, 'approve'))).json()) as Shown
    expect(one.state).toBe('waiting')
    expect(one.workflows[0]?.waitingOn).toEqual(['compliance'])
    expect((await s.inMain(flyer)).body).toBe('Autumn first')
    const both = (await (await s.ok(await s.decide(compliance, key, 'approve'))).json()) as Shown
    expect(both.state).toBe('published')
    expect(await s.inMain(flyer)).toEqual({ body: 'Autumn new', state: 'Published' })
  })

  test('a send-back to the editor from one branch while the other waits sends all of it back', async () => {
    const s = await shapes()
    const compliance = s.also.compliance as Harness
    const flyer = await s.page('flyer', 'Winter')
    const key = await s.workspace('Flyers', [[flyer, 'Winter new']])
    await s.ok(await s.send(key), 201)
    await s.ok(await s.decide(s.people.legal, key, 'approve'))
    const back = (await (
      await s.ok(await s.decide(s.people.brand, key, 'send-back', { note: 'Too dark' }))
    ).json()) as Shown
    expect(back.state).toBe('sent-back')
    expect(back.workflows.every((w) => w.state !== 'waiting' && w.waitingOn.length === 0)).toBe(
      true,
    )
    // Nothing waits to be decided: the request is not found by its workspace any more.
    expect((await s.decide(compliance, key, 'approve')).status).toBe(404)
    expect((await s.viewOf(key)).sent).toBe(false)
    expect((await s.inMain(flyer)).body).toBe('Winter first')
  })

  test('a branch counted for its sender: the other branch and the join merge it', async () => {
    const s = await shapes()
    const compliance = s.also.compliance as Harness
    const memo = await s.page('memo', 'Rota')
    const key = await s.workspace('Memos', [[memo, 'Rota new']])
    await s.ok(await s.send(key), 201)
    const after = (await (
      await s.ok(await s.decide(s.people.legal, key, 'approve'))
    ).json()) as Shown
    expect(after.workflows[0]?.waitingOn).toEqual(['brand'])
    expect(
      after.workflows[0]?.history.some(
        (h) => h.kind === 'approved' && h.comment?.includes('counted automatically'),
      ),
    ).toBe(true)
    const joined = (await (
      await s.ok(await s.decide(s.people.brand, key, 'approve'))
    ).json()) as Shown
    expect(joined.workflows[0]?.waitingOn).toEqual(['final'])
    const merged = (await (await s.ok(await s.decide(compliance, key, 'approve'))).json()) as Shown
    expect(merged.state).toBe('published')
    expect((await s.inMain(memo)).body).toBe('Rota new')
  })
})

describe(`a workspace whose every part approved but never merged (${dialectUnderTest}, story 705)`, () => {
  test('withdrawing it is refused, and an administrator merging it without approval merges it on its approvals', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const banner = await s.page('notice', 'Banner')
    const key = await s.workspace('Stuck', [
      [privacy, 'Privacy new'],
      [banner, 'Banner new'],
    ])
    await s.ok(await s.send(key), 201)
    // As a last approval leaves it, with its merge never finished.
    await s.db.q
      .updateTable('approval_request')
      .set({ state: 'approved' })
      .where('workspace_request_id', 'is not', null)
      .execute()
    const withdraw = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/withdraw`)
    expect(withdraw.status).toBe(409)
    expect(await withdraw.text()).toContain('This request has already been decided.')
    expect((await s.request(key)).request?.state).toBe('waiting')

    await s.ok(
      await s.call(s.admin, 'POST', `${WORKSPACES}/${key}/without-approval`, {
        reason: 'It never merged',
      }),
    )
    expect((await s.viewOf(key)).state).toBe('published')
    expect((await s.request(key)).past.map((r) => r.state)).toEqual(['published'])
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
    expect(await s.inMain(banner)).toEqual({ body: 'Banner new', state: 'Published' })
    expect((await s.audit(key)).filter((a) => a === 'Published on approval')).toHaveLength(1)
  })
})

describe(`a workspace decided at the same moment (${dialectUnderTest}, story 705)`, () => {
  test.skipIf(dialectUnderTest !== 'postgres')(
    'the last stages of two workflows approved at the same moment merge it exactly once',
    async () => {
      const s = await site()
      const privacy = await s.page('policy', 'Privacy')
      const banner = await s.page('notice', 'Banner')
      const key = await s.workspace('Both', [
        [privacy, 'Privacy new'],
        [banner, 'Banner new'],
      ])
      await s.ok(await s.send(key), 201)
      const approvals = async () =>
        Number(
          (
            await s.db.query<{ n: unknown }>(
              "SELECT count(*) AS n FROM approval_history WHERE kind = 'approved'",
            )
          )[0]?.n,
        )
      const hold = await holdRow(
        "SELECT id FROM workspace_request WHERE state = 'waiting' FOR NO KEY UPDATE",
        [],
      )
      let waited = false
      let recorded = -1
      let started: Promise<Response>[] = []
      try {
        started = [
          s.decide(s.people.legal, key, 'approve'),
          s.decide(s.people.brand, key, 'approve'),
        ]
        waited = await allWaitingOnLocks(s.db, started)
        recorded = await approvals()
      } finally {
        await hold.letGo()
      }
      const answers = await Promise.all(started)
      // Both wait for the workspace's request before either records anything.
      expect(waited).toBe(true)
      expect(recorded).toBe(0)
      expect(answers.map((a) => a.status)).toEqual([200, 200])
      expect((await s.viewOf(key)).state).toBe('published')
      expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
      const audited = await s.audit(key)
      expect(audited.filter((a) => a === 'Published on approval')).toHaveLength(1)
      expect(audited.filter((a) => a === 'Approved')).toHaveLength(2)
      expect((await s.request(key)).past.map((r) => r.state)).toEqual(['published'])
    },
  )
  test.skipIf(dialectUnderTest !== 'postgres')(
    'the last approval and a withdraw at the same moment: one wins, merged or withdrawn and never both',
    async () => {
      const s = await site()
      const privacy = await s.page('policy', 'Privacy')
      const banner = await s.page('notice', 'Banner')
      const key = await s.workspace('Either', [
        [privacy, 'Privacy new'],
        [banner, 'Banner new'],
      ])
      await s.ok(await s.send(key), 201)
      await s.ok(await s.decide(s.people.legal, key, 'approve'))
      const hold = await holdRow(
        "SELECT id FROM workspace_request WHERE state = 'waiting' FOR NO KEY UPDATE",
        [],
      )
      let waited = false
      let started: Promise<Response>[] = []
      try {
        started = [
          s.decide(s.people.brand, key, 'approve'),
          s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/withdraw`),
        ]
        waited = await allWaitingOnLocks(s.db, started)
      } finally {
        await hold.letGo()
      }
      const [approved, withdrawn] = await Promise.all(started)
      // Each waits for the workspace's request, so the second finds it decided.
      expect(waited).toBe(true)
      const won = approved?.status === 200 ? 'merged' : 'withdrawn'
      expect([approved?.status, withdrawn?.status].sort()).toEqual([200, 409])
      const lost = (won === 'merged' ? withdrawn : approved) as Response
      expect(await lost.text()).toContain('This request has already been decided.')
      expect((await s.request(key)).past.map((r) => r.state)).toEqual([won])
      const after = await s.viewOf(key)
      if (won === 'merged') expect(after.state).toBe('published')
      else expect(after.sent).toBe(false)
      const main = await s.inMain(privacy)
      if (won === 'merged') expect(main).toEqual({ body: 'Privacy new', state: 'Published' })
      else expect(main.body).toBe('Privacy first')
      const audited = await s.audit(key)
      expect(audited.filter((a) => a === 'Published on approval')).toHaveLength(
        won === 'merged' ? 1 : 0,
      )
      expect(audited.filter((a) => a === 'Withdrew approval request')).toHaveLength(
        won === 'merged' ? 0 : 1,
      )
    },
  )
})

const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const CHARTER = {
  'components/content-types/charter.type.ts': type('charter', 'Charter'),
  'components/content-types/charter.tsx': 'export default () => <main />\n',
  'components/workflows/charterReview.ts': workflow(
    'charterReview',
    'Charter',
    'charter',
    'signers',
  ),
}

describe(`who a request is shown to (${dialectUnderTest}, story 854)`, () => {
  type Site = Awaited<ReturnType<typeof site>>
  /** Someone in a group holding these sections and nothing else. */
  const someone = async (s: Site, alias: string, sections: string[], email?: string) => {
    const groups = new UserGroupRepository(s.db)
    const writer = await groups.byAlias('writer')
    if (!(await groups.byAlias(alias)))
      await groups.save({
        ...(writer as NonNullable<typeof writer>),
        key: crypto.randomUUID(),
        alias,
        name: alias,
        sections,
      })
    const signed = await signInAsGroup(s.admin, alias, email)
    open.push(signed)
    return signed
  }
  const names = (items: Array<{ workspace?: { name: string } }>) =>
    items.map((item) => item.workspace?.name)
  /** The requests one person finds: the Inbox and its count, and `approvals list`, waiting and ended. */
  const finds = async (s: Site, who: Harness, show: 'you' | 'everything' | 'done') => {
    const inbox = await s.ok(await who.call(`${INBOX}?kind=approval&show=${show}`))
    const { items, counts } = (await inbox.json()) as {
      items: Array<{ workspace?: { name: string } }>
      counts: Record<string, number>
    }
    expect(counts.approval ?? 0).toBe(items.length)
    const query = { you: 'mine=true', everything: '', done: 'history=true' }[show]
    const answered = await s.remote(who, 'GET', `approvals?${query}`)
    const listed =
      answered.status === 403
        ? []
        : names(((await answered.json()) as { workspaces: Shown[] }).workspaces)
    if (show === 'everything') {
      // The Inbox's everything has the ended ones beside those waiting.
      for (const name of listed) expect(names(items)).toContain(name)
    } else expect(listed).toEqual(names(items))
    // Apart from the one the site's page was made in.
    return names(items).filter((name) => name !== 'Set up')
  }
  const sections = async (who: Harness) =>
    (await who.json<{ allowedSections: string[] }>(`${V1}/user/current`)).allowedSections

  test('asked, decided, sent, or at work in its workspace; administrators; and nobody else', async () => {
    const s = await site()
    const member = await someone(s, 'members-of-it', ['site', 'pages'])
    const grouped = await someone(s, 'group-of-it', ['site', 'pages'])
    const none = await someone(s, 'outsiders', ['site', 'pages'])
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Spring sale', [[privacy, 'Privacy new']])
    const { id } = await member.json<{ id: string }>(`${V1}/user/current`)
    const group = await new UserGroupRepository(s.db).byAlias('group-of-it')
    const adds = [
      [`${WORKSPACES}/${key}/members`, { userKey: id }],
      [`${WORKSPACES}/${key}/groups`, { groupKey: group?.key }],
    ] as const
    for (const [path, body] of adds)
      expect((await s.call(s.people.editor, 'POST', path, body)).status).toBeLessThan(300)
    await s.ok(await s.send(key), 201)

    const everyone = {
      asked: s.people.legal,
      sender: s.people.editor,
      member,
      grouped,
      admin: s.admin,
    }
    const nobody = { none, 'of another stage': s.people.brand, 'of its group': s.people.other }
    for (const [who, by] of Object.entries(everyone))
      expect(await finds(s, by, 'everything'), who).toEqual(['Spring sale'])
    expect(await finds(s, s.people.legal, 'you')).toEqual(['Spring sale'])
    for (const show of ['you', 'everything', 'done'] as const)
      for (const [who, by] of Object.entries(nobody))
        expect(await finds(s, by, show), `${who} ${show}`).toEqual([])
    // Nor opened, or decided, by naming it.
    expect((await s.remote(none, 'GET', `approvals/workspaces/${key}`)).status).not.toBe(200)
    expect((await s.decide(none, 'Spring sale', 'approve')).status).toBeGreaterThanOrEqual(400)

    await s.ok(await s.decide(s.people.legal, 'Spring sale', 'approve'))
    for (const [who, by] of Object.entries(everyone))
      expect(await finds(s, by, 'done'), `${who} once ended`).toEqual(['Spring sale'])
    for (const [who, by] of Object.entries(nobody))
      expect(await finds(s, by, 'done'), `${who} once ended`).toEqual([])
  })

  test('whoever a workflow names finds the Inbox and decides, whatever their group holds', async () => {
    const s = await site(CHARTER)
    const signer = await someone(s, 'signers', [])
    const bare = await someone(s, 'nothing', [])
    const charter = await s.page('charter', 'Charter')
    for (const who of [signer, bare]) {
      expect(await sections(who)).not.toContain(INBOX_SECTION)
      expect((await s.remote(who, 'GET', 'approvals')).status).toBe(403)
    }

    const first = await s.workspace('First', [[charter, 'Charter new']])
    const sent = (await (await s.ok(await s.send(first), 201)).json()) as Shown
    expect(await sections(signer)).toContain(INBOX_SECTION)
    expect(await finds(s, signer, 'you')).toEqual(['First'])
    expect(await sections(bare)).not.toContain(INBOX_SECTION)
    expect(await finds(s, bare, 'everything')).toEqual([])
    const approve = `${APPROVALS}/workspace/${sent.key}/approve`
    expect((await bare.post(approve, {})).status).toBe(403)
    expect((await s.decide(bare, 'First', 'approve')).status).toBe(403)

    await s.ok(await signer.post(approve, {}))
    expect((await s.inMain(charter)).body).toBe('Charter new')
    // Decided, it is still theirs to read.
    expect(await sections(signer)).toContain(INBOX_SECTION)
    expect(await finds(s, signer, 'done')).toEqual(['First'])

    const second = await s.workspace('Second', [[charter, 'Charter newer']])
    await s.ok(await s.send(second), 201)
    await s.ok(await s.decide(signer, 'Second', 'approve'))
    expect((await s.inMain(charter)).body).toBe('Charter newer')
  })

  test('a group still holding Approvals from before is shown no more than another', async () => {
    const s = await site()
    const holder = await someone(s, 'watchers', ['media'])
    const groups = new UserGroupRepository(s.db)
    const row = await s.db.q
      .selectFrom('user_group')
      .select('id')
      .where('alias', '=', 'watchers')
      .executeTakeFirstOrThrow()
    await s.db.q
      .insertInto('user_group_section')
      .values({ user_group_id: row.id, app_alias: 'approvals' } as never)
      .execute()
    expect((await groups.byAlias('watchers'))?.sections).toEqual(['media'])
    const privacy = await s.page('policy', 'Privacy')
    await s.ok(await s.send(await s.workspace('Spring sale', [[privacy, 'Privacy new']])), 201)
    expect(await sections(holder)).not.toContain(INBOX_SECTION)
    expect(await finds(s, holder, 'everything')).toEqual([])
  })
})
