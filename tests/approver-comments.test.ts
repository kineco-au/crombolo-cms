/**
 * Story 675: an approver takes part in a workspace's comments from when it is sent until it
 * merges or is discarded, after it is sent back too; a comment is written while it is read
 * only; a merge closes the open threads and keeps them, read only, with the page, listed with
 * what each change did in the page's history; a discard deletes them.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { bringBack } from './support/bring-back.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`
const COMMENTS = `${BACKOFFICE}/crombolo/api/comments`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const HISTORY = `${BACKOFFICE}/crombolo/api/history`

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

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const legalReview = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  scheduling: true,
  stages: [
    { alias: 'legal', name: 'Legal stage', approvers: ['legal'], next: ['final'], sendBack: 'editor' },
    { alias: 'final', name: 'Final stage', approvers: ['final'], next: [], sendBack: 'legal' },
  ],
})
`

interface Thread {
  id: string
  resolved: unknown
  comments: Array<{ text: string; author: { name: string } }>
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
  const root = mkdtempSync(join(process.cwd(), 'output', 'approver-comments-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': type('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': type('note', 'Note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/workflows/legalReview.ts': WORKFLOW,
  })
  const admin = await signedInServer({
    server: { asBefore669: true },
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  for (const alias of ['legal', 'final', 'brand'])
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
    final: await signInAsGroup(admin, 'final'),
    brand: await signInAsGroup(admin, 'brand'),
  }
  open.push(...Object.values(people))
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
  const ok = async <T = unknown>(response: Response | Promise<Response>, status = 200) => {
    const done = await response
    expect(done.status, await done.clone().text()).toBe(status)
    const text = await done.text()
    return (text ? JSON.parse(text) : undefined) as T
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const page = async (name: string, typeAlias = 'policy') => {
    const made = await call(admin, 'POST', `${V1}/document`, {
      documentType: { id: (await types.byAlias(typeAlias))?.key },
      template: null,
      parent: null,
      values: values(`${name} first`),
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const edit = (who: Harness, key: string, name: string, text: string, workspace?: string) =>
    call(
      who,
      'PUT',
      `${V1}/document/${key}`,
      { template: null, values: values(text), variants: [{ culture: null, segment: null, name }] },
      workspace,
    )
  const workspace = async (name: string, pageKey: string, text: string) => {
    const made = await ok<{ key: string }>(call(people.editor, 'POST', WORKSPACES, { name }), 201)
    await ok(edit(people.editor, pageKey, 'Privacy', text, made.key))
    await bringBack(people.editor, pageKey, made.key)
    return made.key
  }
  const send = async (key: string, at?: string) => {
    const plan = await ok<{ findings: Array<{ id: string }> }>(
      call(people.editor, 'GET', `${WORKSPACES}/${key}/publish`),
    )
    return (
      await ok<{ key: string }>(
        call(people.editor, 'POST', `${WORKSPACES}/${key}/send`, {
          accept: plan.findings.map((f) => f.id),
          ...(at ? { at } : {}),
        }),
        201,
      )
    ).key
  }
  const decide = (who: Harness, request: string, verb: string, body: unknown = {}) =>
    call(who, 'POST', `${APPROVALS}/workspace/${request}/${verb}`, body)
  const list = (who: Harness, pageKey: string, workspace: string) =>
    call(who, 'GET', `${COMMENTS}?page=${pageKey}`, undefined, workspace)
  const say = (who: Harness, pageKey: string, workspace: string, said: Record<string, unknown>) =>
    call(who, 'POST', COMMENTS, { page: pageKey, ...said }, workspace)
  return { admin, db, people, call, ok, page, edit, workspace, send, decide, list, say }
}

describe(`approvers in a workspace's comments (${dialectUnderTest}, story 675)`, () => {
  test('an approver takes part from its sending until its merge, sent back too', async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const key = await s.workspace('Spring campaign', privacy, 'Privacy new')
    const first = await s.ok<Thread>(
      s.say(s.people.editor, privacy, key, { text: 'Is the year right?' }),
    )

    // Before it is sent, an approver has no part in it, and can't be mentioned.
    expect((await s.list(s.people.legal, privacy, key)).status).toBe(404)
    const early = await s.say(s.people.editor, privacy, key, {
      text: 'Over to legal',
      mentions: ['legal@example.com'],
    })
    expect(early.status).toBe(400)

    const request = await s.send(key)
    // While it waits, read only: whoever decides any stage reads, writes, answers, resolves.
    for (const who of [s.people.legal, s.people.final]) {
      const read = await s.ok<{ threads: Thread[] }>(s.list(who, privacy, key))
      expect(read.threads.map((t) => t.id)).toEqual([first.id])
    }
    const answered = await s.ok<Thread>(
      s.call(s.people.legal, 'POST', `${COMMENTS}/threads/${first.id}/reply`, {
        text: 'It should be 1987.',
      }),
    )
    expect(answered.comments.map((c) => c.author.name)).toEqual([
      'editor@example.com',
      'legal@example.com',
    ])
    await s.ok(s.call(s.people.legal, 'POST', `${COMMENTS}/threads/${first.id}/resolve`))
    await s.ok(s.call(s.people.final, 'POST', `${COMMENTS}/threads/${first.id}/reopen`))
    // Someone deciding no stage of it has no part.
    expect((await s.list(s.people.brand, privacy, key)).status).toBe(404)

    // The editor writes while the workspace is read only, and mentions an approver.
    const asked = await s.ok<Thread>(
      s.say(s.people.editor, privacy, key, {
        text: 'Ready when you are',
        mentions: ['legal@example.com'],
      }),
    )
    const inbox = await s.ok<{ items: Array<{ kind: string; thread?: string }> }>(
      s.call(s.people.legal, 'GET', `${INBOX}?kind=comment`),
    )
    expect(inbox.items.some((i) => i.kind === 'comment' && i.thread === asked.id)).toBe(true)
    // And hears of the editor's answer in a thread they wrote in.
    await s.ok(
      s.call(s.people.editor, 'POST', `${COMMENTS}/threads/${first.id}/reply`, { text: 'Fixed.' }),
    )

    // Each page's count of comments, for the request and the workspace's list.
    expect(
      await s.ok<{ pages: Record<string, number> }>(
        s.call(s.people.legal, 'GET', `${COMMENTS}/counts`, undefined, key),
      ),
    ).toEqual({ pages: { [privacy]: 4 } })
    expect((await s.call(s.people.brand, 'GET', `${COMMENTS}/counts`, undefined, key)).status).toBe(
      404,
    )

    // Sent back, they still take part, and so does the owner.
    await s.ok(s.decide(s.people.legal, request, 'send-back', { note: 'One thing' }))
    // They look round it, to open its pages, and change nothing.
    expect(
      (await s.call(s.people.legal, 'GET', `${V1}/document/${privacy}`, undefined, key)).status,
    ).toBe(200)
    expect((await s.edit(s.people.legal, privacy, 'Privacy', 'Not mine', key)).status).toBe(404)
    const listed = await s.ok<{ items: Array<{ key: string; reviewing?: boolean }> }>(
      s.call(s.people.legal, 'GET', WORKSPACES),
    )
    expect(listed.items.find((w) => w.key === key)?.reviewing).toBe(true)
    await s.ok(s.say(s.people.legal, privacy, key, { text: 'See the intro too', property: 'body' }))
    await s.ok(s.say(s.people.editor, privacy, key, { text: 'On it' }))

    // Sent again and approved: merged, the threads are closed and kept, read only.
    const again = await s.send(key)
    await s.ok(s.decide(s.people.legal, again, 'approve'))
    await s.ok(s.decide(s.people.final, again, 'approve'))
    expect((await s.list(s.people.legal, privacy, key)).status).toBe(404)
    expect(
      (
        await s.call(s.people.legal, 'POST', `${COMMENTS}/threads/${first.id}/reply`, {
          text: 'Late',
        })
      ).status,
    ).toBe(404)
    const merged = await s.ok<{ total: number; threads: Array<Thread & { workspace: unknown }> }>(
      s.call(s.people.editor, 'GET', `${COMMENTS}/published?page=${privacy}`),
    )
    expect(merged.total).toBe(4)
    expect(merged.threads.every((t) => t.resolved !== null)).toBe(true)
    expect(merged.threads[0]?.workspace).toMatchObject({
      name: 'Spring campaign',
      by: { name: 'editor@example.com' },
    })
    // What nobody had read of them is not waiting in anyone's Inbox.
    const after = await s.ok<{ items: Array<{ kind: string }> }>(
      s.call(s.people.legal, 'GET', `${INBOX}?kind=comment`),
    )
    expect(after.items.filter((i) => i.kind === 'comment')).toEqual([])
  }, 120_000)

  test('a merge with open threads goes ahead, open-comments accepted and ignored', async () => {
    const s = await site()
    const privacy = await s.page('Privacy', 'note')
    const made = await s.ok<{ key: string }>(
      s.call(s.people.editor, 'POST', WORKSPACES, { name: 'Uncovered' }),
      201,
    )
    await s.ok(s.edit(s.people.editor, privacy, 'Privacy', 'Privacy draft', made.key))
    await s.ok(s.say(s.people.editor, privacy, made.key, { text: 'Still open' }))
    const plan = await s.ok<{ findings: Array<{ id: string }> }>(
      s.call(s.people.editor, 'GET', `${WORKSPACES}/${made.key}/publish`),
    )
    expect(plan.findings.filter((f) => f.id.startsWith('open-comments'))).toEqual([])
    await s.ok(
      s.call(s.people.editor, 'POST', `${WORKSPACES}/${made.key}/publish`, {
        accept: ['open-comments'],
      }),
    )
    const merged = await s.ok<{ threads: Thread[] }>(
      s.call(s.people.editor, 'GET', `${COMMENTS}/published?page=${privacy}`),
    )
    expect(merged.threads.map((t) => [t.comments[0]?.text, t.resolved !== null])).toEqual([
      ['Still open', true],
    ])
  }, 60_000)

  test('a discarded workspace’s comments go with it, approvers’ part too', async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const key = await s.workspace('Dropped', privacy, 'Privacy new')
    const request = await s.send(key)
    await s.ok(s.say(s.people.legal, privacy, key, { text: 'Why?' }))
    await s.ok(s.decide(s.people.legal, request, 'send-back', { note: 'No' }))
    await s.ok(s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`), 204)
    const merged = await s.ok<{ total: number }>(
      s.call(s.people.editor, 'GET', `${COMMENTS}/published?page=${privacy}`),
    )
    expect(merged.total).toBe(0)
    const left = await s.db.q.selectFrom('page_comment_thread').select('id').execute()
    expect(left).toEqual([])
  }, 60_000)

  test('a page’s changes list the merges and the saves in Main, newest first', async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const key = await s.workspace('Autumn', privacy, 'Privacy autumn')
    await s.ok(s.say(s.people.editor, privacy, key, { text: 'Photo credit?' }))
    const request = await s.send(key)
    await s.ok(s.decide(s.people.legal, request, 'approve'))
    await s.ok(s.decide(s.people.final, request, 'approve'))
    await s.ok(s.edit(s.admin, privacy, 'Privacy', 'Privacy in Main'))

    type Listed = {
      total: number
      items: Array<{
        id: string
        kind: string
        name: string | null
        by: { name: string } | null
        changes: number
        comments: number
      }>
    }
    const listed = await s.ok<Listed>(
      s.call(s.people.editor, 'GET', `${HISTORY}/content/${privacy}/changes?take=5`),
    )
    expect(listed.items.map((i) => [i.kind, i.name, i.by?.name, i.comments])).toEqual([
      ['saved', null, 'Administrator', 0],
      ['published-workspace', 'Autumn', 'editor@example.com', 1],
      ['saved', null, 'Administrator', 0],
    ])
    expect(listed.total).toBe(3)
    const paged = await s.ok<Listed>(
      s.call(s.people.editor, 'GET', `${HISTORY}/content/${privacy}/changes?skip=1&take=1`),
    )
    expect(paged.items.map((i) => i.kind)).toEqual(['published-workspace'])

    const merge = listed.items[1] as Listed['items'][number]
    expect(merge.changes).toBe(2)
    const inFull = await s.ok<{
      compared: { rows: Array<{ property: string; from: unknown; to: unknown; same: boolean }> }
      live: { at: string | null } | null
    }>(s.call(s.people.editor, 'GET', `${HISTORY}/content/${privacy}/changes/${merge.id}`))
    expect(inFull.live).toEqual({ at: null })
    expect(inFull.compared.rows.find((r) => r.property === 'body')).toMatchObject({
      from: 'Privacy first',
      to: 'Privacy autumn',
      same: false,
    })
    // Story 714: the History tab says who merged it apart from who sent it.
    const { workspaces: merges } = await s.ok<{
      workspaces: Array<{ id: string; by: unknown; sentBy: unknown }>
    }>(s.call(s.people.editor, 'GET', `${HISTORY}/content/${privacy}/history`))
    expect(merges).toMatchObject([
      {
        name: 'Autumn',
        by: { name: 'final@example.com' },
        sentBy: { name: 'editor@example.com' },
        goesLiveAt: null,
      },
    ])
    expect(`workspace-${merges[0]?.id}`).toBe(merge.id)
    const saved = listed.items[0] as Listed['items'][number]
    const direct = await s.ok<{ compared: { rows: Array<{ property: string; to: unknown }> } }>(
      s.call(s.people.editor, 'GET', `${HISTORY}/content/${privacy}/changes/${saved.id}`),
    )
    expect(direct.compared.rows.find((r) => r.property === 'body')?.to).toBe('Privacy in Main')

    const talk = await s.ok<{ threads: Thread[] }>(
      s.call(s.people.editor, 'GET', `${HISTORY}/content/${privacy}/changes/${merge.id}/comments`),
    )
    expect(talk.threads.map((t) => t.comments[0]?.text)).toEqual(['Photo credit?'])
  }, 120_000)

  test('a merge set for later says when it goes live in the page’s history (story 714)', async () => {
    const s = await site()
    const privacy = await s.page('Privacy')
    const key = await s.workspace('Winter', privacy, 'Privacy winter')
    const at = '2099-01-02T06:00:00.000Z'
    const request = await s.send(key, at)
    await s.ok(s.decide(s.people.legal, request, 'approve'))
    await s.ok(s.decide(s.people.final, request, 'approve'))
    const { workspaces: merges, versions } = await s.ok<{
      workspaces: Array<{ id: string; versions: string[] }>
      versions: Array<{ id: string; workspace?: string; draft: boolean }>
    }>(s.call(s.people.editor, 'GET', `${HISTORY}/content/${privacy}/history`))
    expect(merges).toMatchObject([{ name: 'Winter', goesLiveAt: at, live: false, draft: true }])
    expect(versions[0]).toMatchObject({ draft: true, workspace: merges[0]?.id })
  }, 120_000)
})
