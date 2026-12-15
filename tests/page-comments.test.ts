/**
 * Story 583: comments on a page, as the Comments panel, the remote protocol and the Inbox have
 * them: who may read and write them, each workspace's own, what a merge asks, who is told and
 * e-mailed, and when they go. Never on the site or in the Delivery API.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentNotificationRepository,
  ContentTypeRepository,
  deleteNodeRows,
  NodeRepository,
  UserRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  createContentNotificationRunner,
  createPageComments,
  type EmailMessage,
  type EmailPort,
  REMOTE_API_PATH,
} from '@crombolo/server'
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

const API = `${BACKOFFICE}/crombolo/api`
const COMMENTS = `${API}/comments`

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    code: { type: textstring, name: 'Code' },
  },
})
`

interface Thread {
  id: string
  property: { alias: string; name: string } | null
  culture: string | null
  resolved: { by: { name: string } } | null
  comments: Array<{
    id: string
    text: string
    author: { key: string; name: string }
    mentions: Array<{ name: string }>
    mayEdit: boolean
    mayDelete: boolean
  }>
}
interface Listed {
  workspace: { key: string } | null
  open: number
  threads: Thread[]
}
interface Inbox {
  total: number
  items: Array<{
    kind: string
    thread: string
    reason: string
    text: string
    workspace: { key: string } | null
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

function capturing(): EmailPort & { sent: EmailMessage[] } {
  const sent: EmailMessage[] = []
  return {
    sent,
    description: 'test',
    provider: 'custom',
    async send(message) {
      sent.push(message)
      return { ok: true, id: 'x' }
    },
  }
}

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'page-comments-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main>Hello</main>\n',
  })
  const email = capturing()
  const admin = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      applicationUrl: 'https://site.example',
      email,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(admin)
  const db = admin.server.db
  const sam = await signInAsGroup(admin, 'writer', 'sam@example.com')
  const kit = await signInAsGroup(admin, 'writer', 'kit@example.com')
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const languages = await admin.json<{ items: Array<{ isoCode: string }> }>(`${V1}/language`)
  const culture = languages.items[0]?.isoCode as string
  const created = await admin.post(`${V1}/document`, {
    documentType: { id: typeKey },
    template: null,
    parent: null,
    values: [],
    variants: [{ culture, segment: null, name: 'Home' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const page = created.headers.get('umb-generated-resource') as string

  const call = async (
    by: Harness,
    method: string,
    path: string,
    body?: unknown,
    workspace?: string,
  ) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          cookie: by.cookie(),
          origin: ORIGIN,
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const ok = async <T>(response: Promise<Response>): Promise<T> => {
    const answer = await response
    expect(answer.status, await answer.clone().text()).toBeLessThan(300)
    return (answer.status === 204 ? undefined : await answer.json()) as T
  }
  const say = (by: Harness, body: Record<string, unknown>, workspace?: string) =>
    ok<Thread>(call(by, 'POST', COMMENTS, { page, ...body }, workspace))
  const list = (by: Harness, workspace?: string) =>
    ok<Listed>(call(by, 'GET', `${COMMENTS}?page=${page}`, undefined, workspace))
  const inbox = (by: Harness) => ok<Inbox>(call(by, 'GET', `${API}/inbox`))
  const keyOf = async (login: string) =>
    String(
      (
        await db.q
          .selectFrom('user_account')
          .select('key')
          .where('email', '=', login)
          .executeTakeFirstOrThrow()
      ).key,
    ).toLowerCase()
  const workspace = async (owner: string, members: string[] = []) => {
    const made = await new WorkspaceRepository(db).open({
      name: 'Spring sale',
      ownerKey: await keyOf(owner),
    })
    for (const member of members)
      await ok(call(admin, 'POST', `${API}/workspaces/${made.key}/members`, { email: member }))
    return made
  }
  return { admin, sam, kit, db, page, culture, call, ok, say, list, inbox, keyOf, workspace, email }
}

const rowsLeft = async (db: Harness['server']['db']) =>
  Promise.all(
    (['page_comment_thread', 'page_comment', 'page_comment_told'] as const).map(
      async (table) => (await db.q.selectFrom(table).selectAll().execute()).length,
    ),
  )

describe(`comments on a page (${dialectUnderTest}, story 583)`, () => {
  test('on the page or a property, answered, resolved and opened again', async () => {
    const s = await site()
    const first = await s.say(s.sam, { text: '  Ready for a look  ' })
    expect(first).toMatchObject({ property: null, culture: null, resolved: null })
    expect(first.comments[0]).toMatchObject({ text: 'Ready for a look', mayEdit: true })

    const title = await s.say(s.kit, { property: 'title', culture: s.culture, text: 'Shorter?' })
    expect(title).toMatchObject({ property: { name: 'Title' }, culture: s.culture })
    // One value in every language: the language asked for is not kept.
    const code = await s.say(s.kit, { property: 'code', culture: s.culture, text: 'Which?' })
    expect(code.culture).toBeNull()

    const answered = await s.ok<Thread>(
      s.call(s.sam, 'POST', `${COMMENTS}/threads/${title.id}/reply`, { text: 'Done' }),
    )
    expect(answered.comments.map((c) => c.text)).toEqual(['Shorter?', 'Done'])
    const resolved = await s.ok<Thread>(
      s.call(s.sam, 'POST', `${COMMENTS}/threads/${title.id}/resolve`),
    )
    expect(resolved.resolved?.by.name).toBe('sam@example.com')
    expect(await s.list(s.admin)).toMatchObject({ open: 2, workspace: null })
    await s.ok(s.call(s.kit, 'POST', `${COMMENTS}/threads/${title.id}/reopen`))
    expect((await s.list(s.admin)).open).toBe(3)

    for (const [body, says] of [
      [{ text: '  ' }, 'Write something first.'],
      [{ text: 'x'.repeat(4001) }, 'at most 4000'],
      [{ text: 'x', property: 'nothing' }, 'has no property "nothing"'],
      [{ text: 'x', property: 'title' }, 'say which one'],
    ] as const) {
      const refused = await s.call(s.sam, 'POST', COMMENTS, { page: s.page, ...body })
      expect(refused.status).toBe(400)
      expect(((await refused.json()) as { message: string }).message).toContain(says)
    }
  }, 60_000)

  test('an author changes and deletes their own; an administrator deletes any', async () => {
    const s = await site()
    const thread = await s.say(s.sam, { text: 'One' })
    const mine = thread.comments[0]?.id as string
    const { comments } = await s.ok<Thread>(
      s.call(s.kit, 'POST', `${COMMENTS}/threads/${thread.id}/reply`, { text: 'Two' }),
    )
    const theirs = comments[1]?.id as string
    expect((await s.call(s.sam, 'PUT', `${COMMENTS}/${theirs}`, { text: 'No' })).status).toBe(403)
    expect((await s.call(s.admin, 'PUT', `${COMMENTS}/${theirs}`, { text: 'No' })).status).toBe(403)
    expect((await s.call(s.sam, 'DELETE', `${COMMENTS}/${theirs}`)).status).toBe(403)
    expect((await s.call(s.sam, 'DELETE', `${COMMENTS}/${thread.id}`)).status).toBe(403)
    const edited = await s.ok<Thread>(s.call(s.sam, 'PUT', `${COMMENTS}/${mine}`, { text: 'Uno' }))
    expect(edited.comments[0]).toMatchObject({ text: 'Uno', editedAt: expect.any(String) })
    await s.ok(s.call(s.admin, 'DELETE', `${COMMENTS}/${theirs}`))
    // The last comment takes its thread with it.
    await s.ok(s.call(s.sam, 'DELETE', `${COMMENTS}/${mine}`))
    expect(await rowsLeft(s.db)).toEqual([0, 0, 0])
  }, 60_000)

  test('a mention and a reply land in the Inbox until read, never one’s own', async () => {
    const s = await site()
    const thread = await s.say(s.sam, {
      text: 'For you @kit',
      mentions: ['kit@example.com', 'sam@example.com'],
    })
    expect(thread.comments[0]?.mentions.map((m) => m.name)).toEqual(['kit@example.com'])
    expect((await s.inbox(s.sam)).total).toBe(0)
    expect(await s.inbox(s.kit)).toMatchObject({
      total: 1,
      items: [{ kind: 'comment', reason: 'mention', thread: thread.id, text: 'For you @kit' }],
    })
    await s.ok(s.call(s.kit, 'POST', `${COMMENTS}/threads/${thread.id}/reply`, { text: 'Yes' }))
    // Answering reads it; the other one hears.
    expect((await s.inbox(s.kit)).total).toBe(0)
    expect((await s.inbox(s.sam)).items[0]).toMatchObject({ reason: 'reply', text: 'Yes' })
    expect(
      await s.ok<{ read: number }>(
        s.call(s.sam, 'POST', `${COMMENTS}/read`, { thread: thread.id }),
      ),
    ).toEqual({ read: 1 })
    expect((await s.inbox(s.sam)).total).toBe(0)
    await s.say(s.sam, { text: 'Again', mentions: ['kit@example.com'] })
    await s.ok(s.call(s.kit, 'PUT', `${COMMENTS}/email`, { on: true }))
    await new UserRepository(s.db).delete(await s.keyOf('kit@example.com'))
    const unread = s.db.q.selectFrom('page_comment_told').selectAll().where('read_at', 'is', null)
    expect(await unread.execute()).toEqual([])
    expect(await s.db.q.selectFrom('page_comment_email').selectAll().execute()).toEqual([])
    const kept = (await s.list(s.sam)).threads.flatMap((t) => t.comments)
    expect(kept.map((c) => c.author.name)).toContain('kit@example.com')

    const nobody = await s.call(s.sam, 'POST', COMMENTS, {
      page: s.page,
      text: 'x',
      mentions: ['nobody@example.com'],
    })
    expect(nobody.status).toBe(400)
  }, 60_000)

  test('each workspace has its own, for its members alone, and a merge asks before ending them', async () => {
    const s = await site()
    const spring = await s.workspace('sam@example.com')
    await s.say(s.sam, { text: 'In Shared' })
    const inside = await s.say(s.sam, { text: 'In the workspace' }, spring.key)
    expect((await s.list(s.sam)).threads.map((t) => t.comments[0]?.text)).toEqual(['In Shared'])
    const theirs = await s.list(s.sam, spring.key)
    expect(theirs.workspace?.key).toBe(spring.key)
    expect(theirs.threads.map((t) => t.id)).toEqual([inside.id])

    const path = `${COMMENTS}?page=${s.page}`
    expect((await s.call(s.kit, 'GET', path, undefined, spring.key)).status).toBe(404)
    expect((await s.call(s.kit, 'GET', `${COMMENTS}/threads/${inside.id}`)).status).toBe(404)
    const outsider = await s.call(
      s.sam,
      'POST',
      COMMENTS,
      { page: s.page, text: 'x', mentions: ['kit@example.com'] },
      spring.key,
    )
    expect(outsider.status).toBe(400)
    const people = await s.ok<{ items: Array<{ name: string }> }>(
      s.call(s.sam, 'GET', `${COMMENTS}/people?page=${s.page}&q=KIT`, undefined, spring.key),
    )
    expect(people.items).toEqual([])
    const shared = await s.ok<{ items: Array<{ name: string }> }>(
      s.call(s.sam, 'GET', `${COMMENTS}/people?page=${s.page}&q=KIT`),
    )
    expect(shared.items.map((p) => p.name)).toEqual(['kit@example.com'])

    const plan = await s.ok<{ findings: Array<{ id: string; says: string }> }>(
      s.call(s.sam, 'GET', `${API}/workspaces/${spring.key}/merge`),
    )
    expect(plan.findings).toEqual([
      expect.objectContaining({
        id: `open-comments:${s.page}`,
        says: '"Home" has an open comment, deleted with the workspace.',
      }),
    ])
    await s.ok(s.call(s.sam, 'POST', `${COMMENTS}/threads/${inside.id}/resolve`))
    const after = await s.ok<{ findings: unknown[] }>(
      s.call(s.sam, 'GET', `${API}/workspaces/${spring.key}/merge`),
    )
    expect(after.findings).toEqual([])
  }, 60_000)

  test('go with a workspace merged or discarded, and with a page deleted for good', async () => {
    const s = await site()
    const workspaces = new WorkspaceRepository(s.db)
    const merged = await s.workspace('sam@example.com')
    await s.say(s.sam, { text: 'A' }, merged.key)
    await s.db.transaction((tx) => new WorkspaceRepository(tx).closeMerged(merged.id, s.page))
    const discarded = await s.workspace('sam@example.com')
    await s.say(s.sam, { text: 'B' }, discarded.key)
    await workspaces.discard(discarded.id)
    expect((await rowsLeft(s.db))[0]).toBe(0)

    await s.say(s.sam, { text: 'C', mentions: ['kit@example.com'] })
    expect((await s.admin.put(`${V1}/document/${s.page}/move-to-recycle-bin`, {})).status).toBe(200)
    expect(await rowsLeft(s.db)).toEqual([1, 1, 1])
    expect((await s.inbox(s.kit)).total).toBe(0)
    expect((await s.call(s.sam, 'GET', `${COMMENTS}?page=${s.page}`)).status).toBe(404)
    const node = await new NodeRepository(s.db).byKey(s.page)
    await s.db.transaction((tx) => deleteNodeRows(tx, { ids: [node?.id as number] }))
    expect(await rowsLeft(s.db)).toEqual([0, 0, 0])
  }, 60_000)

  test('e-mailed to who asked, as one, with a link to the thread, unless read first', async () => {
    const s = await site()
    const comments = createPageComments({ db: s.db, repository: {}, canSend: () => true })
    const runner = createContentNotificationRunner({
      db: s.db,
      email: s.email,
      siteName: 'Example',
      editUrl: (key) => `https://site.example/edit/${key}`,
      comments,
    })
    const later = () => new Date(Date.now() + 5 * 60_000)
    const outbox = new ContentNotificationRepository(s.db)
    await s.say(s.sam, { text: 'Not asked for', mentions: ['kit@example.com'] })
    expect((await outbox.all()).length).toBe(0)

    expect(await s.ok<{ on: boolean }>(s.call(s.kit, 'GET', `${COMMENTS}/email`))).toEqual({
      on: false,
    })
    await s.ok(s.call(s.kit, 'PUT', `${COMMENTS}/email`, { on: true }))
    const first = await s.say(s.sam, { text: 'Look here', mentions: ['kit@example.com'] })
    await s.say(s.sam, { text: 'And here', mentions: ['kit@example.com'] })
    expect((await runner.runDue(later())).sent).toBe(2)
    expect(s.email.sent).toHaveLength(1)
    expect(s.email.sent[0]?.subject).toBe('[Example] 2 comments for you')
    const text = s.email.sent[0]?.text ?? ''
    expect(text).toContain('sam@example.com mentioned you on "Home"')
    expect(text).toContain('Look here')
    expect(text).toContain(`https://site.example/edit/${s.page}?comments=${first.id}`)
    expect(text).not.toContain('pages here are')

    await s.say(s.sam, { text: 'Read before it went', mentions: ['kit@example.com'] })
    await s.ok(s.call(s.kit, 'POST', `${COMMENTS}/read`, {}))
    expect(await runner.runDue(later())).toMatchObject({ sent: 0, skipped: 1 })
    expect(s.email.sent).toHaveLength(1)
  }, 60_000)

  test('over the remote protocol, by a page’s path, and nothing signed out', async () => {
    const s = await site()
    await s.say(s.sam, { text: 'Secret words' })
    const remote = `${REMOTE_API_PATH}/environments/live/comments`
    expect((await s.ok<Listed>(s.call(s.sam, 'GET', `${remote}?page=/Home`))).threads).toHaveLength(
      1,
    )
    for (const path of [`${COMMENTS}?page=${s.page}`, `${remote}?page=/Home`])
      expect((await s.admin.server.fetch(new Request(`${ORIGIN}${path}`))).status).toBe(401)
    expect((await s.call(s.sam, 'GET', `${COMMENTS}?page=/Nowhere`)).status).toBe(404)
    for (const path of ['/', `/umbraco/delivery/api/v2/content/item/${s.page}`]) {
      const answer = await s.admin.server.fetch(new Request(`${ORIGIN}${path}`))
      expect(await answer.text()).not.toContain('Secret words')
    }
  }, 60_000)
})
