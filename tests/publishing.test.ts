/**
 * Story 785: one request for each publishing action, at `<plugin>/api/publishing/{action}`.
 * A page is written in the caller's workspace or one opened for it, and goes live as that is
 * published; Main takes none of it (story 1119). A dry run writes nothing; what a workflow covers
 * is sent for approval; and nothing gets round a rule the back office's own buttons keep.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import {
  ApprovalNoticeRepository,
  ContentTypeRepository,
  DocumentRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PLUGIN = `${BACKOFFICE}/crombolo/api`
const PUBLISHING = `${PLUGIN}/publishing`
const WORKSPACES = `${PLUGIN}/workspaces`

const pageType = (
  alias: string,
  name: string,
  children: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'
${children === alias ? '' : `import { ${children} } from './${children}.type.ts'\n`}
export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}${children === alias ? '' : `, ${children}`}]
  },
  properties: { body: { type: textarea, name: 'Body', mandatory: true } },
})
`

const LEGAL = `import { userGroup } from '@crombolo/crombolo/schema'

export const legal = userGroup({ name: 'legal', sections: ['site'] })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [policy] },
  stages: [{ alias: 'legal', approvers: ['legal'] }],
})
`

type Answer = {
  outcome: 'done' | 'scheduled' | 'sent' | 'needs-approval' | 'refused'
  route?: string
  name?: string
  pages?: Array<{ key: string; name: string; changed: boolean }>
  workspace?: { key: string; name: string } | null
  keptIn?: { key: string; name: string } | null
  reasons?: string[]
  stage?: string
  kind?: string
  workflow?: { name: string }
  takes?: Array<{ key: string; name: string }>
  changeId?: string | null
  dryRun?: true
}

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

async function site(options: { withoutApproval?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'publishing-'))
  made.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/user-groups/legal.ts': LEGAL,
    'css/site.css': 'body { color: black; }\n',
    'components/content-types/policy.type.ts': pageType('policy', 'Policy', 'policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': pageType('note', 'Note', 'policy'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/workflows/signOff.ts': WORKFLOW,
  })
  const admin = await signedInServer({
    asksMain: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      publishWithoutApproval: options.withoutApproval !== false,
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writerGroup = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  await groups.save({
    ...writerGroup,
    key: ((await groups.byAlias('legal'))?.key as string) ?? crypto.randomUUID(),
    alias: 'legal',
    name: 'legal',
    sections: [...writerGroup.sections],
  })
  const types = new ContentTypeRepository(db)
  const noteType = (await types.byAlias('note'))?.key as string
  const policyType = (await types.byAlias('policy'))?.key as string
  const editor = await signInAsGroup(admin, 'editor', 'editor@example.com')
  const writer = await signInAsGroup(admin, 'writer', 'writer@example.com')
  const legal = await signInAsGroup(admin, 'legal', 'legal@example.com')
  const ask = async (
    who: Harness,
    action: string,
    body: Record<string, unknown>,
    headers: Record<string, string> = {},
  ): Promise<Answer> => {
    const answer = await who.call(`${PUBLISHING}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
    expect(answer.status, await answer.clone().text()).toBe(200)
    return (await answer.json()) as Answer
  }
  const values = (text: string, name: string) => ({
    values: [{ alias: 'body', culture: null, segment: null, value: text }],
    variants: [{ culture: null, segment: null, name }],
  })
  const newPage = (name: string, type = noteType, parent: string | null = null) => ({
    ...values(`${name} text`, name),
    documentType: { id: type },
    parent: parent ? { id: parent } : null,
  })
  /** Saved into a workspace opened for it, by the one request. */
  const drafted = async (who: Harness, name: string, body: Record<string, unknown>) => {
    const done = await ask(who, 'save-draft', { ...body, into: { name } })
    expect(done, JSON.stringify(done)).toMatchObject({ outcome: 'done', route: 'workspace' })
    return {
      page: done.pages?.[0]?.key as string,
      workspace: done.workspace as { key: string; name: string },
    }
  }
  /** A page made in a workspace of its own, which is published. */
  const page = async (name: string, type = noteType, parent: string | null = null) => {
    const { page: key, workspace: w } = await drafted(admin, name, {
      values: newPage(name, type, parent),
    })
    const done = await ask(admin, 'workspace', {
      workspace: w.key,
      ...(type === policyType ? { withoutApproval: 'Set up' } : {}),
    })
    expect(done.outcome, JSON.stringify(done)).toBe('done')
    return key
  }
  const docs = () => new DocumentRepository(db)
  const doc = async (key: string) => docs().byKey(key)
  const body = async (key: string) =>
    (
      await admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
        `${V1}/document/${key}`,
      )
    ).values.find((v) => v.alias === 'body')?.value
  const openWorkspaces = async () =>
    (await new WorkspaceRepository(db).all()).filter((w) => w.state === 'open')
  const counts = async () => ({
    workspaces: (await new WorkspaceRepository(db).all()).length,
    audit: Number(
      (
        await db.q
          .selectFrom('audit_entry')
          .select((eb) => eb.fn.countAll().as('n'))
          .executeTakeFirstOrThrow()
      ).n,
    ),
    events: Number(
      (
        await db.q
          .selectFrom('content_event')
          .select((eb) => eb.fn.countAll().as('n'))
          .executeTakeFirstOrThrow()
      ).n,
    ),
    versions: Number(
      (
        await db.q
          .selectFrom('content_version')
          .select((eb) => eb.fn.countAll().as('n'))
          .executeTakeFirstOrThrow()
      ).n,
    ),
  })
  const workspace = async (name: string, who: Harness = admin) => {
    const answer = await who.call(WORKSPACES, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    expect(answer.status, await answer.clone().text()).toBe(201)
    const opened = (await answer.json()) as { key: string; name: string }
    return { key: opened.key, name: opened.name }
  }
  return {
    admin,
    editor,
    writer,
    legal,
    db,
    ask,
    values,
    newPage,
    drafted,
    page,
    doc,
    body,
    openWorkspaces,
    counts,
    workspace,
    noteType,
    policyType,
  }
}

