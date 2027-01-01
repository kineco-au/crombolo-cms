/**
 * Story 785: one request for each publishing action, at `<plugin>/api/publishing/{action}`.
 * The route is the site's: Main directly, Main by a merge through a workspace named after the
 * page, or the caller's own workspace. It opens, writes, merges and undoes what it opened; a dry
 * run writes nothing; what a workflow covers is sent for approval; and nothing gets round a rule
 * the back office's own buttons keep.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ApprovalNoticeRepository,
  ContentTypeRepository,
  DocumentRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { COVERED } from '../packages/server/src/workspaces.ts'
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
  outcome: 'done' | 'sent' | 'needs-approval' | 'refused'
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
  blocked?: Array<{ name: string; reasons: string[] }>
  covered?: { workflow: string; page: string }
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

async function site(options: { workspaceOnly: boolean; withoutApproval?: boolean }) {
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
    writesMain: '1119',
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      mainWorkspaceOnly: options.workspaceOnly,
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
  /** A page made and published in Main, through a merged workspace where Main takes merges only. */
  const page = async (name: string, type = noteType, parent: string | null = null) => {
    const done = await ask(admin, 'publish', {
      values: newPage(name, type, parent),
      ...(type === policyType ? { withoutApproval: 'Set up' } : {}),
    })
    expect(done.outcome, JSON.stringify(done)).toBe('done')
    return done.pages?.[0]?.key as string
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

describe('each action does the whole job, wherever Main takes it (story 785)', () => {
  test('where Main can be changed directly: in Main, opening nothing', async () => {
    const s = await site({ workspaceOnly: false })
    const key = await s.page('Hours')
    expect((await s.doc(key))?.published).toBe(true)
    const saved = await s.ask(s.editor, 'save-draft', {
      page: key,
      values: s.values('Nine to six', 'Hours'),
    })
    expect(saved).toMatchObject({ outcome: 'done', route: 'main', workspace: null })
    expect((await s.doc(key))?.edited).toBe(true)
    const published = await s.ask(s.editor, 'publish', { page: key })
    expect(published).toMatchObject({ outcome: 'done', route: 'main', name: 'Hours' })
    expect((await s.doc(key))?.edited).toBe(false)
    const down = await s.ask(s.editor, 'unpublish', { page: key })
    expect(down).toMatchObject({ outcome: 'done', route: 'main' })
    expect((await s.doc(key))?.published).toBe(false)
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)

  test('a page has no time of its own, whichever way one is asked for (story 1122)', async () => {
    const s = await site({ workspaceOnly: false })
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

  test('where Main takes changes only from a workspace: through a workspace named after the page, merged', async () => {
    const s = await site({ workspaceOnly: true })
    const key = await s.page('Hours')
    const done = await s.ask(s.editor, 'publish', {
      page: key,
      values: s.values('Eight to eight', 'Hours'),
    })
    expect(done).toMatchObject({ outcome: 'done', route: 'to-main', name: 'Hours' })
    expect(done.workspace?.name).toBe('Hours')
    expect(done.changeId).toEqual(expect.any(String))
    expect(await s.body(key)).toBe('Eight to eight')
    expect((await s.doc(key))?.edited).toBe(false)
    const draft = await s.ask(s.editor, 'save-draft', {
      page: key,
      values: s.values('Draft hours', 'Hours'),
    })
    expect(draft).toMatchObject({ outcome: 'done', route: 'to-main' })
    expect((await s.doc(key))?.edited).toBe(true)
    const down = await s.ask(s.editor, 'unpublish', { page: key })
    expect(down).toMatchObject({ outcome: 'done', route: 'to-main' })
    expect((await s.doc(key))?.published).toBe(false)
    expect(await s.openWorkspaces()).toEqual([])
    // As the buttons' own: the workspace opened, the page written there, and the merge.
    const audit = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'entity_name', 'detail'])
      .where('entity_name', '=', 'Hours')
      .execute()
    const actions = audit.map((a) => String(a.action))
    expect(actions).toContain('Open')
    expect(actions).toContain('Publish')
    expect(audit.some((a) => String(a.detail ?? '').startsWith('In the workspace "Hours"'))).toBe(
      true,
    )
  }, 60_000)

  test('in a workspace: held there, Main as it was', async () => {
    const s = await site({ workspaceOnly: true })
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

  test('a new page, made and published in one request', async () => {
    const s = await site({ workspaceOnly: true })
    const done = await s.ask(s.editor, 'publish', { values: s.newPage('Visit us') })
    expect(done).toMatchObject({ outcome: 'done', route: 'to-main', name: 'Visit us' })
    const key = done.pages?.[0]?.key as string
    expect((await s.doc(key))?.published).toBe(true)
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)
})

describe('a dry run writes nothing (story 785)', () => {
  test('no workspace, no version, no audit entry and no event; what it would do and take', async () => {
    const s = await site({ workspaceOnly: true })
    const parent = await s.page('Hours')
    const child = await s.page('Holidays', s.noteType, parent)
    await s.ask(s.admin, 'save-draft', { page: child, values: s.values('Draft', 'Holidays') })
    const before = await s.counts()
    const answer = await s.ask(s.editor, 'publish', {
      page: parent,
      values: s.values('Typed', 'Hours'),
      below: true,
      dryRun: true,
    })
    expect(answer).toMatchObject({ outcome: 'done', route: 'to-main', dryRun: true })
    expect(answer.takes).toEqual([{ key: child, name: 'Holidays' }])
    const refused = await s.ask(s.writer, 'publish', { page: parent, dryRun: true })
    expect(refused).toMatchObject({ outcome: 'refused', dryRun: true, kind: 'forbidden' })
    expect(await s.counts()).toEqual(before)
    expect(await s.body(parent)).toBe('Hours text')
  }, 60_000)
})

describe('a refusal says where the work is (story 785)', () => {
  test('one before anything is saved leaves no workspace', async () => {
    const s = await site({ workspaceOnly: true })
    const key = await s.page('Hours')
    const refused = await s.ask(s.editor, 'publish', { page: key, values: s.values('', 'Hours') })
    expect(refused).toMatchObject({ outcome: 'refused', stage: 'work', keptIn: null })
    expect(await s.openWorkspaces()).toEqual([])
    expect(await s.body(key)).toBe('Hours text')
  }, 60_000)

  test('one at the merge keeps the workspace and names it: a draft in Main the publish would take', async () => {
    const s = await site({ workspaceOnly: true })
    const key = await s.page('Hours')
    await s.ask(s.admin, 'save-draft', { page: key, values: s.values('Draft', 'Hours') })
    const refused = await s.ask(s.editor, 'publish', { page: key })
    expect(refused).toMatchObject({ outcome: 'refused', stage: 'publish' })
    expect(refused.keptIn?.name).toBe('Hours')
    expect(refused.reasons?.join(' ')).toContain('also publishes changes made to it in Main')
    expect((await s.openWorkspaces()).map((w) => w.key)).toEqual([refused.keptIn?.key as string])
    expect((await s.doc(key))?.edited).toBe(true)
  }, 60_000)

  test('a request cut off halfway leaves the finished work, never an empty workspace', async () => {
    const s = await site({ workspaceOnly: true })
    const key = await s.page('Hours')
    const mergedBefore = (await new WorkspaceRepository(s.db).all()).filter(
      (w) => w.state === 'merged',
    ).length
    const cut = new AbortController()
    const sent = s.editor
      .call(`${PUBLISHING}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page: key, values: s.values('Cut off', 'Hours') }),
        signal: cut.signal,
      })
      .catch(() => undefined)
    cut.abort()
    await sent
    const settled = async () => {
      const open = await s.openWorkspaces()
      const merged = (await new WorkspaceRepository(s.db).all()).filter((w) => w.state === 'merged')
      return { open: open.length, merged: merged.length - mergedBefore, body: await s.body(key) }
    }
    for (let i = 0; i < 100 && (await settled()).merged === 0; i++) await Bun.sleep(100)
    expect(await settled()).toEqual({ open: 0, merged: 1, body: 'Cut off' })
  }, 60_000)
})

describe('what a workflow covers waits for approval (story 785)', () => {
  test('sent for approval, with its note, unless send is false', async () => {
    const s = await site({ workspaceOnly: false })
    const key = await s.page('Recall', s.policyType)
    const sent = await s.ask(s.editor, 'publish', {
      page: key,
      values: s.values('Recalled', 'Recall'),
      note: 'Please look today',
    })
    expect(sent).toMatchObject({ outcome: 'sent', workflow: { name: 'Sign-off' } })
    expect(await s.body(key)).toBe('Recall text')
    const held = await new WorkspaceRepository(s.db).byKey(sent.workspace?.key as string)
    expect(held?.sent).toBe(true)
    const request = await s.db.q
      .selectFrom('workspace_request')
      .select('note')
      .where('workspace_id', '=', held?.id as number)
      .executeTakeFirst()
    expect(request?.note).toBe('Please look today')
    const kept = await s.ask(s.editor, 'publish', { page: key, send: false })
    expect(kept).toMatchObject({ outcome: 'needs-approval', workflow: { name: 'Sign-off' } })
    expect(
      (await new WorkspaceRepository(s.db).byKey(kept.workspace?.key as string))?.sent ?? false,
    ).toBe(false)
  }, 60_000)
})

describe('no new way round anything (story 785)', () => {
  test('a person without the permission', async () => {
    const s = await site({ workspaceOnly: true })
    const key = await s.page('Hours')
    const refused = await s.ask(s.writer, 'publish', { page: key })
    expect(refused).toMatchObject({ outcome: 'refused', kind: 'forbidden', keptIn: null })
    expect(refused.reasons).toEqual(['You may not do that to this page.'])
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)

  test('a page a workflow covers', async () => {
    const s = await site({ workspaceOnly: true })
    const key = await s.page('Recall', s.policyType)
    const answer = await s.ask(s.editor, 'publish', {
      page: key,
      values: s.values('Changed', 'Recall'),
      send: false,
    })
    expect(answer.outcome).toBe('needs-approval')
    expect(await s.body(key)).toBe('Recall text')
  }, 60_000)

  test('a page below that one covers', async () => {
    const s = await site({ workspaceOnly: true })
    const parent = await s.page('Hours')
    await s.page('Warning', s.policyType, parent)
    const answer = await s.ask(s.editor, 'publish', { page: parent, below: true })
    expect(answer).toMatchObject({ outcome: 'sent', workflow: { name: 'Sign-off' } })
    const refused = await s.ask(s.editor, 'publish', {
      page: parent,
      below: true,
      ifCovered: 'refuse',
    })
    expect(refused.reasons).toEqual(['Sign-off covers "Warning".'])
  }, 60_000)

  test('a conflict: saved into a workspace that already changes the page', async () => {
    const s = await site({ workspaceOnly: true })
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

  test('a draft in Main the publish would take, unless it is a page below', async () => {
    const s = await site({ workspaceOnly: true })
    const parent = await s.page('Hours')
    const child = await s.page('Holidays', s.noteType, parent)
    await s.ask(s.admin, 'save-draft', { page: child, values: s.values('Draft', 'Holidays') })
    const below = await s.ask(s.editor, 'publish', { page: parent, below: true })
    expect(below).toMatchObject({ outcome: 'done', takes: [{ key: child, name: 'Holidays' }] })
    expect(await s.body(child)).toBe('Draft')
    expect((await s.doc(child))?.edited).toBe(false)
  }, 60_000)

  test('content locked', async () => {
    const s = await site({ workspaceOnly: false })
    const key = await s.page('Hours')
    s.admin.server.config.contentEditing = 'locked'
    const answer = await s.editor.call(`${PUBLISHING}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ page: key }),
    })
    expect(answer.status).toBe(409)
    expect((await s.doc(key))?.edited).toBe(false)
  }, 60_000)

  test("an administrator's right to publish without approval, recorded and told", async () => {
    const s = await site({ workspaceOnly: false })
    const key = await s.page('Recall', s.policyType)
    const done = await s.ask(s.admin, 'publish', {
      page: key,
      values: s.values('Recalled now', 'Recall'),
      withoutApproval: 'Product recall',
    })
    expect(done).toMatchObject({ outcome: 'done', route: 'main' })
    expect(await s.body(key)).toBe('Recalled now')
    const legal = await s.legal.json<{ id: string }>(`${V1}/user/current`)
    const told = await new ApprovalNoticeRepository(s.db).toldTo(legal.id, 'unread')
    expect(told.some((t) => t.reason === 'Product recall')).toBe(true)
    const noReason = await s.ask(s.admin, 'publish', { page: key, withoutApproval: ' ' })
    expect(noReason.reasons).toEqual(['Give a reason to publish without approval.'])
  }, 60_000)

  test("an editor's rights: no publishing without approval, and none where the site has it off", async () => {
    const s = await site({ workspaceOnly: true, withoutApproval: false })
    const key = await s.page('Hours')
    const recall = await s.ask(s.admin, 'publish', {
      values: s.newPage('Recall', s.policyType),
      send: false,
    })
    expect(recall.outcome).toBe('needs-approval')
    const editor = await s.ask(s.editor, 'publish', {
      values: s.newPage('Notice', s.policyType),
      withoutApproval: 'Because',
    })
    expect(editor.reasons).toEqual(['Publishing without approval is turned off on this site.'])
    expect((await s.doc(key))?.published).toBe(true)
  }, 60_000)
})

describe('taking down is not part of publishing a workspace (stories 785, 788)', () => {
  test('a time to unpublish at is refused, saying why, and nothing is published', async () => {
    const s = await site({ workspaceOnly: true })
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

describe("what the buttons' requests leave where a workflow covers (story 785)", () => {
  test('a covered page below: the change kept, unsent, the drafts below with it, as the merge refused it', async () => {
    const s = await site({ workspaceOnly: true })
    const parent = await s.page('Hours')
    const warning = await s.page('Warning', s.policyType, parent)
    const child = await s.page('Holidays', s.noteType, parent)
    await s.ask(s.admin, 'save-draft', { page: child, values: s.values('Draft', 'Holidays') })
    const kept = await s.ask(s.editor, 'publish', {
      page: parent,
      values: s.values('Typed', 'Hours'),
      below: true,
      includeUnpublished: true,
      send: false,
    })
    expect(kept).toMatchObject({ outcome: 'needs-approval', workflow: { name: 'Sign-off' } })
    expect(kept.workspace?.name).toBe('Hours')
    const key = kept.workspace?.key as string
    const held = await new WorkspaceRepository(s.db).byKey(key)
    expect(held?.state).toBe('open')
    expect(held?.sent ?? false).toBe(false)
    expect(await s.body(parent)).toBe('Hours text')
    const docs = new DocumentRepository(s.db).inWorkspace(held?.id as number)
    expect((await docs.byKey(parent))?.edited).toBe(false)
    expect((await docs.byKey(child))?.edited).toBe(false)
    expect((await s.doc(child))?.edited).toBe(true)
    expect(kept.pages?.filter((p) => p.changed).map((p) => p.key)).toContain(child)
    expect(kept.pages?.map((p) => p.key)).toContain(warning)
    const merge = await s.editor.call(`${WORKSPACES}/${key}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accept: ['publishes-shared-draft'] }),
    })
    expect(merge.status).toBe(409)
    expect(((await merge.json()) as { message: string }).message).toBe(COVERED)
  }, 60_000)

  test('a covered draft below that is left out holds nothing back', async () => {
    const s = await site({ workspaceOnly: true })
    const parent = await s.page('Hours')
    const warning = await s.page('Warning', s.policyType, parent)
    expect((await s.ask(s.editor, 'unpublish', { page: warning })).outcome).toBe('done')
    const done = await s.ask(s.editor, 'publish', {
      page: parent,
      values: s.values('Typed', 'Hours'),
      below: true,
      includeUnpublished: false,
      send: false,
    })
    expect(done, JSON.stringify(done)).toMatchObject({ outcome: 'done', route: 'to-main' })
    expect(await s.body(parent)).toBe('Typed')
    expect((await s.doc(warning))?.published).toBe(false)
  }, 60_000)

  test('a page covered since it was opened is kept too; its take-down is judged as one', async () => {
    const s = await site({ workspaceOnly: true })
    const key = await s.page('Recall', s.policyType)
    const kept = await s.ask(s.editor, 'publish', {
      page: key,
      values: s.values('Changed', 'Recall'),
      send: false,
    })
    expect(kept).toMatchObject({ outcome: 'needs-approval', workspace: { name: 'Recall' } })
    expect((await s.openWorkspaces()).map((w) => Boolean(w.sent))).toEqual([false])
    const down = await s.ask(s.editor, 'unpublish', { page: key, send: false })
    expect(down).toMatchObject({ outcome: 'done', route: 'to-main' })
    expect((await s.doc(key))?.published).toBe(false)
  }, 60_000)
})

describe("the buttons' writes, as the built-in ones wrote them (story 785)", () => {
  test('the audit log, the change, its history and the events of each are as before', async () => {
    const s = await site({ workspaceOnly: true })
    const who = s.editor
    const page = { parent: await s.page('Asked'), name: 'Asked', child: 'Asked below' }
    const made = await s.ask(s.admin, 'save-draft', {
      values: s.newPage(page.child, s.noteType, page.parent),
    })
    expect(made.outcome, JSON.stringify(made)).toBe('done')
    const _at = new Date(Date.now() + 86_400_000).toISOString()
    const typed = (key: string, name: string, text: string) => ({
      ...s.values(text, name),
      id: key,
      documentType: { id: s.noteType },
      template: null,
      parent: null,
    })
    /** The one request each button makes now (`publish-to-main-model.js`). */
    const now: Record<string, (key: string, name: string, text: string) => Promise<void>> = {
      aside: async (key, name, text) => {
        const done = await s.ask(who, 'save-draft', {
          page: key,
          values: typed(key, name, text),
          into: { name: `${name} aside` },
        })
        expect(done.outcome, JSON.stringify(done)).toBe('done')
        const discarded = await who.call(`${WORKSPACES}/${done.workspace?.key}`, {
          method: 'DELETE',
        })
        expect(discarded.status).toBeLessThan(300)
      },
      publish: async (key, name, text) => {
        const done = await s.ask(who, 'publish', {
          page: key,
          send: false,
          values: typed(key, name, text),
        })
        expect(done.outcome, JSON.stringify(done)).toBe('done')
      },
      descendants: async (key, name, text) => {
        const done = await s.ask(who, 'publish', {
          page: key,
          send: false,
          values: typed(key, name, text),
          below: true,
          includeUnpublished: true,
        })
        expect(done.outcome, JSON.stringify(done)).toBe('done')
      },
      unpublish: async (key) => {
        const done = await s.ask(who, 'unpublish', { page: key, send: false })
        expect(done.outcome, JSON.stringify(done)).toBe('done')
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
          .split(p.child)
          .join('<below>')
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
    /** What each wrote when the browser sent its steps one at a time, as recorded in 0.110.0. */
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
          ['SaveAndPublish', 'Document', '<page>', THERE],
          ['Save', 'Document', '<page>', MERGED],
          ['Publish', 'Document', '<page>', MERGED],
          merge(1),
        ],
        events: ['Document published', 'Document saved'],
        nodes: 1,
      },
      descendants: {
        audit: [
          OPENED,
          ['Save', 'Document', '<page>', THERE],
          ['PublishWithDescendants', 'Document', '<page>', THERE],
          ['Save', 'Document', '<page>', MERGED],
          ['Publish', 'Document', '<page>', MERGED],
          ['Publish', 'Document', '<below>', MERGED],
          merge(2),
        ],
        events: ['Document published', 'Document published', 'Document saved'],
        nodes: 2,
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
      ['descendants', 'All below'],
      ['unpublish', ''],
    ] as const) {
      const then = await mark()
      await (now[does] as (k: string, n: string, t: string) => Promise<void>)(
        page.parent,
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
  const s = await site({ workspaceOnly: true })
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
  return { ...s, team, secret, narrow, asked }
}

describe('with the pages below, one of them closed to the person (story 1272)', () => {
  for (const action of ['publish', 'unpublish'] as const)
    test(`${action}: done as before, and the page isn’t named`, async () => {
      const s = await closedBelow()
      const tried = await s.asked(action, { dryRun: true })
      expect(tried).toMatchObject({ outcome: 'done', dryRun: true })
      expect(tried.pages?.map(({ name }) => name)).toEqual(['Team', CLOSED])
      const done = await s.asked(action, {})
      expect(done).toMatchObject({ outcome: 'done', route: 'to-main' })
      expect(done.pages?.map(({ name, changed }) => [name, changed])).toEqual([
        ['Team', true],
        [CLOSED, true],
      ])
      expect((await s.doc(s.secret))?.published).toBe(action === 'publish')
      const told = await s.ask(s.admin, action, { page: s.team, below: true, dryRun: true })
      expect(told.pages?.map(({ name }) => name)).toEqual(['Team', 'Secret'])
    }, 60_000)

  test('unpublish in a workspace', async () => {
    const s = await closedBelow()
    const spring = await s.workspace('Spring', s.narrow)
    const inside = { 'crombolo-workspace': spring.key }
    for (const dryRun of [true, false]) {
      const answer = await s.asked('unpublish', { dryRun }, inside)
      expect(answer).toMatchObject({ outcome: 'done', route: 'workspace' })
      expect(answer.pages?.map(({ name }) => name)).toEqual(['Team', CLOSED])
    }
  }, 60_000)

  test('publish, with a draft of it in Main taken too', async () => {
    const s = await closedBelow()
    await s.ask(s.admin, 'save-draft', { page: s.secret, values: s.values('Draft', 'Secret') })
    for (const dryRun of [true, false])
      expect((await s.asked('publish', { dryRun })).takes).toEqual([
        { key: s.secret, name: CLOSED },
      ])
    expect(await s.body(s.secret)).toBe('Draft')
  }, 60_000)

  test('publish, with what it can’t be published for', async () => {
    const s = await closedBelow()
    await s.ask(s.admin, 'save-draft', { page: s.secret, values: s.values('', 'Secret') })
    const answer = await s.asked('publish', {})
    expect(answer).toMatchObject({ outcome: 'refused', blocked: [{ name: CLOSED }] })
  }, 60_000)

  test('publish, with a workflow covering it', async () => {
    const s = await closedBelow('policyType')
    const refused = await s.asked('publish', { ifCovered: 'refuse' })
    expect(refused).toMatchObject({
      reasons: [`Sign-off covers "${CLOSED}".`],
      covered: { workflow: 'Sign-off', page: CLOSED },
    })
    for (const dryRun of [true, false]) {
      const sent = await s.asked('publish', { dryRun })
      expect(sent.outcome).toBe('sent')
      expect(sent.pages?.map(({ name }) => name)).toEqual(['Team', CLOSED])
    }
  }, 60_000)
})
