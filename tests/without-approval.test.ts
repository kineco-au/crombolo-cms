/**
 * Story 672: an administrator merges without approval, with a reason. Only an administrator,
 * only with a typed reason, on a waiting workspace and in Main; the merge rehearses as any
 * other; the change, the request and the audit log record it; each workflow's approvers are
 * told once; a site setting turns it off; CI and API clients never.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import {
  ApprovalNoticeRepository,
  ChangeRepository,
  ContentTypeRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { toldWords, WITHOUT_APPROVAL_WORDS, withoutApprovalRefusal } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`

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

const workflow = (
  alias: string,
  name: string,
  typeAlias: string,
  more: string,
) => `import { workflow } from '@crombolo/crombolo/schema'
import { ${typeAlias} } from '../../components/content-types/${typeAlias}.type.ts'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { contentTypes: [${typeAlias}] },
  ${more}
  stages: [{ alias: 'legal', name: '${name} stage', approvers: ['legal'], sendBack: 'editor' }],
})
`

interface Shown {
  key: string
  state: string
  outcome: string | null
  changeKey: string | null
  can: { publishWithoutApproval: boolean }
  workflows: Array<{
    workflow: { alias: string; name: string }
    state: string
    history: Array<{ kind: string; comment: string | null; by: { name: string } | null }>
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

/** Notices under Legal, which publishers may not skip; policies under Editorial, which they may. */
async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'without-approval-'))
  dirs.push(root)
  const files: Record<string, string> = { 'schema/schema.ts': SCHEMA_TS }
  for (const [alias, name] of [
    ['notice', 'Notice'],
    ['policy', 'Policy'],
  ] as const) {
    files[`components/content-types/${alias}.type.ts`] = type(alias, name)
    files[`components/content-types/${alias}.tsx`] = 'export default () => <main />\n'
  }
  files['components/workflows/legal.ts'] = workflow(
    'legal',
    'Legal',
    'notice',
    'publishersMaySkip: false,',
  )
  files['components/workflows/editorial.ts'] = workflow(
    'editorial',
    'Editorial',
    'policy',
    'publishersMaySkip: true,',
  )
  writeFiles(root, files)
  const admin = await signedInServer({
    asksMain: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      ...config,
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  expect(
    await groups.save({
      ...writer,
      key: crypto.randomUUID(),
      alias: 'legal',
      name: 'legal',
      sections: [...writer.sections],
    }),
  ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    legal: await signInAsGroup(admin, 'legal'),
  }
  open.push(people.editor, people.legal)
  const types = new ContentTypeRepository(db)
  const call = (
    who: Harness,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const newPage = async (typeAlias: string, name: string) => ({
    documentType: { id: (await types.byAlias(typeAlias))?.key },
    template: null,
    parent: null,
    values: values(`${name} text`),
    variants: [{ culture: null, segment: null, name }],
  })
  const publish = { publishSchedules: [{ culture: null }] }
  /** A workspace of the editor's with a new notice in it. */
  const workspace = async (name: string, page: string) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    const inIt = { 'crombolo-workspace': key }
    const done = await ok(
      await call(people.editor, 'POST', `${V1}/document`, await newPage('notice', page), inIt),
      201,
    )
    const pageKey = done.headers.get('umb-generated-resource') as string
    return { key, page: pageKey }
  }
  const findings = async (key: string) =>
    (
      await people.editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/publish`)
    ).findings.map((f) => f.id)
  const send = async (key: string) =>
    ok(
      await call(people.editor, 'POST', `${WORKSPACES}/${key}/send`, {
        accept: await findings(key),
      }),
      201,
    )
  const request = async (who: Harness, key: string) =>
    (await who.json<{ request: Shown | null; past: Shown[] }>(`${WORKSPACES}/${key}/request`))
      .request
  const without = (who: Harness, key: string, body: Record<string, unknown>) =>
    call(who, 'POST', `${WORKSPACES}/${key}/without-approval`, body)
  const audit = async (key: string) =>
    (
      await db.q
        .selectFrom('audit_entry')
        .select(['action', 'detail', 'user_name'])
        .where('entity_key', '=', key)
        .orderBy('id')
        .execute()
    ).map((a) => ({ action: String(a.action), detail: String(a.detail ?? '') }))
  const published = async (key: string) =>
    (await admin.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state
  const told = async (who: Harness) =>
    (
      await who.json<{ items: Array<{ kind: string; reason?: string; workflows?: string[] }> }>(
        `${INBOX}?show=you&kind=not-approved`,
      )
    ).items
  return {
    admin,
    db,
    people,
    call,
    ok,
    newPage,
    publish,
    workspace,
    send,
    request,
    without,
    audit,
    published,
    told,
  }
}

describe('who may publish without approval, by the rule alone (story 672)', () => {
  const admin = { id: 'a', isAdmin: true }
  test('an administrator signed in as themselves, with a reason, on a site that allows it', () => {
    const asked = { on: true, apiUser: false, reason: 'Recall' }
    expect(withoutApprovalRefusal(admin, asked)).toBeUndefined()
    expect(withoutApprovalRefusal(admin, { ...asked, on: false })).toBe(WITHOUT_APPROVAL_WORDS.off)
    expect(withoutApprovalRefusal({ ...admin, ci: { rule: 'r' } }, asked)).toBe(
      WITHOUT_APPROVAL_WORDS.ci,
    )
    expect(withoutApprovalRefusal(admin, { ...asked, apiUser: true })).toBe(
      WITHOUT_APPROVAL_WORDS.apiClient,
    )
    expect(withoutApprovalRefusal({ ...admin, viaExchange: { provider: 'gh' } }, asked)).toBe(
      WITHOUT_APPROVAL_WORDS.exchanged,
    )
    expect(withoutApprovalRefusal({ id: 'w', isAdmin: false }, asked)).toBe(
      WITHOUT_APPROVAL_WORDS.notAdmin,
    )
    expect(withoutApprovalRefusal(undefined, asked)).toBe(WITHOUT_APPROVAL_WORDS.notAdmin)
    expect(withoutApprovalRefusal(admin, { ...asked, reason: '   ' })).toBe(
      WITHOUT_APPROVAL_WORDS.noReason,
    )
    // Asked only whether it is offered, no reason is needed yet.
    expect(withoutApprovalRefusal(admin, { on: true, apiUser: false })).toBeUndefined()
  })

  test('the e-mail says who went ahead, past which workflows, and why', () => {
    const words = toldWords({
      subject: { kind: 'workspace', key: 'k', name: 'Recall notice' },
      workflows: ['Legal', 'Brand'],
      reason: 'Product recall',
      by: { key: 'a', name: 'Ada' },
    })
    expect(words.subject).toBe('Not approved: Recall notice')
    expect(words.text).toBe(
      'Ada published "Recall notice" without the approval of "Legal" and "Brand".\n\nReason: Product recall',
    )
  })
})

describe(`a waiting workspace merged without approval (${dialectUnderTest}, story 672)`, () => {
  test('only an administrator, only with a reason; then merged, recorded, and its approvers told once', async () => {
    const s = await site()
    const { key, page } = await s.workspace('Recall notice', 'Recall')
    await s.send(key)
    expect((await s.request(s.admin, key))?.can.publishWithoutApproval).toBe(true)
    expect((await s.request(s.people.editor, key))?.can.publishWithoutApproval).toBe(false)

    const said = async (who: Harness, body: Record<string, unknown>) => {
      const answer = await s.without(who, key, body)
      return [answer.status, ((await answer.json()) as { message: string }).message]
    }
    expect(await said(s.people.editor, { reason: 'Recall' })).toEqual([
      403,
      WITHOUT_APPROVAL_WORDS.notAdmin,
    ])
    expect(await said(s.admin, { reason: '  ' })).toEqual([403, WITHOUT_APPROVAL_WORDS.noReason])
    expect(await said(s.admin, {})).toEqual([403, WITHOUT_APPROVAL_WORDS.noReason])
    // Asked only, nothing changes.
    const rehearsed = await s.ok(
      await s.without(s.admin, key, { reason: 'Recall', rehearse: true }),
    )
    expect(((await rehearsed.json()) as { workflows: string[] }).workflows).toEqual(['Legal'])
    expect((await s.request(s.admin, key))?.state).toBe('waiting')
    expect(await s.told(s.people.legal)).toEqual([])

    const done = (await (
      await s.ok(await s.without(s.admin, key, { reason: 'Product recall' }))
    ).json()) as { workflows: string[]; request: Shown }
    expect(done.workflows).toEqual(['Legal'])
    expect(done.request.state).toBe('published')
    expect(done.request.outcome).toContain('Not approved')
    expect(done.request.outcome).toContain('Product recall')
    expect(done.request.workflows.map((w) => w.state)).toEqual(['not-approved'])
    const history = done.request.workflows[0]?.history.at(-1)
    expect(history).toMatchObject({ kind: 'not-approved', comment: 'Product recall' })
    expect(await s.published(page)).toBe('Published')

    // The change carries it: not approved, by whom and why.
    const change = (await new ChangeRepository(s.db).list(0, 20)).items.find(
      (c) => c.key === done.request.changeKey,
    )
    expect(change?.approvals).toEqual([
      {
        workflow: 'Legal',
        approvedBy: [],
        notApproved: {
          by: { key: expect.any(String), name: expect.any(String) },
          reason: 'Product recall',
        },
      },
    ])
    // The audit log too, not as approved.
    const audited = await s.audit(key)
    const merged = audited.find((a) => a.action === 'Published without approval')
    expect(merged?.detail).toBe(
      'Published "Recall notice" without the approval of "Legal": Product recall',
    )
    expect(audited.map((a) => a.action)).not.toContain('Published on approval')
    expect(audited.find((a) => a.action === 'Publish')?.detail).toContain('without the approval of')

    // Its approver is told once, in their Inbox; the administrator is not.
    const inbox = await s.told(s.people.legal)
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({
      kind: 'not-approved',
      reason: 'Product recall',
      workflows: ['Legal'],
    })
    expect(await s.told(s.admin)).toEqual([])
    const legal = await s.people.legal.json<{ id: string }>(`${V1}/user/current`)
    const notices = new ApprovalNoticeRepository(s.db)
    expect(
      await notices.tell([legal.id], {
        subject: { kind: 'workspace', key, name: 'Recall notice' },
        workflows: ['Legal'],
        reason: 'Product recall',
        by: { key: crypto.randomUUID(), name: 'x' },
      }),
    ).toHaveLength(1)
    // Read, it leaves what waits on them.
    const id = (await notices.toldTo(legal.id, 'unread'))[0]?.id as number
    await s.ok(await s.call(s.people.legal, 'POST', `${INBOX}/not-approved/${id}/read`), 204)
    expect(await s.call(s.people.editor, 'POST', `${INBOX}/not-approved/${id}/read`)).toMatchObject(
      { status: 404 },
    )
  })

  test('the merge rehearses as any other: a conflict refuses it, and nothing changes', async () => {
    const s = await site()
    const page = await inMain(
      s.admin,
      async (main) =>
        (
          await s.ok(await main.post(`${V1}/document`, await s.newPage('notice', 'Hours')), 201)
        ).headers.get('umb-generated-resource') as string,
      { reason: 'Fix' },
    )
    const ws = await s.ok(await s.call(s.people.editor, 'POST', WORKSPACES, { name: 'Hours' }), 201)
    const key = ((await ws.json()) as { key: string }).key
    const body = (text: string) => ({
      template: null,
      values: [{ alias: 'body', culture: null, segment: null, value: text }],
      variants: [{ culture: null, segment: null, name: 'Hours' }],
    })
    await s.ok(
      await s.call(s.people.editor, 'PUT', `${V1}/document/${page}`, body('workspace'), {
        'crombolo-workspace': key,
      }),
    )
    await s.send(key)
    // Main changes the same page while it waits.
    await inMain(
      s.admin,
      async (main) => s.ok(await main.put(`${V1}/document/${page}`, body('main'))),
      { reason: 'Fix' },
    )
    const refused = await s.without(s.admin, key, { reason: 'Fix' })
    expect(refused.status).toBe(409)
    const answer = (await refused.json()) as { message: string; blockers: string[] }
    expect(answer.message).toBe('It cannot be published as it is.')
    expect(answer.blockers.length).toBeGreaterThan(0)
    expect((await s.request(s.admin, key))?.state).toBe('waiting')
  })

  test('a workspace not yet sent is merged so too, its request recorded as not approved', async () => {
    const s = await site()
    const { key, page } = await s.workspace('Unsent', 'Closure')
    const done = (await (
      await s.ok(await s.without(s.admin, key, { reason: 'Storm closure' }))
    ).json()) as { request: Shown }
    expect(done.request.state).toBe('published')
    expect(done.request.workflows.map((w) => w.state)).toEqual(['not-approved'])
    expect(await s.published(page)).toBe('Published')
    expect(await s.told(s.people.legal)).toHaveLength(1)
  })
})

describe(`going without approval in Main (${dialectUnderTest}, stories 672, 1119)`, () => {
  test('is refused as any change there is, an administrator’s with a reason too, and tells nobody', async () => {
    const s = await site()
    for (const who of [s.admin, s.people.editor]) {
      const answer = await s.call(who, 'POST', `${V1}/document`, await s.newPage('notice', 'X'), {
        'crombolo-without-approval': 'true',
        'crombolo-without-approval-reason': 'Recall',
      })
      expect(answer.status).toBe(409)
      expect(((await answer.json()) as { detail: string }).detail).toBe(MAIN_MERGE_ONLY_WORDS)
    }
    expect(await s.told(s.people.legal)).toEqual([])
  })
})

describe(`a site that turns it off (${dialectUnderTest}, story 672)`, () => {
  test('not offered, and refused', async () => {
    const s = await site({ publishWithoutApproval: false })
    const { key } = await s.workspace('Recall notice', 'Recall')
    await s.send(key)
    expect((await s.request(s.admin, key))?.can.publishWithoutApproval).toBe(false)
    const refused = await s.without(s.admin, key, { reason: 'Recall' })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { message: string }).message).toBe(WITHOUT_APPROVAL_WORDS.off)
    expect((await s.request(s.admin, key))?.state).toBe('waiting')
  })
})