describe('each action does the whole job (story 785)', () => {
  test('Main takes none of a page’s, tried out or done, and says where to make it (story 1119)', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const before = await s.counts()
    const values = s.values('Nine to six', 'Hours')
    for (const [action, body] of [
      ['save-draft', { page: key, values }],
      ['save-draft', { values: s.newPage('Visit us') }],
      ['publish', { page: key }],
      ['publish', { page: key, values, below: true }],
      ['publish', { values: s.newPage('Visit us') }],
      ['unpublish', { page: key }],
      ['bring-back', { page: key }],
    ] as const)
      for (const who of [s.admin, s.editor])
        for (const dryRun of [true, false])
          expect(await s.ask(who, action, { ...body, dryRun }), action).toMatchObject({
            outcome: 'refused',
            stage: 'check',
            kind: 'conflict',
            keptIn: null,
            reasons: [MAIN_MERGE_ONLY_WORDS],
          })
    expect(await s.counts()).toEqual(before)
    expect(await s.body(key)).toBe('Hours text')
  }, 60_000)

  test('a page has no time of its own, whichever way one is asked for (story 1122)', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const at = new Date(Date.now() + 3_600_000).toISOString()
    const before = await s.doc(key)
    for (const [path, body] of [
      ['schedule', { page: key, publishAt: at }],
      ['publish', { page: key, publishAt: at }],
      ['publish', { page: key, unpublishAt: at }],
      ['publish', { page: key, schedules: [{ culture: null, publishAt: at, unpublishAt: null }] }],
    ] as const)
      for (const dryRun of [true, false]) {
        const answer = await s.editor.post(`${BACKOFFICE}/crombolo/api/publishing/${path}`, {
          ...body,
          dryRun,
        })
        expect(answer.status, path).toBe(409)
        expect(await answer.json()).toEqual({
          message: 'A page has no time of its own. Schedule the workspace.',
        })
      }
    const byApi = await s.editor.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null, schedule: { publishTime: at } }],
    })
    expect(byApi.status).toBe(409)
    expect(await byApi.text()).toContain('A page has no time of its own. Schedule the workspace.')
    expect(await s.doc(key)).toEqual(before)
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)

  test('saved into a workspace opened for it, which is then published', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const { workspace } = await s.drafted(s.editor, 'Later hours', {
      page: key,
      values: s.values('Eight to eight', 'Hours'),
    })
    expect(workspace.name).toBe('Later hours')
    expect(await s.body(key)).toBe('Hours text')
    const done = await s.ask(s.editor, 'workspace', { workspace: workspace.key })
    expect(done).toMatchObject({ outcome: 'done', route: 'to-main', name: 'Later hours' })
    expect(done.changeId).toEqual(expect.any(String))
    expect(await s.body(key)).toBe('Eight to eight')
    expect((await s.doc(key))?.edited).toBe(false)

    const down = await s.workspace('Down', s.editor)
    const inside = { 'crombolo-workspace': down.key }
    expect(await s.ask(s.editor, 'unpublish', { page: key }, inside)).toMatchObject({
      outcome: 'done',
      route: 'workspace',
    })
    expect((await s.doc(key))?.published).toBe(true)
    await s.ask(s.editor, 'workspace', { workspace: down.key })
    expect((await s.doc(key))?.published).toBe(false)
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)

  test('in a workspace: held there, Main as it was', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const spring = await s.workspace('Spring', s.editor)
    const inside = { 'crombolo-workspace': spring.key }
    const values = s.values('Spring hours', 'Hours')
    // Story 793: a page is never published in a workspace, which is.
    for (const dryRun of [true, false])
      expect(await s.ask(s.editor, 'publish', { page: key, values, dryRun }, inside)).toMatchObject(
        {
          outcome: 'refused',
          reasons: [
            "A workspace's pages go live when it is published. Save the page, or bring it back if it is taken down.",
          ],
        },
      )
    const done = await s.ask(s.editor, 'save-draft', { page: key, values }, inside)
    expect(done).toMatchObject({ outcome: 'done', route: 'workspace', workspace: spring })
    expect(await s.body(key)).toBe('Hours text')
    expect((await s.openWorkspaces()).map((w) => w.name)).toEqual(['Spring'])
    const into = await s.ask(s.editor, 'save-draft', {
      page: key,
      values: s.values('Into a new one', 'Hours'),
      into: { name: 'Later' },
    })
    expect(into).toMatchObject({ outcome: 'done', route: 'workspace' })
    expect(into.workspace?.name).toBe('Later')
    expect((await s.openWorkspaces()).map((w) => w.name).sort()).toEqual(['Later', 'Spring'])
  }, 60_000)

  test('a new page, made in one request and published in the next', async () => {
    const s = await site()
    const { page: key, workspace } = await s.drafted(s.editor, 'Visits', {
      values: s.newPage('Visit us'),
    })
    expect(await s.doc(key)).toBeUndefined()
    await s.ask(s.editor, 'workspace', { workspace: workspace.key })
    expect((await s.doc(key))?.published).toBe(true)
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)
})

