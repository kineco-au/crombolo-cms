/**
 * Story 682: a change that takes someone's rights away hands their open workspaces to a new
 * owner. Refused, listing them and who could take them all over, until one is given; given,
 * the change and the handing over are made together, audited, and the new owner told in their
 * Inbox. A waiting workspace's request is the new owner's, so its approval merges as them.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions as D } from '@crombolo/core'
import { ContentTypeRepository, UserGroupRepository, WorkspaceRepository } from '@crombolo/data'
import { newOwnersOf, REMOTE_API_PATH } from '@crombolo/server'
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
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const PAGES = ['Umb.Section.Content', 'Crombolo.Section.Pages']
const WRITES = [D.Read, D.Update, D.PropertyValueWrite]

const POLICY = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const policy = pageType({
  name: 'Policy',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const LEGAL = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const legalReview = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  stages: [{ alias: 'legal', name: 'Legal stage', approvers: ['legal'], sendBack: 'editor' }],
})
`

interface Stranded {
  owner: { key: string; name: string }
  workspaces: Array<{ key: string; name: string; state: string }>
  candidates: Array<{ key: string; name: string; email: string }>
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

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-handover-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/legalReview.ts': LEGAL,
  })
  const admin = await signedInServer({
    eachPublished: true,
    // Its pages are made in Main, as a site an upgrade finds has them (story 669).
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
  expect(
    await groups.save({
      ...writer,
      key: crypto.randomUUID(),
      alias: 'legal',
      name: 'legal',
      sections: [...writer.sections],
    }),
  ).toBe('saved')
  const editor = await signInAsGroup(admin, 'editor')
  const legal = await signInAsGroup(admin, 'legal')
  open.push(editor, legal)
  const keyOf = async (who: Harness) => (await who.json<{ id: string }>(`${V1}/user/current`)).id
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
  const type = await new ContentTypeRepository(db).byAlias('policy')
  /** A page in Main, saved, not published. */
  const page = async (name: string) => {
    const made = await ok(
      await call(admin, 'POST', `${V1}/document`, {
        documentType: { id: type?.key },
        template: null,
        parent: null,
        values: values(`${name} first`),
        variants: [{ culture: null, segment: null, name }],
      }),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  const groupBody = (alias: string, verbs: string[]) => ({
    name: alias,
    alias,
    sections: PAGES,
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: true,
    elementStartNode: null,
    fallbackPermissions: verbs,
    permissions: [],
  })
  /** A group that may change pages and not publish them, and the people in it. */
  const savers = async (...emails: string[]) => {
    const made = await ok(await admin.post(`${V1}/user-group`, groupBody('savers', WRITES)), 201)
    const id = made.headers.get('umb-generated-resource') as string
    const people: Array<{ who: Harness; key: string }> = []
    for (const email of emails) {
      const who = await signInAsGroup(admin, 'savers', email)
      open.push(who)
      people.push({ who, key: await keyOf(who) })
    }
    const regrant = (verbs: string[], newOwner?: string) =>
      call(
        admin,
        'PUT',
        `${V1}/user-group/${id}`,
        groupBody('savers', verbs),
        newOwner ? { 'crombolo-new-owner': newOwner } : {},
      )
    const verbs = async () =>
      (await admin.json<{ fallbackPermissions: string[] }>(`${V1}/user-group/${id}`))
        .fallbackPermissions
    return { people, regrant, verbs }
  }
  /** `who`'s own workspace, with the page changed in it and, when asked, to go live. */
  const workspace = async (
    who: Harness,
    name: string,
    page: string,
    live = true,
  ): Promise<string> => {
    const made = await ok(await call(who, 'POST', WORKSPACES, { name }), 201)
    const key = ((await made.json()) as { key: string }).key
    const inIt = { 'crombolo-workspace': key }
    await ok(
      await call(
        who,
        'PUT',
        `${V1}/document/${page}`,
        {
          template: null,
          values: values(`${name} new`),
          variants: [{ culture: null, segment: null, name: 'Privacy' }],
        },
        inIt,
      ),
    )
    if (live) await bringBack(who, page, key)
    return key
  }
  const send = async (who: Harness, key: string) => {
    const { findings } = await who.json<{ findings: Array<{ id: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    return ok(
      await call(who, 'POST', `${WORKSPACES}/${key}/send`, { accept: findings.map((f) => f.id) }),
      201,
    )
  }
  const decide = (by: Harness, name: string, verb: string) =>
    admin.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/approvals/workspaces/${encodeURIComponent(name)}/${verb}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: by.cookie() },
          body: '{}',
        },
      ),
    )
  const ownerOf = async (key: string) => (await new WorkspaceRepository(db).byKey(key))?.ownerKey
  const stranded = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(409)
    const body = (await response.json()) as { operationStatus: string; owners: Stranded[] }
    expect(body.operationStatus).toBe('NeedsNewOwner')
    return body.owners
  }
  const audit = async (key: string) =>
    (
      await db.q
        .selectFrom('audit_entry')
        .select(['action', 'detail'])
        .where('entity_key', '=', key)
        .orderBy('id')
        .execute()
    ).map((a) => [a.action, a.detail])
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
  return {
    admin,
    db,
    editor,
    legal,
    keyOf,
    call,
    ok,
    page,
    savers,
    workspace,
    send,
    decide,
    ownerOf,
    stranded,
    audit,
    inMain,
  }
}

