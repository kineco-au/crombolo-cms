/**
 * Story 849: each rejection of a workspace's item is a thread: who reads and writes it, who
 * hears of it, what opens and closes it, and the notes from before it, which start theirs.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ContentTypeRepository,
  cromboloPlan,
  keptPlacesMigration,
  migrate,
  rejectionThreadsMigration,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import { dialectUnderTest, PERSON_PICTURES_REWIND, REJECTION_THREADS_REWIND } from './support/db.ts'
import { type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const COMMENTS = `${API}/comments`
const BODY = 'property-retired:policy.body'

interface Comment {
  id: string
  author: { name: string }
  text: string
  at: string
  unread: boolean
}
interface Thread {
  id: string
  item: { kind: string; key: string; name: string }
  rejection: boolean
  resolved: { by: { name: string } | null } | null
  comments: Comment[]
}
interface Said {
  mayReply: boolean
  open: number
  threads: Thread[]
  rejected: Array<{ kind: string; key: string; name: string }>
}
interface Unread {
  kind: string
  thread: string
  item: { kind: string; key: string; name: string } | null
  page: { key: string; name: string }
  text: string
}

const post = (s: Site, who: Harness, path: string, body: unknown = {}) =>
  s.call(who, 'POST', `${WORKSPACES}/${path}`, body)
const decide = (s: Site, who: Harness, key: string, verb: string, body: unknown = {}) =>
  s.remote(who, 'POST', `approvals/workspaces/${key}/${verb}`, body)
const mark = async (
  s: Site,
  who: Harness,
  key: string,
  item: string,
  to: string | null,
  note?: string,
) =>
  (await (
    await s.ok(await decide(s, who, key, 'mark', { item, mark: to, ...(note ? { note } : {}) }))
  ).json()) as {
    key: string
    groups: Array<{ items: Array<{ key: string; mark: { note: string | null } | null }> }>
  }
const said = async (s: Site, who: Harness, key: string) =>
  (await (
    await s.ok(await s.call(who, 'GET', `${COMMENTS}/workspace`, undefined, key))
  ).json()) as Said
const say = (s: Site, who: Harness, key: string, item: string, text: string, more = {}) =>
  s.call(who, 'POST', `${COMMENTS}/workspace`, { item, text, ...more }, key)
const reply = (s: Site, who: Harness, thread: string, text: string) =>
  s.call(who, 'POST', `${COMMENTS}/threads/${thread}/reply`, { text })
const inbox = async (_: Site, who: Harness, show = 'you') =>
  (await who.json<{ items: Unread[] }>(`${API}/inbox?kind=comment&show=${show}`)).items
const words = (thread: Thread | undefined) => thread?.comments.map((c) => c.text)

/** The editor's workspace with Terms and Banner changed: Legal decides one and Brand the other. */
async function sent(s: Site) {
  const terms = await s.page('policy', 'Terms')
  const banner = await s.page('notice', 'Banner')
  const key = await s.workspace('Spring', [
    [terms, 'Terms new'],
    [banner, 'Banner new'],
  ])
  await s.send(key)
  return { key, terms, banner }
}

/** Someone with an editor's rights whose content is one page alone. */
async function keptTo(s: Site, page: string) {
  const groups = new UserGroupRepository(s.db)
  const editor = await groups.byAlias('editor')
  if (!editor) throw new Error('There are no editors.')
  expect(
    await groups.save({
      ...editor,
      key: crypto.randomUUID(),
      alias: 'elsewhere',
      name: 'elsewhere',
    }),
  ).toBe('saved')
  const { items } = await s.admin.json<{ items: Array<{ id: string; alias: string }> }>(
    `${V1}/user-group?take=100`,
  )
  const id = items.find((g) => g.alias === 'elsewhere')?.id
  const now = await s.admin.json<Record<string, unknown>>(`${V1}/user-group/${id}`)
  await s.ok(
    await s.call(s.admin, 'PUT', `${V1}/user-group/${id}`, {
      ...now,
      documentRootAccess: false,
      documentStartNode: { id: page },
      mediaRootAccess: false,
      mediaStartNode: null,
    }),
  )
  return signInAsGroup(s.admin, 'elsewhere')
}