describe('a dry run writes nothing (story 785)', () => {
  test('no workspace, no version, no audit entry and no event', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const { workspace } = await s.drafted(s.editor, 'Spring', {
      page: key,
      values: s.values('Spring', 'Hours'),
    })
    const before = await s.counts()
    const into = { page: key, values: s.values('Typed', 'Hours'), into: { name: 'New' } }
    expect(await s.ask(s.editor, 'save-draft', { ...into, dryRun: true })).toMatchObject({
      outcome: 'done',
      route: 'workspace',
      workspace: null,
      dryRun: true,
    })
    expect(
      await s.ask(s.editor, 'workspace', { workspace: workspace.key, dryRun: true }),
    ).toMatchObject({ outcome: 'done', route: 'to-main', dryRun: true })
    expect(await s.counts()).toEqual(before)
    expect(await s.body(key)).toBe('Hours text')
  }, 60_000)
})

describe('a refusal says where the work is (story 785)', () => {
  test('one before anything is saved leaves no workspace', async () => {
    const s = await site()
    const policy = await s.page('Recall', s.policyType)
    const refused = await s.ask(s.editor, 'save-draft', {
      values: s.newPage('Not allowed there', s.noteType, policy),
      into: { name: 'Nothing in it' },
    })
    expect(refused).toMatchObject({ outcome: 'refused', stage: 'work', keptIn: null })
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)

  test('one as it is published keeps the workspace and names it', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const { workspace } = await s.drafted(s.editor, 'Emptied', {
      page: key,
      values: s.values('', 'Hours'),
    })
    const refused = await s.ask(s.editor, 'workspace', { workspace: workspace.key })
    expect(refused).toMatchObject({ outcome: 'refused', stage: 'publish', keptIn: workspace })
    expect(await s.body(key)).toBe('Hours text')
    expect((await s.openWorkspaces()).map((w) => w.key)).toEqual([workspace.key])
  }, 60_000)

  test('a request cut off halfway leaves the finished work', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const cut = new AbortController()
    const sent = s.editor
      .call(`${PUBLISHING}/save-draft`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          page: key,
          values: s.values('Cut off', 'Hours'),
          into: { name: 'Cut' },
        }),
        signal: cut.signal,
      })
      .catch(() => undefined)
    cut.abort()
    await sent
    const held = async () => {
      const [workspace] = await s.openWorkspaces()
      const docs = workspace && new DocumentRepository(s.db).inWorkspace(workspace.id)
      const page = await docs?.byKey(key)
      return page?.values.find((v) => v.alias === 'body')?.value
    }
    for (let i = 0; i < 100 && (await held()) !== 'Cut off'; i++) await Bun.sleep(100)
    expect(await held()).toBe('Cut off')
    expect(await s.body(key)).toBe('Hours text')
  }, 60_000)
})