describe(`a person's open workspaces get a new owner (${dialectUnderTest}, story 682)`, () => {
  test("a hosted group's change and removal from the command line ask about open workspaces first (story 1255)", async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const g = await s.savers('priya@example.com')
    const [priya] = g.people as [{ who: Harness; key: string }]
    const key = await s.workspace(priya.who, 'Spring campaign', privacy)
    const ask = (method: string, path: string, body: unknown) =>
      s.call(
        s.admin,
        method,
        `${REMOTE_API_PATH}/environments/production/user-groups/${path}`,
        body,
      )
    await s.ok(await ask('POST', 'savers/export', {}))
    const groups = new UserGroupRepository(s.db)
    const change = { removePermissions: [D.Update, D.PropertyValueWrite] }

    const refused = await ask('PATCH', 'savers', change)
    expect(refused.status, await refused.clone().text()).toBe(409)
    expect(await refused.json()).toMatchObject({
      code: 'needs-new-owner',
      items: ['priya@example.com: Spring campaign'],
    })
    expect(await g.verbs()).toEqual(expect.arrayContaining(WRITES))
    expect(await s.ownerOf(key)).toBe(priya.key)

    const move = { moveUsersTo: 'translator' }
    const kept = await ask('DELETE', 'savers', move)
    expect(kept.status, await kept.clone().text()).toBe(409)
    expect(await groups.byAlias('savers')).toBeDefined()
    expect(await s.ownerOf(key)).toBe(priya.key)

    const newOwner = await s.keyOf(s.editor)
    await s.ok(await ask('PATCH', 'savers', { ...change, newOwner }))
    expect(await g.verbs()).toEqual([D.Read])
    expect(await s.ownerOf(key)).toBe(newOwner)
    await s.ok(await ask('DELETE', 'savers', move))
    expect(await groups.byAlias('savers')).toBeUndefined()
  }, 60_000)

  test("a group's permission removed hands a waiting workspace over, and its approval merges as the new owner", async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const g = await s.savers('priya@example.com')
    const [priya] = g.people as [{ who: Harness; key: string }]
    const key = await s.workspace(priya.who, 'Spring campaign', privacy)
    await s.send(priya.who, key)

    const owners = await s.stranded(await g.regrant([D.Read]))
    expect(owners).toHaveLength(1)
    const [asked] = owners as [Stranded]
    expect(asked.owner).toEqual({ key: priya.key, name: 'priya@example.com' })
    expect(asked.workspaces).toEqual([{ key, name: 'Spring campaign', state: 'waiting' }])
    const editorKey = await s.keyOf(s.editor)
    const found = asked.candidates.map((c) => c.email)
    expect(found).toContain('admin@crombolo.local')
    expect(found).toContain('editor@example.com')
    expect(found).not.toContain('priya@example.com')
    // Refused, so the rights are as they were and the workspace is still theirs.
    expect(await g.verbs()).toEqual(expect.arrayContaining(WRITES))
    expect(await s.ownerOf(key)).toBe(priya.key)

    await s.ok(await g.regrant([D.Read], editorKey))
    expect(await g.verbs()).toEqual([D.Read])
    expect(await s.ownerOf(key)).toBe(editorKey)
    expect(await s.audit(key)).toContainEqual([
      'Reassign',
      'Reassigned from priya@example.com to editor@example.com, with its request for approval',
    ])
    const request = await s.editor.json<{ request: { sentBy: { key: string; name: string } } }>(
      `${WORKSPACES}/${key}/request`,
    )
    expect(request.request.sentBy.name).toBe('editor@example.com')

    // Told in the Inbox, until it is read.
    const told = await s.editor.json<{
      items: Array<{
        kind: string
        key: string
        workspace: { name: string }
        from: { name: string }
      }>
    }>(`${INBOX}?show=you&kind=handover`)
    expect(told.items.map((i) => [i.kind, i.workspace.name, i.from.name])).toEqual([
      ['handover', 'Spring campaign', 'priya@example.com'],
    ])
    expect(
      (await s.call(s.legal, 'POST', `${INBOX}/handovers/${told.items[0]?.key}/read`)).status,
    ).toBe(404)
    await s.ok(await s.call(s.editor, 'POST', `${INBOX}/handovers/${told.items[0]?.key}/read`), 204)
    expect(
      (await s.editor.json<{ items: unknown[] }>(`${INBOX}?show=you&kind=handover`)).items,
    ).toEqual([])
    expect(
      (await s.editor.json<{ items: unknown[] }>(`${INBOX}?show=done&kind=handover`)).items,
    ).toHaveLength(1)

    // The last approval merges it as the new owner, whose rights it needs.
    const merged = (await (
      await s.ok(await s.decide(s.legal, 'Spring campaign', 'approve'))
    ).json()) as {
      state: string
      outcome: string | null
    }
    expect(merged.state, merged.outcome ?? '').toBe('published')
    expect(await s.inMain(privacy)).toEqual({ body: 'Spring campaign new', state: 'Published' })
  })

  test('an open workspace never sent changes owner as its owner is disabled', async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const g = await s.savers('priya@example.com')
    const [priya] = g.people as [{ who: Harness; key: string }]
    const key = await s.workspace(priya.who, 'Menu photos', privacy, false)
    const disable = (newOwner?: string) =>
      s.call(
        s.admin,
        'POST',
        `${V1}/user/disable`,
        { userIds: [{ id: priya.key }] },
        newOwner ? { 'crombolo-new-owner': newOwner } : {},
      )

    const [asked] = (await s.stranded(await disable())) as [Stranded]
    expect(asked.workspaces).toEqual([{ key, name: 'Menu photos', state: 'open' }])
    expect((await s.admin.json<{ state: string }>(`${V1}/user/${priya.key}`)).state).not.toBe(
      'Disabled',
    )

    // Named for this owner, by e-mail address.
    await s.ok(await disable(`${priya.key}=editor@example.com`))
    expect(await s.ownerOf(key)).toBe(await s.keyOf(s.editor))
    expect((await s.admin.json<{ state: string }>(`${V1}/user/${priya.key}`)).state).toBe(
      'Disabled',
    )
    expect((await s.audit(key)).map(([action]) => action)).toContain('Reassign')
  })

  test('a new owner who could not make every change is refused, and nothing changes', async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const g = await s.savers('priya@example.com', 'sam@example.com')
    const [priya, sam] = g.people as [{ who: Harness; key: string }, { who: Harness; key: string }]
    const key = await s.workspace(priya.who, 'Gift cards', privacy)

    const [asked] = (await s.stranded(await g.regrant([D.Read]))) as [Stranded]
    // Sam loses Update as well, so is not found.
    expect(asked.candidates.map((c) => c.email)).not.toContain('sam@example.com')

    for (const [who, says] of [
      [sam.key, "sam@example.com could not make every change in priya@example.com's workspaces."],
      [
        priya.key,
        "priya@example.com could not make every change in priya@example.com's workspaces.",
      ],
      ['nobody@example.com', 'There is nobody called "nobody@example.com".'],
    ] as const) {
      const refused = await g.regrant([D.Read], who)
      expect(refused.status).toBe(409)
      expect(await refused.json()).toMatchObject({
        operationStatus: 'NewOwnerRefused',
        detail: says,
      })
    }
    expect(await g.verbs()).toEqual(expect.arrayContaining(WRITES))
    expect(await s.ownerOf(key)).toBe(priya.key)

    // A change that takes nothing away is saved as before, asking nobody.
    await s.ok(await g.regrant([...WRITES, D.Create]))
    expect(await s.ownerOf(key)).toBe(priya.key)
  })

  test('the new owner is named for everyone, or for each owner', () => {
    expect(newOwnersOf(undefined)('a')).toBeUndefined()
    expect(newOwnersOf(' jonas@example.com ')('anyone')).toBe('jonas@example.com')
    const pairs = newOwnersOf(
      '11111111-1111-1111-1111-111111111111=ama@example.com, 22222222-2222-2222-2222-222222222222=tom',
    )
    expect(pairs('11111111-1111-1111-1111-111111111111')).toBe('ama@example.com')
    expect(pairs('22222222-2222-2222-2222-222222222222')).toBe('tom')
    expect(pairs('33333333-3333-3333-3333-333333333333')).toBeUndefined()
  })
})