/** An administrator's workspace that takes `body` from Policy, sent to Legal and Brand. */
async function losing(s: Site) {
  const { terms, banner } = {
    terms: await s.page('policy', 'Terms'),
    banner: await s.page('notice', 'Banner'),
  }
  const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Tidy' }), 201)
  const { key } = (await made.json()) as { key: string }
  await s.ok(await s.edit(terms, 'Terms new', key, s.admin))
  await s.ok(await s.edit(banner, 'Banner new', key, s.admin))
  const type = (await new ContentTypeRepository(s.db).byAlias('policy'))?.key
  const path = `${V1}/document-type/${type}`
  const own = (await (await s.call(s.admin, 'GET', path, undefined, key)).json()) as {
    properties: Array<{ alias: string }>
  }
  const properties = own.properties.filter((p) => p.alias !== 'body')
  await s.ok(await s.call(s.admin, 'PUT', path, { ...own, properties }, key))
  await s.ok(await post(s, s.admin, `${key}/send`), 201)
  return { key, terms, banner }
}

describe(`a rejection's thread (${dialectUnderTest}, story 849)`, () => {
  test('a note starts it, the sender answers, and accepting the item resolves it', async () => {
    const s = await site()
    const { key, terms } = await sent(s)
    const marked = await mark(s, s.people.legal, key, 'Terms', 'rejected', '<b>1987</b>, not 1978')
    // A program that reads the note still finds it.
    expect(marked.groups.flatMap((g) => g.items).find((i) => i.key === terms)?.mark?.note).toBe(
      '<b>1987</b>, not 1978',
    )
    const [thread] = (await said(s, s.people.legal, key)).threads
    expect(thread).toMatchObject({
      item: { kind: 'page', key: terms, name: 'Terms' },
      rejection: true,
      resolved: null,
      comments: [{ text: '<b>1987</b>, not 1978', author: { name: 'legal@example.com' } }],
    })
    const id = thread?.id as string

    await s.ok(await reply(s, s.people.editor, id, 'Right, changed'))
    expect(await inbox(s, s.people.legal)).toMatchObject([
      {
        thread: id,
        item: { key: terms },
        page: { key: terms, name: 'Terms' },
        text: 'Right, changed',
      },
    ])
    // New to the approver until they read it, and once in all.
    const read = await said(s, s.people.legal, key)
    expect(read.threads[0]?.comments.map((c) => c.unread)).toEqual([false, true])
    await s.ok(await s.call(s.people.legal, 'POST', `${COMMENTS}/read`, { thread: id }))
    expect((await said(s, s.people.legal, key)).threads[0]?.comments[1]?.unread).toBe(false)
    expect(await inbox(s, s.people.legal)).toEqual([])

    // With the page's other comments, marked.
    const page = await s.ok(
      await s.call(s.people.editor, 'GET', `${COMMENTS}?page=${terms}`, undefined, key),
    )
    expect((await page.json()) as Said).toMatchObject({
      open: 1,
      threads: [{ id, rejection: true }],
    })

    // It has no resolving of its own.
    for (const verb of ['resolve', 'reopen'])
      expect(
        (await s.call(s.people.legal, 'POST', `${COMMENTS}/threads/${id}/${verb}`)).status,
      ).toBe(409)
    await mark(s, s.people.legal, key, 'Terms', 'accepted')
    expect((await said(s, s.people.legal, key)).threads[0]?.resolved?.by?.name).toBe(
      'legal@example.com',
    )
    // Rejected again, the same one opens.
    await mark(s, s.people.legal, key, 'Terms', 'rejected')
    expect((await said(s, s.people.legal, key)).threads).toMatchObject([{ id, resolved: null }])
    await mark(s, s.people.legal, key, 'Terms', null)
    expect((await said(s, s.people.legal, key)).open).toBe(0)
  })

  test('with nothing said, anyone in the workspace asks, and its approver hears', async () => {
    const s = await site()
    const { key, terms } = await sent(s)
    // Never rejected, or not there at all: said alike.
    for (const item of ['Terms', 'Nowhere']) {
      const no = await say(s, s.people.editor, key, item, 'Why?')
      expect(no.status).toBe(404)
      expect(await no.text()).toContain(`Nothing called \\"${item}\\" was rejected`)
    }
    await mark(s, s.people.legal, key, 'Terms', 'rejected')
    expect(await said(s, s.people.editor, key)).toMatchObject({
      mayReply: true,
      threads: [],
      rejected: [{ kind: 'page', key: terms, name: 'Terms' }],
    })
    const asked = await s.ok(await say(s, s.people.editor, key, 'terms', 'Why?'))
    const thread = (await asked.json()) as Thread
    expect(await inbox(s, s.people.legal)).toMatchObject([{ thread: thread.id, text: 'Why?' }])
    expect((await said(s, s.people.editor, key)).rejected).toEqual([])
    // The approver's first comment is their note.
    await s.ok(await reply(s, s.people.legal, thread.id, 'The year'))
    const noted = async () =>
      (await s.db.q.selectFrom('workspace_mark').select('note').execute()).map((m) => m.note)
    expect(await noted()).toEqual(['The year'])
    const own = (await said(s, s.people.legal, key)).threads[0]?.comments[1]?.id
    await s.ok(
      await s.call(s.people.legal, 'PUT', `${COMMENTS}/${own}`, { text: 'The opening year' }),
    )
    expect(await noted()).toEqual(['The opening year'])
    expect(
      (await s.call(s.people.editor, 'PUT', `${COMMENTS}/${own}`, { text: 'Mine' })).status,
    ).toBe(403)
    await s.ok(await s.call(s.people.legal, 'DELETE', `${COMMENTS}/${own}`), 204)
    expect(await noted()).toEqual([null])
  })

  test('two approvers share a thread, which closes once neither rejection stands', async () => {
    const s = await site()
    const { key } = await losing(s)
    await mark(s, s.people.legal, key, BODY, 'rejected', 'Still shown')
    await mark(s, s.people.brand, key, BODY, 'rejected', 'And in the banner')
    const read = async () => (await said(s, s.admin, key)).threads
    expect((await read()).map(words)).toEqual([['Still shown', 'And in the banner']])
    expect((await read())[0]?.item).toEqual({
      kind: 'loss',
      key: BODY,
      name: 'Body removed from Policy',
    })
    // The first approver hears of the second's.
    expect((await inbox(s, s.people.legal)).map((i) => i.text)).toEqual(['And in the banner'])
    await mark(s, s.people.legal, key, BODY, 'accepted')
    expect((await read())[0]?.resolved).toBeNull()
    await mark(s, s.people.brand, key, BODY, 'accepted')
    expect((await read())[0]?.resolved).not.toBeNull()
  })

  test('kept while it is changed and sent again, until an approver accepts it', async () => {
    const s = await site()
    const { key, terms } = await sent(s)
    await mark(s, s.people.legal, key, 'Terms', 'rejected', 'The year')
    await s.ok(await decide(s, s.people.legal, key, 'send-back', {}))
    const [thread] = (await said(s, s.people.editor, key)).threads
    // Sent back, both still write in it.
    await s.ok(await reply(s, s.people.legal, thread?.id as string, 'And the month'))
    await s.ok(await s.edit(terms, 'Terms newer', key))
    await s.ok(await reply(s, s.people.editor, thread?.id as string, 'Both'))
    await s.send(key)
    // Taken back, its approver has no part in it; what is said then waits for them.
    await s.ok(await post(s, s.people.editor, `${key}/withdraw`))
    expect(
      (await s.call(s.people.legal, 'GET', `${COMMENTS}/workspace`, undefined, key)).status,
    ).toBe(404)
    await s.ok(await reply(s, s.people.editor, thread?.id as string, 'And the day'))
    expect(await inbox(s, s.people.legal)).toEqual([])
    await s.send(key)
    expect((await inbox(s, s.people.legal)).map((i) => i.text).sort()).toEqual([
      'And the day',
      'Both',
    ])
    expect((await said(s, s.people.legal, key)).threads[0]?.resolved).toBeNull()
    await s.approve(s.people.legal, key)
    expect((await said(s, s.people.editor, key)).threads[0]?.resolved).toBeNull()
  })

  test('undoing the change closes it, and the same change made again opens it', async () => {
    const s = await site()
    const { key, terms } = await sent(s)
    await mark(s, s.people.legal, key, 'Terms', 'rejected', 'No')
    await s.ok(await decide(s, s.people.legal, key, 'send-back', {}))
    await s.ok(
      await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}/changes`, { page: terms }),
    )
    expect((await said(s, s.people.editor, key)).threads[0]?.resolved?.by?.name).toBe(
      'editor@example.com',
    )
    await s.ok(await s.edit(terms, 'Terms new', key))
    await s.send(key)
    expect((await said(s, s.people.editor, key)).threads[0]?.resolved).toBeNull()
  })

  test('publishing keeps a page’s with the page, and the rest with the workspace, read only', async () => {
    const s = await site()
    const { key, terms } = await losing(s)
    await mark(s, s.people.legal, key, BODY, 'rejected', 'Still shown')
    await mark(s, s.people.legal, key, 'Terms', 'rejected', 'The year')
    const before = (await said(s, s.people.legal, key)).threads
    await s.ok(await reply(s, s.admin, before[0]?.id as string, 'Gone now'))
    await s.ok(
      await post(s, s.admin, `${key}/without-approval`, { reason: 'Today', accept: [BODY] }),
    )
    for (const who of [s.admin, s.people.legal, s.people.brand]) {
      const after = await said(s, who, key)
      expect(after).toMatchObject({ mayReply: false, open: 0 })
      expect(after.threads.map((t) => [t.item.kind, t.resolved !== null])).toEqual([
        ['loss', true],
        ['page', true],
      ])
    }
    expect(
      (await s.call(s.people.other, 'GET', `${COMMENTS}/workspace`, undefined, key)).status,
    ).toBe(404)
    const kept = (await (
      await s.ok(await s.call(s.people.editor, 'GET', `${COMMENTS}/published?page=${terms}`))
    ).json()) as { threads: Thread[] }
    expect(kept.threads).toMatchObject([{ rejection: true, comments: [{ text: 'The year' }] }])
    expect(await inbox(s, s.people.legal)).toEqual([])
    expect((await reply(s, s.people.legal, before[0]?.id as string, 'Late')).status).toBe(404)
    expect((await say(s, s.admin, key, BODY, 'Late')).status).toBe(403)
    const found = await s.ok(
      await s.call(s.people.legal, 'GET', `${COMMENTS}/threads/${before[0]?.id}`),
    )
    expect(await found.json()).toMatchObject({ opens: 'published' })
  })

  test('nobody reads one of a workspace or a page they may not open, and none outlives a discard', async () => {
    const s = await site()
    const { key, banner } = await sent(s)
    await mark(s, s.people.legal, key, 'Terms', 'rejected', 'Secret')
    const [thread] = (await said(s, s.people.legal, key)).threads
    const id = thread?.id as string
    for (const answer of [
      await s.call(s.people.other, 'GET', `${COMMENTS}/workspace`, undefined, key),
      await s.call(s.people.other, 'GET', `${COMMENTS}/threads/${id}`),
      await reply(s, s.people.other, id, 'Hello'),
      await say(s, s.people.other, key, 'Terms', 'Hello'),
      await s.call(s.people.other, 'GET', `${COMMENTS}/people?item=Terms&q=`, undefined, key),
    ])
      expect(answer.status, await answer.text()).toBe(404)
    const mention = await say(s, s.people.editor, key, 'Terms', 'x', {
      mentions: ['other@example.com'],
    })
    expect(mention.status).toBe(400)

    await s.share(key, s.people.other)
    expect((await said(s, s.people.other, key)).threads).toHaveLength(1)
    await s.ok(await reply(s, s.people.other, id, 'I can see it'))
    // Someone in the workspace who may not read the page.
    const elsewhere = await keptTo(s, banner)
    await s.share(key, elsewhere)
    expect(await said(s, elsewhere, key)).toMatchObject({ mayReply: true, open: 0, threads: [] })
    expect((await s.call(elsewhere, 'GET', `${COMMENTS}/threads/${id}`)).status).toBe(404)
    expect((await reply(s, elsewhere, id, 'Hello')).status).toBe(404)
    const unknown = async (item: string) =>
      (await say(s, elsewhere, key, item, 'Hello')).text().then((t) => t.replaceAll(item, ''))
    expect(await unknown('Terms')).toBe(await unknown('Nowhere'))

    // Media and Library items are held to their own folders, a type to nobody's.
    const folder = await s.ok(
      await s.call(s.admin, 'POST', `${V1}/media`, {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Photos' }],
      }),
      201,
    )
    const [had] = await s.db.q.selectFrom('workspace_mark').selectAll().execute()
    const { id: _, ...row } = had as NonNullable<typeof had>
    for (const [kind, item, name] of [
      ['media', folder.headers.get('umb-generated-resource') as string, 'Photos'],
      ['library', crypto.randomUUID(), 'Hours'],
      ['types', 'components/content-types/policy.type.ts', 'Policy'],
    ] as const)
      await s.db.q
        .insertInto('workspace_mark')
        .values({
          ...row,
          item_kind: kind,
          item_key: item,
          item_name: name,
          note: `About ${name}`,
          comment_id: null,
          marked_at: '2026-12-02T09:00:00.000Z',
        })
        .execute()
    const named = async (who: Harness) => (await said(s, who, key)).threads.map((t) => t.item.name)
    await reply(s, s.people.editor, id, 'And these')
    expect((await named(s.people.editor)).sort()).toEqual(['Photos', 'Policy', 'Terms'])
    expect(await named(elsewhere)).toEqual(['Policy'])

    await s.ok(await post(s, s.people.editor, `${key}/withdraw`))
    await s.ok(await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`), 204)
    expect(await s.db.q.selectFrom('page_comment_thread').select('id').execute()).toEqual([])
    expect(await inbox(s, s.people.legal, 'everything')).toEqual([])
  })

  test('told of once, e-mailed once, with a link that opens it', async () => {
    const s = await site()
    const { key } = await sent(s)
    await s.ok(await s.call(s.people.legal, 'PUT', `${COMMENTS}/email`, { on: true }))
    await mark(s, s.people.legal, key, 'Terms', 'rejected', 'The year')
    // The same rejection made again says nothing more.
    await mark(s, s.people.legal, key, 'Terms', 'rejected', 'The year')
    await mark(s, s.people.legal, key, 'Terms', 'rejected')
    const [thread] = (await said(s, s.people.legal, key)).threads
    expect(words(thread)).toEqual(['The year'])
    await s.ok(
      await say(s, s.people.editor, key, 'Terms', 'Done', { mentions: ['legal@example.com'] }),
    )
    s.emails.length = 0
    const later = new Date(Date.now() + 3600_000)
    await s.admin.server.jobs.runContentNotifications(later)
    await s.admin.server.jobs.runContentNotifications(later)
    expect(s.emails).toHaveLength(1)
    expect(s.emails[0]?.text).toContain(`/section/content?comments=${thread?.id}`)
    expect(await inbox(s, s.people.legal)).toHaveLength(1)
    const opens = async (who: Harness) =>
      (await (
        await s.ok(await s.call(who, 'GET', `${COMMENTS}/threads/${thread?.id}`))
      ).json()) as { opens: string; request?: string }
    expect(await opens(s.people.legal)).toMatchObject({ opens: 'request' })
    expect((await opens(s.people.legal)).request).toBeTruthy()
    expect(await opens(s.people.editor)).toMatchObject({ opens: 'workspace' })
  })

  test('a note mentions by handle, and keeps to who it named (869)', async () => {
    const s = await site()
    const { key, terms } = await sent(s)
    const no = await decide(s, s.people.legal, key, 'mark', {
      item: 'Terms',
      mark: 'rejected',
      note: 'Ask @other',
    })
    expect(no.status).toBe(400)
    expect(await no.text()).toContain("@other can't open this. Take it out to post.")
    expect((await said(s, s.people.legal, key)).threads).toEqual([])

    await mark(s, s.people.legal, key, 'Terms', 'rejected', '@Editor, the year')
    expect(await inbox(s, s.people.editor)).toMatchObject([{ text: '@editor, the year' }])
    const users = new UserRepository(s.db)
    const editor = (await users.byUserName('editor@example.com'))?.key as string
    expect(await users.setHandle(editor, 'edith')).toBe('changed')
    // Rejected again with no note, it keeps the one it has, as it reads now.
    const marked = await mark(s, s.people.legal, key, 'Terms', 'rejected')
    expect(marked.groups.flatMap((g) => g.items).find((i) => i.key === terms)?.mark?.note).toBe(
      '@edith, the year',
    )
  })

  test('a note from before the upgrade starts its thread, as one an older server writes does', async () => {
    const s = await site()
    const { key } = await losing(s)
    await mark(s, s.people.legal, key, BODY, 'rejected', 'Still shown')
    await mark(s, s.people.legal, key, 'Terms', 'rejected', 'The year')
    await s.db.exec('DELETE FROM page_comment_told')
    await s.db.exec('DELETE FROM page_comment')
    await s.db.exec('DELETE FROM page_comment_thread')
    for (const statement of [...PERSON_PICTURES_REWIND, ...REJECTION_THREADS_REWIND])
      await s.db.exec(statement)
    await s.db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      rejectionThreadsMigration.from,
      keptPlacesMigration.to,
    ])
    const at = '2026-12-01T09:00:00.000Z'
    await s.db.exec('UPDATE workspace_mark SET marked_at = ?', [at])
    expect((await migrate(s.db, cromboloPlan, { by: 'test' })).applied).toEqual([
      'AddRejectionThreads',
      'AddPersonPictures',
      'AddUserHandles',
      'AddKeptBases',
      'RestoredAsDrafts',
      'AddFoldersInBin',
      'AddCompositionOrder',
      'KeepValuesAsTheyAre',
      'AddChangesOnly',
      'AddWorkspaceUntil',
      'AddMovedFromMain',
      'AddPublishRequests',
      'AddUnfinishedWork',
      'AddServerPlace',
      'AddPublicBlobs',
      'AddChangeJobs',
      'AddKeptPlaces',
    ])
    const { threads } = await said(s, s.people.legal, key)
    expect(threads.map((t) => [t.item.kind, t.comments[0]]).sort()).toMatchObject([
      ['loss', { text: 'Still shown', author: { name: 'legal@example.com' }, at }],
      ['page', { text: 'The year', author: { name: 'legal@example.com' }, at }],
    ])
    // What a server of the release before writes beside this one.
    await s.db.exec(
      'UPDATE workspace_mark SET note = ?, marked_at = ?, comment_id = NULL WHERE item_kind = ?',
      ['And the month', '2026-12-02T09:00:00.000Z', 'page'],
    )
    for (let n = 0; n < 2; n++)
      expect(
        words((await said(s, s.people.legal, key)).threads.find((t) => t.item.kind === 'page')),
      ).toEqual(['The year', 'And the month'])
  })
})