describe('what a workflow covers waits for approval (story 785)', () => {
  test('sent for approval, with its note, unless send is false', async () => {
    const s = await site()
    const key = await s.page('Recall', s.policyType)
    const { workspace } = await s.drafted(s.editor, 'Recalled', {
      page: key,
      values: s.values('Recalled', 'Recall'),
    })
    const stands = async () => (await new WorkspaceRepository(s.db).byKey(workspace.key)) as never
    const kept = await s.ask(s.editor, 'workspace', { workspace: workspace.key, send: false })
    expect(kept).toMatchObject({ outcome: 'needs-approval', workflow: { name: 'Sign-off' } })
    expect(((await stands()) as { sent?: unknown }).sent ?? false).toBe(false)
    const note = 'Please look today'
    const sent = await s.ask(s.editor, 'workspace', { workspace: workspace.key, note })
    expect(sent).toMatchObject({ outcome: 'sent', workflow: { name: 'Sign-off' } })
    expect(await s.body(key)).toBe('Recall text')
    const held = (await stands()) as { id: number; sent?: unknown }
    expect(held.sent).toBe(true)
    const request = await s.db.q
      .selectFrom('workspace_request')
      .select('note')
      .where('workspace_id', '=', held.id)
      .executeTakeFirst()
    expect(request?.note).toBe(note)
  }, 60_000)
})

describe('no new way round anything (story 785)', () => {
  test('a person without the permission', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const own = await s.workspace('Own', s.writer)
    const inside = { 'crombolo-workspace': own.key }
    const refused = await s.ask(s.writer, 'unpublish', { page: key }, inside)
    expect(refused).toMatchObject({ outcome: 'refused', kind: 'forbidden', keptIn: null })
    await s.ask(
      s.writer,
      'save-draft',
      { page: key, values: s.values('Not theirs', 'Hours') },
      inside,
    )
    const published = await s.ask(s.writer, 'workspace', { workspace: own.key })
    expect(published).toMatchObject({ outcome: 'refused', keptIn: own })
    expect(await s.body(key)).toBe('Hours text')
    expect((await s.doc(key))?.published).toBe(true)
  }, 60_000)

  test('a conflict: saved into a workspace that already changes the page', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const spring = await s.workspace('Spring', s.editor)
    await s.ask(
      s.editor,
      'save-draft',
      { page: key, values: s.values('Spring', 'Hours') },
      { 'crombolo-workspace': spring.key },
    )
    const refused = await s.ask(s.editor, 'save-draft', {
      page: key,
      values: s.values('Again', 'Hours'),
      into: { key: spring.key },
    })
    expect(refused).toMatchObject({ outcome: 'refused', kind: 'conflict' })
    expect(refused.reasons).toEqual(['Spring already changes this page.'])
  }, 60_000)

  test('content locked', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const { workspace } = await s.drafted(s.editor, 'Spring', {
      page: key,
      values: s.values('Spring', 'Hours'),
    })
    s.admin.server.config.contentEditing = 'locked'
    const refused = await s.ask(s.editor, 'workspace', { workspace: workspace.key })
    expect(refused).toMatchObject({
      outcome: 'refused',
      reasons: ['This site takes its content by change'],
      keptIn: workspace,
    })
    expect(await s.body(key)).toBe('Hours text')
  }, 60_000)

  test("an administrator's right to publish without approval, recorded and told", async () => {
    const s = await site()
    const key = await s.page('Recall', s.policyType)
    const { workspace } = await s.drafted(s.admin, 'Recalled', {
      page: key,
      values: s.values('Recalled now', 'Recall'),
    })
    const asked = { workspace: workspace.key }
    const noReason = await s.ask(s.admin, 'workspace', { ...asked, withoutApproval: ' ' })
    expect(noReason.reasons).toEqual(['Give a reason to publish without approval.'])
    const done = await s.ask(s.admin, 'workspace', { ...asked, withoutApproval: 'Product recall' })
    expect(done).toMatchObject({ outcome: 'done', route: 'to-main' })
    expect(await s.body(key)).toBe('Recalled now')
    const legal = await s.legal.json<{ id: string }>(`${V1}/user/current`)
    const told = await new ApprovalNoticeRepository(s.db).toldTo(legal.id, 'unread')
    expect(told.some((t) => t.reason === 'Product recall')).toBe(true)
  }, 60_000)

  test("an editor's rights: no publishing without approval, and none where the site has it off", async () => {
    const s = await site({ withoutApproval: false })
    const { workspace } = await s.drafted(s.editor, 'Notice', {
      values: s.newPage('Notice', s.policyType),
    })
    const editor = await s.ask(s.editor, 'workspace', {
      workspace: workspace.key,
      withoutApproval: 'Because',
    })
    expect(editor.reasons).toEqual(['Publishing without approval is turned off on this site.'])
  }, 60_000)
})

