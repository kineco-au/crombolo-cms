/**
 * Story 564: two workspaces merged into one Main. Each workspace's merge meets what
 * another merged before it as it meets a change made in Main directly, whose pages began
 * from a Main older than the first's merge.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    summary: { type: textstring, name: 'Summary' },
  },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

type Values = Partial<Record<'title' | 'summary', string>>

interface Plan {
  blockers: string[]
  conflicts: Array<{ key: string; field: string }>
  findings: Array<{ id: string; name: string }>
  pending: Array<{ id: number; kind: string; conflict?: string }>
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-merge-two-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const inside = (workspace?: string): Record<string, string> =>
    workspace ? { 'crombolo-workspace': workspace } : {}
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...inside(workspace) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  /** A page made in Main, or in the workspace named, published there. */
  const page = async (
    name: string,
    values: Values,
    options: { parent?: string; workspace?: string } = {},
  ) => {
    const created = await ok(
      await send(
        'POST',
        `${V1}/document`,
        {
          documentType: { id: typeKey },
          parent: options.parent ? { id: options.parent } : null,
          values: Object.entries(values).map(([alias, value]) => ({
            alias,
            culture: null,
            segment: null,
            value,
          })),
          variants: [{ culture: null, segment: null, name }],
        },
        options.workspace,
      ),
      201,
    )
    const key = created.headers.get('umb-generated-resource') as string
    await publish(key, options.workspace)
    return key
  }
  /** Published in Main; in a workspace a page goes live with it. */
  const publish = async (key: string, workspace?: string) => {
    if (!workspace)
      await ok(
        await send('PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        }),
      )
  }
  const read = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    if (response.status === 404) return undefined
    const doc = (await response.json()) as {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ name: string; state: string }>
    }
    const values: Values = {}
    for (const v of doc.values) values[v.alias as keyof Values] = String(v.value ?? '')
    return { name: doc.variants[0]?.name, state: doc.variants[0]?.state, values }
  }
  /** Saves every field, as the back office does, with the changes given. */
  const put = async (key: string, change: Values, workspace?: string) => {
    const copy = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    const doc = (await copy.json()) as Record<string, unknown>
    const values = { ...(await read(key, workspace))?.values, ...change }
    return ok(
      await h.call(`${V1}/document/${key}`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'if-match': copy.headers.get('etag') as string,
          ...inside(workspace),
        },
        body: JSON.stringify({
          ...doc,
          values: Object.entries(values).map(([alias, value]) => ({
            alias,
            culture: null,
            segment: null,
            value,
          })),
        }),
      }),
    )
  }
  const opened = async (name: string) => {
    const response = await ok(await send('POST', WORKSPACES, { name }), 201)
    return ((await response.json()) as { key: string }).key
  }
  const merge = (workspace: string, accept: string[] = []) =>
    send('POST', `${WORKSPACES}/${workspace}/publish`, accept.length > 0 ? { accept } : {})
  const preview = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/publish`)).json()) as Plan
  const refused = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(409)
    return (await response.json()) as Plan
  }
  /** The names of a page's children in Main, in order. */
  const childNames = async (parent: string | null) => {
    const shared = new DocumentRepository(db)
    const names: string[] = []
    for (const child of (await shared.children(parent, 0, 100)).items)
      names.push((await read(child.key))?.name as string)
    return names
  }
  const parentOf = async (key: string) => {
    const nodes = new DocumentRepository(db).nodes
    const node = await nodes.byKey(key)
    if (!node || node.parentId === -1) return null
    return (await nodes.byId(node.parentId))?.key ?? null
  }
  /** The workspace events raised so far, oldest first. */
  const raised = async () =>
    (
      await db.q
        .selectFrom('content_event')
        .select(['facts', 'occurred_at'])
        .where('entity_type', '=', 'Workspace')
        .orderBy('occurred_at')
        .execute()
    ).map(
      (e) =>
        (
          JSON.parse(String(e.facts)) as {
            webhook: {
              alias: string
              workspace: { key: string }
              items?: Array<{ kind: string; key?: string; name: string }>
            }
          }
        ).webhook,
    )
  return {
    h,
    db,
    send,
    ok,
    page,
    publish,
    read,
    put,
    opened,
    merge,
    preview,
    refused,
    childNames,
    parentOf,
    raised,
  }
}

describe(`one page edited in two workspaces, merged one after the other (${dialectUnderTest})`, () => {
  test('each changing a different field, Main has both', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome', summary: 'Hello' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.put(home, { title: 'Sale on' }, sale)
    await s.put(home, { summary: 'A new look' }, rebrand)
    await s.ok(await s.merge(sale))
    await s.ok(await s.merge(rebrand))
    expect((await s.read(home))?.values).toEqual({ title: 'Sale on', summary: 'A new look' })
  })

  test('the same field changed differently: the second is refused, answered, and merges', async () => {
    for (const side of ['mine', 'theirs'] as const) {
      const s = await site()
      const home = await s.page('Home', { title: 'Welcome', summary: 'Hello' })
      const sale = await s.opened('Spring sale')
      const rebrand = await s.opened('Rebrand')
      await s.put(home, { title: 'Sale on' }, sale)
      await s.put(home, { title: 'New brand', summary: 'A new look' }, rebrand)
      await s.ok(await s.merge(sale))
      const plan = await s.refused(await s.merge(rebrand))
      expect(plan.conflicts.map((c) => [c.key, c.field])).toEqual([[home, 'title||']])
      expect((await s.read(home))?.values).toEqual({ title: 'Sale on', summary: 'Hello' })
      await s.ok(
        await s.send('POST', `${WORKSPACES}/${rebrand}/conflicts`, {
          page: home,
          answers: { 'title||': side },
        }),
      )
      await s.ok(await s.merge(rebrand))
      expect((await s.read(home))?.values).toEqual({
        title: side === 'mine' ? 'New brand' : 'Sale on',
        summary: 'A new look',
      })
    }
  }, 30_000)

  test('the same field changed to the same value merges with nothing to ask', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.put(home, { title: 'Hello' }, sale)
    await s.put(home, { title: 'Hello' }, rebrand)
    await s.ok(await s.merge(sale))
    await s.ok(await s.merge(rebrand))
    expect((await s.read(home))?.values.title).toBe('Hello')
  })
})

describe(`new pages of one name, made in two workspaces (${dialectUnderTest})`, () => {
  test('both merge under one parent, as two made in Main would', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome' })
    await s.page('Twin', { title: 'Direct' }, { parent: home })
    await s.page('Twin', { title: 'Direct again' }, { parent: home })
    const direct = await s.childNames(home)
    expect(direct).toHaveLength(2)

    const other = await s.page('Other', { title: 'Other' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    const one = await s.page('Twin', { title: 'One' }, { parent: other, workspace: sale })
    const two = await s.page('Twin', { title: 'Two' }, { parent: other, workspace: rebrand })
    await s.ok(await s.merge(sale))
    await s.ok(await s.merge(rebrand))
    expect(await s.childNames(other)).toEqual(direct)
    expect([(await s.read(one))?.values.title, (await s.read(two))?.values.title]).toEqual([
      'One',
      'Two',
    ])
  })
})

describe(`one merge undoing what the other planned (${dialectUnderTest})`, () => {
  test('a page the first deleted: the second names it, and accepted, its edits are not merged', async () => {
    const s = await site()
    const about = await s.page('About', { title: 'About us' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.ok(await s.send('DELETE', `${V1}/document/${about}`, undefined, sale))
    await s.put(about, { title: 'About the new us' }, rebrand)
    await s.ok(await s.merge(sale, ['page-deleted']))
    expect(await s.read(about)).toBeUndefined()

    const plan = await s.preview(rebrand)
    expect(plan.findings).toEqual([expect.objectContaining({ name: 'About' })])
    await s.refused(await s.merge(rebrand))
    await s.ok(await s.merge(rebrand, [plan.findings[0]?.id as string]))
    expect(await s.read(about)).toBeUndefined()
  })

  test('a page the first moved: the second’s move cannot go, and dropped, the rest merges', async () => {
    const s = await site()
    const a = await s.page('A', { title: 'A' })
    const b = await s.page('B', { title: 'B' })
    const c = await s.page('C', { title: 'C' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.ok(await s.send('PUT', `${V1}/document/${c}/move`, { target: { id: a } }, sale))
    await s.ok(await s.send('PUT', `${V1}/document/${c}/move`, { target: { id: b } }, rebrand))
    await s.put(c, { summary: 'Rebranded' }, rebrand)
    await s.ok(await s.merge(sale))

    const plan = await s.refused(await s.merge(rebrand))
    expect(plan.blockers).toEqual(['"C" was moved in Main since.'])
    const move = (await s.preview(rebrand)).pending.find((p) => p.kind === 'move')
    await s.ok(await s.send('DELETE', `${WORKSPACES}/${rebrand}/pending/${move?.id}`), 204)
    await s.ok(await s.merge(rebrand))
    expect(await s.parentOf(c)).toBe(a)
    expect((await s.read(c))?.values).toEqual({ title: 'C', summary: 'Rebranded' })
  })

  test('a page the first edited: the second’s delete cannot go', async () => {
    const s = await site()
    const about = await s.page('About', { title: 'About us' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.put(about, { title: 'About the new us' }, sale)
    await s.ok(await s.send('DELETE', `${V1}/document/${about}`, undefined, rebrand))
    await s.ok(await s.merge(sale))

    const plan = await s.refused(await s.merge(rebrand, ['page-deleted']))
    expect(plan.blockers.join(' ')).toContain('"About"')
    expect((await s.read(about))?.values.title).toBe('About the new us')
  })

  test('a parent the first sent to the recycle bin blocks the page the second made under it', async () => {
    const s = await site()
    const news = await s.page('News', { title: 'News' })
    const blog = await s.page('Blog', { title: 'Blog' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.ok(await s.send('PUT', `${V1}/document/${news}/move-to-recycle-bin`, {}, sale))
    const story = await s.page('Story', { title: 'Story' }, { parent: news, workspace: rebrand })
    await s.ok(await s.merge(sale, ['page-deleted']))

    // It is at the top, having lost its place (story 1021): nothing to accept, it is to be moved.
    const says =
      'Its parent is in the recycle bin in Main: move "Story" somewhere in the workspace first. Move it to the top level to keep it there.'
    const plan = await s.preview(rebrand)
    expect(plan.pending).toEqual([
      expect.objectContaining({ key: story, name: 'Story', kind: 'orphaned', conflict: says }),
    ])
    const refused = await s.refused(await s.merge(rebrand, ['in-recycle-bin', 'page-deleted']))
    expect(refused.blockers).toEqual([says])
    expect(await s.read(story)).toBeUndefined()

    await s.ok(
      await s.send('PUT', `${V1}/document/${story}/move`, { target: { id: blog } }, rebrand),
    )
    await s.ok(await s.merge(rebrand))
    expect((await s.read(story))?.values.title).toBe('Story')
  })
})

describe(`a merge raising a conflict in another workspace (${dialectUnderTest})`, () => {
  test('the first’s merge of a field the second changed raises it for the second, naming the page', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome', summary: 'Hello' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    const other = await s.opened('Other')
    await s.put(home, { title: 'Sale on' }, sale)
    await s.put(home, { title: 'New brand' }, rebrand)
    await s.put(home, { summary: 'Elsewhere' }, other)
    await s.ok(await s.merge(sale))
    const conflicted = (await s.raised()).filter((e) => e.alias === 'Crombolo.WorkspaceConflicted')
    expect(conflicted.map((e) => e.workspace.key)).toEqual([rebrand])
    expect(conflicted[0]?.items).toEqual([expect.objectContaining({ key: home, name: 'Home' })])
  })
})

describe(`two merges at the same moment (${dialectUnderTest})`, () => {
  test('of different pages, both merge', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome' })
    const about = await s.page('About', { title: 'About us' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.put(home, { title: 'Sale on' }, sale)
    await s.put(about, { title: 'About the new us' }, rebrand)
    const both = await Promise.all([s.merge(sale), s.merge(rebrand)])
    expect(both.map((r) => r.status)).toEqual([200, 200])
    expect([(await s.read(home))?.values.title, (await s.read(about))?.values.title]).toEqual([
      'Sale on',
      'About the new us',
    ])
  })

  test('of the same field, one merges, the other is refused, and nothing is half-written', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome', summary: 'Hello' })
    const about = await s.page('About', { title: 'About us' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.put(home, { title: 'Sale on' }, sale)
    await s.put(about, { title: 'About the new us' }, rebrand)
    await s.put(home, { title: 'New brand' }, rebrand)
    const both = await Promise.all([s.merge(sale), s.merge(rebrand)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    const won = both[0]?.status === 200 ? 'Sale on' : 'New brand'
    expect((await s.read(home))?.values.title).toBe(won)
    expect((await s.read(about))?.values.title).toBe(
      won === 'Sale on' ? 'About us' : 'About the new us',
    )
  })
})

describe(`publish state across two workspaces (${dialectUnderTest})`, () => {
  test('the first takes a page down; the second’s change to it stays down (story 793)', async () => {
    const s = await site()
    const about = await s.page('About', { title: 'About us' })
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.ok(await s.send('PUT', `${V1}/document/${about}/unpublish`, {}, sale))
    await s.put(about, { title: 'About the new us' }, rebrand)
    await s.ok(await s.merge(sale))
    expect((await s.read(about))?.state).toBe('Draft')
    expect((await s.preview(rebrand)).findings).toEqual([])
    await s.ok(await s.merge(rebrand))
    expect(await s.read(about)).toMatchObject({
      state: 'Draft',
      values: { title: 'About the new us' },
    })
  })

  test('brought back over a change Main never published, it names that change', async () => {
    aboutMain('1123')
    const s = await site()
    const about = await s.page('About', { title: 'About us' })
    await s.put(about, { summary: 'Not yet live' })
    await s.ok(await s.send('PUT', `${V1}/document/${about}/unpublish`, {}))
    const rebrand = await s.opened('Rebrand')
    await s.put(about, { title: 'About the new us' }, rebrand)
    expect((await s.preview(rebrand)).findings).toEqual([])
    const back = `${BACKOFFICE}/crombolo/api/publishing/bring-back`
    await s.ok(await s.send('POST', back, { page: about }, rebrand))
    const findings = (await s.preview(rebrand)).findings.map((f) => f.id)
    expect(findings).toEqual([`publishes-shared-draft:${about}`])
    await s.refused(await s.merge(rebrand))
    await s.ok(await s.merge(rebrand, findings))
    expect(await s.read(about)).toMatchObject({
      state: 'Published',
      values: { title: 'About the new us', summary: 'Not yet live' },
    })
  })
})