describe('taking down is not part of publishing a workspace (stories 785, 788)', () => {
  test('a time to unpublish at is refused, saying why, and nothing is published', async () => {
    const s = await site()
    const key = await s.page('Hours')
    const spring = await s.workspace('Spring', s.editor)
    await s.ask(
      s.editor,
      'save-draft',
      { page: key, values: s.values('Spring hours', 'Hours') },
      { 'crombolo-workspace': spring.key },
    )
    const refused = await s.editor.call(`${PUBLISHING}/workspace`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workspace: spring.key,
        unpublishAt: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    })
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { message: string }).message).toBe(
      'A workspace is not taken down at a time: leave out unpublishAt.',
    )
    expect((await s.openWorkspaces()).map((w) => w.name)).toEqual(['Spring'])
    expect(await s.body(key)).toBe('Hours text')
  }, 60_000)
})

describe("the buttons' writes, as the built-in ones wrote them (story 785)", () => {
  test('the audit log, the change, its history and the events of each are as before', async () => {
    const s = await site()
    const who = s.editor
    const page = { key: await s.page('Asked'), name: 'Asked' }
    const typed = (key: string, name: string, text: string) => ({
      ...s.values(text, name),
      id: key,
      documentType: { id: s.noteType },
      template: null,
      parent: null,
    })
    const published = async (workspace: string) => {
      const done = await s.ask(who, 'workspace', { workspace, send: false })
      expect(done.outcome, JSON.stringify(done)).toBe('done')
    }
    const now: Record<string, (key: string, name: string, text: string) => Promise<void>> = {
      aside: async (key, name, text) => {
        const { workspace } = await s.drafted(who, `${name} aside`, {
          page: key,
          values: typed(key, name, text),
        })
        expect((await who.del(`${WORKSPACES}/${workspace.key}`)).status).toBeLessThan(300)
      },
      publish: async (key, name, text) => {
        const { workspace } = await s.drafted(who, name, {
          page: key,
          values: typed(key, name, text),
        })
        await published(workspace.key)
      },
      unpublish: async (key, name) => {
        const { key: workspace } = await s.workspace(name, who)
        const inside = { 'crombolo-workspace': workspace }
        const done = await s.ask(who, 'unpublish', { page: key }, inside)
        expect(done.outcome, JSON.stringify(done)).toBe('done')
        await published(workspace)
      },
    }
    const ids = async (table: 'audit_entry' | 'content_version_record') =>
      Number(
        (
          await s.db.q
            .selectFrom(table)
            .select((eb) => eb.fn.max('id').as('n'))
            .executeTakeFirstOrThrow()
        ).n ?? 0,
      )
    const keysOf = async (table: 'content_event' | 'content_transfer_run') =>
      new Set((await s.db.q.selectFrom(table).select('id').execute()).map((r) => String(r.id)))
    const mark = async () => ({
      audit: await ids('audit_entry'),
      history: await ids('content_version_record'),
      events: await keysOf('content_event'),
      changes: await keysOf('content_transfer_run'),
    })
    /** What was written since `m`, with the pages' own names and keys taken out. */
    const since = async (m: Awaited<ReturnType<typeof mark>>, p: typeof page) => {
      const plain = (text: unknown) =>
        String(text ?? '')
          .split(p.name)
          .join('<page>')
      const audit = (
        await s.db.q
          .selectFrom('audit_entry')
          .selectAll()
          .where('id', '>', m.audit)
          .orderBy('id')
          .execute()
      ).map((a) => ({
        category: a.category,
        action: a.action,
        source: a.source,
        entityType: a.entity_type,
        entityName: plain(a.entity_name),
        detail: plain(a.detail),
        user: a.user_key,
        ipAddress: a.ip_address,
      }))
      const history = (
        await s.db.q
          .selectFrom('content_version_record')
          .select(['kind', 'workspace_id'])
          .where('id', '>', m.history)
          .orderBy('id')
          .execute()
      ).map((h) => ({ kind: h.kind, inWorkspace: h.workspace_id !== null }))
      const events = (await s.db.q.selectFrom('content_event').selectAll().execute())
        .filter((e) => !m.events.has(String(e.id)))
        .map((e) => `${e.entity_type} ${e.kind}`)
        .sort()
      const runs = (await s.db.q.selectFrom('content_transfer_run').selectAll().execute()).filter(
        (r) => !m.changes.has(String(r.id)),
      )
      const pages = runs.length
        ? await s.db.q
            .selectFrom('content_transfer_change')
            .select(['kind', 'action'])
            .where(
              'run_id',
              'in',
              runs.map((r) => r.id),
            )
            .execute()
        : []
      return {
        audit,
        history,
        events,
        change: runs.map((r) => ({
          kind: r.change_kind,
          direction: r.direction,
          name: plain(r.name),
          nodes: r.node_count,
        })),
        changed: pages.map((c) => `${c.kind} ${c.action}`).sort(),
      }
    }
    const user = (await who.json<{ id: string }>(`${V1}/user/current`)).id
    type Wrote = [action: string, on: 'Workspace' | 'Document', name: string, detail: string]
    const OPENED: Wrote = ['Open', 'Workspace', '<page>', 'Opened "<page>"']
    const THERE = 'In the workspace "<page>"'
    const MERGED = 'Through publishing the workspace "<page>"'
    const merge = (pages: number): Wrote => [
      'Publish',
      'Workspace',
      '<page>',
      `Published "<page>": ${pages} page(s), 0 move(s) or delete(s)`,
    ]
    /** What each writes, in order. */
    const before: Record<string, { audit: Wrote[]; events: string[]; nodes: number }> = {
      aside: {
        audit: [
          ['Open', 'Workspace', '<page> aside', 'Opened "<page> aside"'],
          ['Save', 'Document', '<page>', 'In the workspace "<page> aside"'],
          ['Discard', 'Workspace', '<page> aside', 'Discarded "<page> aside"'],
        ],
        events: ['Workspace workspace-discarded', 'Workspace workspace-opened'],
        nodes: 0,
      },
      publish: {
        audit: [
          OPENED,
          ['Save', 'Document', '<page>', THERE],
          ['Save', 'Document', '<page>', MERGED],
          ['Publish', 'Document', '<page>', MERGED],
          merge(1),
        ],
        events: ['Document published', 'Document saved'],
        nodes: 1,
      },
      unpublish: {
        audit: [
          OPENED,
          ['Unpublish', 'Document', '<page>', THERE],
          ['Unpublish', 'Document', '<page>', MERGED],
          merge(1),
        ],
        events: ['Document unpublished'],
        nodes: 1,
      },
    }
    for (const [does, text] of [
      ['aside', 'Set aside'],
      ['publish', 'Typed'],
      ['unpublish', ''],
    ] as const) {
      const then = await mark()
      await (now[does] as (k: string, n: string, t: string) => Promise<void>)(
        page.key,
        page.name,
        text,
      )
      const was = before[does] as (typeof before)[string]
      expect({ does, ...(await since(then, page)) }).toEqual({
        does,
        audit: was.audit.map(([action, entityType, entityName, detail]) => ({
          category: 'content',
          action,
          source: 'request',
          entityType,
          entityName,
          detail,
          user,
          ipAddress: null,
        })),
        history: [],
        events:
          was.nodes === 0
            ? was.events
            : [...was.events, 'Workspace workspace-merged', 'Workspace workspace-opened'],
        change:
          was.nodes === 0
            ? []
            : [{ kind: 'merge', direction: 'import', name: '<page>', nodes: was.nodes }],
        changed: Array.from({ length: was.nodes }, () => 'document update'),
      })
    }
    expect(await s.openWorkspaces()).toEqual([])
  }, 120_000)
})

const CLOSED = 'A page you may not open'

/** Team with Secret below it, and somebody who has all but *Read* at Secret. */
async function closedBelow(type: 'noteType' | 'policyType' = 'noteType') {
  const s = await site()
  const team = await s.page('Team')
  const secret = await s.page('Secret', s[type], team)
  const groups = new UserGroupRepository(s.db)
  const like = await groups.byAlias('editor')
  if (!like) throw new Error('There is no editor group.')
  const { id: _, ...editors } = like
  const saved = await groups.save({
    ...editors,
    key: crypto.randomUUID(),
    alias: 'narrow',
    name: 'narrow',
    granular: ['Umb.Document.Update', 'Umb.Document.Publish', 'Umb.Document.Unpublish'].map(
      (permission) => ({ key: secret, permission, context: 'Document' as const }),
    ),
  })
  expect(saved).toBe('saved')
  const narrow = await signInAsGroup(s.admin, 'narrow')
  expect((await narrow.call(`${V1}/document/${secret}`)).status).toBe(403)
  /** What this person is answered, once nothing in it names the page. */
  const asked = async (
    action: string,
    body: Record<string, unknown>,
    headers: Record<string, string> = {},
  ) => {
    const answer = await s.ask(narrow, action, { page: team, below: true, ...body }, headers)
    expect(JSON.stringify(answer)).not.toContain('Secret')
    return answer
  }
  /** The closed-out person made a member of a workspace. */
  const joins = async (workspace: string) => {
    const answer = await s.admin.post(`${WORKSPACES}/${workspace}/members`, {
      email: 'narrow@example.com',
    })
    expect(answer.status, await answer.clone().text()).toBeLessThan(300)
  }
  /** A page moved to Main's recycle bin, by a workspace of its own. */
  const gone = async (page: string) => {
    const bin = await s.workspace('Bin')
    const answer = await s.admin.call(`${V1}/document/${page}/move-to-recycle-bin`, {
      method: 'PUT',
      headers: { 'crombolo-workspace': bin.key },
    })
    expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    const done = await s.ask(s.admin, 'workspace', { workspace: bin.key, accept: ['page-deleted'] })
    expect(done.outcome, JSON.stringify(done)).toBe('done')
  }
  return { ...s, team, secret, narrow, asked, joins, gone }
}

describe('with the pages below, one of them closed to the person (story 1272)', () => {
  test('unpublish in a workspace: done as before, and the page isn’t named', async () => {
    const s = await closedBelow()
    const spring = await s.workspace('Spring', s.narrow)
    const inside = { 'crombolo-workspace': spring.key }
    for (const dryRun of [true, false]) {
      const answer = await s.asked('unpublish', { dryRun }, inside)
      expect(answer).toMatchObject({ outcome: 'done', route: 'workspace' })
      expect(answer.pages?.map(({ name }) => name)).toEqual(['Team', CLOSED])
    }
    const own = await s.workspace('Summer')
    const told = await s.ask(
      s.admin,
      'unpublish',
      { page: s.team, below: true, dryRun: true },
      { 'crombolo-workspace': own.key },
    )
    expect(told.pages?.map(({ name }) => name)).toEqual(['Team', 'Secret'])
  }, 60_000)

  for (const type of ['noteType', 'policyType'] as const)
    test(`in Main nothing is done with them, and no page is named: ${type} (story 1119)`, async () => {
      const s = await closedBelow(type)
      const before = await s.counts()
      for (const action of ['publish', 'unpublish'] as const)
        for (const dryRun of [true, false])
          for (const more of [{}, { ifCovered: 'refuse' }, { includeUnpublished: true }])
            expect(await s.asked(action, { dryRun, ...more }), action).toMatchObject({
              outcome: 'refused',
              reasons: [MAIN_MERGE_ONLY_WORDS],
            })
      const at = `${V1}/document/${s.team}`
      for (const [path, body] of [
        ['publish-with-descendants', { includeUnpublishedDescendants: true, cultures: [] }],
        ['unpublish', { cultures: null }],
      ] as const) {
        const answer = await s.narrow.put(`${at}/${path}`, body)
        expect(answer.status, path).toBe(409)
        const said = await answer.text()
        expect(said).toContain('Main takes changes only from a workspace')
        expect(said).not.toContain('Secret')
      }
      const timed = await s.narrow.post(`${PUBLISHING}/schedule`, {
        page: s.team,
        below: true,
        publishAt: new Date(Date.now() + 3_600_000).toISOString(),
      })
      expect(timed.status).toBe(409)
      expect(await timed.json()).toEqual({
        message: 'A page has no time of its own. Schedule the workspace.',
      })
      expect(await s.counts()).toEqual(before)
    }, 60_000)

  test('taken down from Main as a change of its own: done, and the page isn’t named', async () => {
    const s = await closedBelow()
    const made = await s.asked('unpublish', { asChange: true })
    expect(made).toMatchObject({ outcome: 'done', workspace: null })
    expect(made.pages?.map(({ name }) => name)).toEqual(['Team', CLOSED])
  }, 60_000)

  test('its workspace can’t be published for an empty field: the page is named, and not the field', async () => {
    const s = await closedBelow()
    const { workspace } = await s.drafted(s.admin, 'Spring', {
      page: s.secret,
      values: s.values('', 'Secret'),
    })
    await s.joins(workspace.key)
    const untold = '“Secret” isn’t ready to be published. Ask someone who can open it to see why.'
    const whole = `"Secret": Required: 'Body' must have a value before publishing.`
    const publishAt = new Date(Date.now() + 3_600_000).toISOString()
    for (const [who, says] of [
      [s.narrow, untold],
      [s.admin, whole],
    ] as const) {
      for (const body of [{ dryRun: true }, { publishAt, dryRun: true }, { publishAt }, {}]) {
        const answer = await s.ask(who, 'workspace', { workspace: workspace.key, ...body })
        expect(answer, JSON.stringify(body)).toMatchObject({ outcome: 'refused', reasons: [says] })
        if (who === s.narrow) expect(JSON.stringify(answer)).not.toContain('Body')
      }
      for (const body of [
        { rehearse: true },
        { rehearse: false },
        { rehearse: true, at: publishAt },
      ]) {
        const answer = await who.post(`${WORKSPACES}/${workspace.key}/publish`, body)
        expect(answer.status, JSON.stringify(body)).toBe(409)
        const { blockers } = (await answer.json()) as { blockers: string[] }
        expect(blockers, JSON.stringify(body)).toEqual([says])
      }
    }
  }, 60_000)

  test('who may see it names a page that is gone: the page is named, and not why', async () => {
    const s = await closedBelow()
    const login = await s.page('Login')
    const group = await s.admin.post(`${V1}/member-group`, { name: 'Friends' })
    expect(group.status).toBeLessThan(300)
    const work = await s.workspace('Spring')
    const limited = await s.admin.call(`${V1}/document/${s.secret}/public-access`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': work.key },
      body: JSON.stringify({
        loginDocument: { id: login },
        errorDocument: { id: login },
        memberUserNames: [],
        memberGroupNames: ['Friends'],
      }),
    })
    expect(limited.status, await limited.clone().text()).toBeLessThan(300)
    await s.gone(login)
    await s.joins(work.key)
    const says = {
      narrow: '“Secret” isn’t ready to be published. Ask someone who can open it to see why.',
      admin: '"Secret": who may see it names its error page, which is in the recycle bin in Main.',
    }
    for (const who of ['narrow', 'admin'] as const) {
      const shown = await s[who].json<{ findings: Array<{ says: string }> }>(
        `${WORKSPACES}/${work.key}/publish`,
      )
      expect(shown.findings.map((f) => f.says)).toEqual([says[who]])
      expect(JSON.stringify(shown)).not.toContain('untold')
      const stopped = await s[who].post(`${WORKSPACES}/${work.key}/publish`, {})
      const answer = (await stopped.json()) as { blockers?: string[] }
      // Who may not open the page may not change who sees it, and is refused before it is tried.
      if (who === 'narrow') {
        expect(stopped.status).toBe(403)
        expect(JSON.stringify(answer)).not.toMatch(/sign-in|error page|Login/)
      } else {
        expect(stopped.status).toBe(409)
        expect(answer.blockers).toEqual([says.admin])
      }
    }
  }, 60_000)

  test('a page made under one Main has binned since: the page it is under isn’t named', async () => {
    const s = await closedBelow()
    const { workspace } = await s.drafted(s.admin, 'Spring', {
      values: s.newPage('Note', s.noteType, s.secret),
    })
    await s.gone(s.secret)
    await s.joins(workspace.key)
    const says =
      'Its parent is in the recycle bin in Main: move "Note" somewhere in the workspace first. Move it to the top level to keep it there.'
    for (const who of [s.narrow, s.admin]) {
      const answer = await who.post(`${WORKSPACES}/${workspace.key}/publish`, { rehearse: true })
      expect(answer.status).toBe(409)
      const { blockers } = (await answer.json()) as { blockers: string[] }
      expect(blockers).toEqual([says])
    }
  }, 60_000)

  test('two published as one: what stops the page is said in its workspace’s name', async () => {
    const s = await closedBelow()
    const { workspace: first } = await s.drafted(s.admin, 'First', {
      page: s.team,
      values: s.values('Us', 'Team'),
    })
    const { workspace: then } = await s.drafted(s.admin, 'Then', {
      page: s.secret,
      values: s.values('', 'Secret'),
    })
    for (const { key } of [first, then]) await s.joins(key)
    const answer = await s.narrow.post(`${WORKSPACES}/publish`, {
      workspaces: [first.key, then.key],
      rehearse: true,
    })
    expect(answer.status).toBe(409)
    const { blockers } = (await answer.json()) as { blockers: string[] }
    expect(blockers).toHaveLength(1)
    expect(blockers[0]).toStartWith('In "Then": ')
    expect(blockers[0]).toEndWith(
      '“Secret” isn’t ready to be published. Ask someone who can open it to see why.',
    )
    expect(blockers[0]).not.toContain('Body')
  }, 60_000)
})
