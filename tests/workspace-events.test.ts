/**
 * Story 400: a workspace's life raised as webhook events. Opened, merged, discarded,
 * and in conflict with Shared, each written to the outbox as it happens, carrying the
 * workspace (`personal` included) and who did it. A conflict is found as Shared is
 * written, raised once until it is settled.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { WEBHOOK_EVENT_ALIASES } from '@crombolo/api-management'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, WORKSPACE_EVENT_ALIASES, WorkspaceRepository } from '@crombolo/data'
import { webhookPayload } from '../packages/server/src/webhooks.ts'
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
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

interface Raised {
  alias: string
  key: string
  workspace: { key: string; name: string; personal: boolean; owner: string; state: string }
  by: string
  change?: { key: string; name: string | null }
  items?: Array<{ kind: string; key?: string; path?: string; name: string }>
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-events-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const send = (method: string, path: string, body?: unknown, headers = {}) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const inside = (key?: string): Record<string, string> =>
    key ? { 'crombolo-workspace': key } : {}
  const page = async (name: string, title: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: componentKey },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: title }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  /** Saves a page's title and name, from a copy read the same way. */
  const save = async (key: string, change: { title?: string; name?: string }, ws?: string) => {
    const copy = await h.call(`${V1}/document/${key}`, { headers: inside(ws) })
    const document = (await copy.json()) as {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ name: string }>
    }
    const response = await send(
      'PUT',
      `${V1}/document/${key}`,
      {
        ...document,
        values: change.title
          ? [{ alias: 'title', culture: null, segment: null, value: change.title }]
          : document.values,
        variants: document.variants.map((v) => ({ ...v, name: change.name ?? v.name })),
      },
      { 'if-match': copy.headers.get('etag') as string, ...inside(ws) },
    )
    expect(response.status, await response.clone().text()).toBe(200)
  }
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string; name: string }
  }
  /** The workspace events raised so far, oldest first. */
  const raised = async (): Promise<Raised[]> =>
    (
      await db.q
        .selectFrom('content_event')
        .select(['facts', 'occurred_at'])
        .where('entity_type', '=', 'Workspace')
        .orderBy('occurred_at')
        .execute()
    ).map((e) => (JSON.parse(String(e.facts)) as { webhook: Raised }).webhook)
  const of = async (alias: string) => (await raised()).filter((e) => e.alias === alias)
  return { h, db, typeKey, send, page, save, opened, raised, of, inside }
}

describe(`a workspace's life, raised (${dialectUnderTest})`, () => {
  test('opening, merging and discarding each raise their event once, with the workspace', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    expect(await s.of('Crombolo.WorkspaceOpened')).toEqual([
      expect.objectContaining({
        key: sale.key,
        by: 'person',
        workspace: expect.objectContaining({
          key: sale.key,
          name: 'Spring sale',
          personal: false,
          state: 'open',
        }),
      }),
    ])

    await s.save(home, { title: 'Sale on' }, sale.key)
    const merged = await s.send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(merged.status).toBe(200)
    const [announced] = await s.of('Crombolo.WorkspaceMerged')
    expect(announced).toMatchObject({
      key: sale.key,
      workspace: { state: 'merged', personal: false },
      change: { key: sale.key, name: 'Spring sale' },
    })
    expect(await s.of('Crombolo.WorkspaceMerged')).toHaveLength(1)

    const footer = await s.opened('Footer')
    expect((await s.send('DELETE', `${WORKSPACES}/${footer.key}`)).status).toBe(204)
    expect(await s.of('Crombolo.WorkspaceDiscarded')).toEqual([
      expect.objectContaining({
        key: footer.key,
        workspace: expect.objectContaining({ name: 'Footer' }),
      }),
    ])
    expect(await s.of('Crombolo.WorkspaceOpened')).toHaveLength(2)
  }, 30_000)

  test("a person's own workspace raises them too, marked personal; its one-page merges do not", async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    s.h.server.config.workspacesRequired = true
    await s.save(home, { title: 'Sale on' }, 'mine')
    const [own] = await s.of('Crombolo.WorkspaceOpened')
    expect(own?.workspace.personal).toBe(true)
    const published = await s.send(
      'PUT',
      `${V1}/document/${home}/publish`,
      { publishSchedules: [{ culture: null }] },
      s.inside('mine'),
    )
    expect(published.status).toBe(200)
    expect(await s.of('Crombolo.WorkspaceMerged')).toEqual([])
    expect(await s.of('Crombolo.WorkspaceOpened')).toHaveLength(1)
  }, 30_000)

  test("a Shared change to a type's file that conflicts raises it, naming the file (story 509)", async () => {
    const s = await site()
    const url = `${V1}/document-type/${s.typeKey}`
    const described = async (description: string, ws?: string) => {
      const read = (await (await s.send('GET', url, undefined, s.inside(ws))).json()) as object
      const saved = await s.send('PUT', url, { ...read, description }, s.inside(ws))
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    const sale = await s.opened('Spring sale')
    await described('For the sale', sale.key)
    expect(await s.of('Crombolo.WorkspaceConflicted')).toEqual([])

    await described('For every page')
    const raised = await s.of('Crombolo.WorkspaceConflicted')
    expect(raised).toEqual([expect.objectContaining({ key: sale.key })])
    expect(raised[0]?.items).toEqual([
      expect.objectContaining({
        kind: 'file',
        path: expect.stringContaining('contentPage.type.ts'),
      }),
    ])
  }, 30_000)

  test('a Shared write that conflicts raises it once, naming the page, until it is answered', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    await s.save(home, { title: 'Sale on' }, sale.key)
    // A change Shared makes that merges cleanly is no conflict.
    await s.save(home, { name: 'Start' })
    expect(await s.of('Crombolo.WorkspaceConflicted')).toEqual([])

    await s.save(home, { title: 'Hello world' })
    expect(await s.of('Crombolo.WorkspaceConflicted')).toEqual([
      expect.objectContaining({
        key: sale.key,
        items: [{ kind: 'document', key: home, name: 'Home' }],
      }),
    ])
    await s.save(home, { title: 'Hello again' })
    expect(await s.of('Crombolo.WorkspaceConflicted')).toHaveLength(1)

    const answered = await s.send('POST', `${WORKSPACES}/${sale.key}/conflicts`, {
      page: home,
      answers: { 'title||': 'mine' },
    })
    expect(answered.status).toBe(200)
    await s.save(home, { title: 'Once more' })
    expect(await s.of('Crombolo.WorkspaceConflicted')).toHaveLength(2)
  }, 30_000)

  test("Shared's rule against a workspace's raises it once, naming the page, until it is answered (story 464)", async () => {
    const s = await site()
    for (const name of ['Gold', 'Staff'])
      expect((await s.send('POST', `${V1}/member-group`, { name })).status).toBe(201)
    const home = await s.page('Home', 'Welcome')
    const login = await s.page('Login', 'Sign in')
    const rule = (groups: string[]) => ({
      memberUserNames: [],
      memberGroupNames: groups,
      loginDocument: { id: login },
      errorDocument: { id: login },
    })
    const access = `${V1}/document/${home}/public-access`
    // The workspace sets only the page's rule: nothing else of the page is its own.
    const gold = await s.opened('Gold only')
    expect((await s.send('POST', access, rule(['Gold']), s.inside(gold.key))).status).toBe(201)
    expect(await s.of('Crombolo.WorkspaceConflicted')).toEqual([])

    expect((await s.send('POST', access, rule(['Staff']))).status).toBe(201)
    expect(await s.of('Crombolo.WorkspaceConflicted')).toEqual([
      expect.objectContaining({
        key: gold.key,
        items: [{ kind: 'document', key: home, name: 'Home' }],
      }),
    ])
    expect((await s.send('PUT', access, rule(['Staff', 'Gold']))).status).toBe(200)
    expect(await s.of('Crombolo.WorkspaceConflicted')).toHaveLength(1)

    const answered = await s.send('POST', `${WORKSPACES}/${gold.key}/conflicts`, {
      page: home,
      answers: { '@access': 'mine' },
    })
    expect(answered.status, await answered.clone().text()).toBe(200)
    expect((await s.send('DELETE', access)).status).toBe(200)
    expect(await s.of('Crombolo.WorkspaceConflicted')).toHaveLength(2)
  }, 30_000)

  test('the list says which workspaces are in conflict and over how many items (story 407)', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const about = await s.page('About', 'Who we are')
    const sale = await s.opened('Spring sale')
    const quiet = await s.opened('Nothing yet')
    type Listed = { key: string; conflicted: boolean; conflicts: number }
    const listed = async () => {
      const { items } = (await (await s.send('GET', WORKSPACES)).json()) as { items: Listed[] }
      return new Map(
        items.map((w) => [w.key, { conflicted: w.conflicted, conflicts: w.conflicts }]),
      )
    }
    expect((await listed()).get(sale.key)).toEqual({ conflicted: false, conflicts: 0 })

    await s.save(home, { title: 'Sale on' }, sale.key)
    await s.save(about, { title: 'Sale people' }, sale.key)
    await s.save(home, { title: 'Hello world' })
    await s.save(about, { title: 'Hello people' })
    expect((await listed()).get(sale.key)).toEqual({ conflicted: true, conflicts: 2 })
    expect((await listed()).get(quiet.key)).toEqual({ conflicted: false, conflicts: 0 })
    const one = (await (await s.send('GET', `${WORKSPACES}/${sale.key}`)).json()) as Listed
    expect(one).toMatchObject({ conflicted: true, conflicts: 2 })

    const answered = await s.send('POST', `${WORKSPACES}/${sale.key}/conflicts`, {
      page: home,
      answers: { 'title||': 'mine' },
    })
    expect(answered.status).toBe(200)
    expect((await listed()).get(sale.key)).toEqual({ conflicted: true, conflicts: 1 })

    expect((await s.send('DELETE', `${WORKSPACES}/${sale.key}`)).status).toBeLessThan(300)
    expect((await listed()).has(sale.key)).toBe(false)
    expect(await new WorkspaceRepository(s.db).conflictCounts([1, 2, 3, 4])).toEqual(new Map())
  }, 30_000)
})

describe('what a workspace event is posted', () => {
  test('the workspace, who did it, and what the event names', () => {
    const workspace = {
      key: 'w1',
      name: 'Spring sale',
      personal: false,
      owner: 'u1',
      state: 'merged' as const,
    }
    expect(
      webhookPayload(
        {
          alias: 'Crombolo.WorkspaceMerged',
          key: 'w1',
          workspace,
          by: 'tool',
          tool: { id: 'agent-7', name: 'Release bot' },
          change: { key: 'c1', name: 'Spring sale' },
        },
        'minimal',
      ),
    ).toEqual({
      Id: 'w1',
      Workspace: { Key: 'w1', Name: 'Spring sale', Personal: false, Owner: 'u1', State: 'merged' },
      By: 'tool',
      Tool: { Id: 'agent-7', Name: 'Release bot' },
      Change: { Key: 'c1', Name: 'Spring sale' },
    })
    expect(
      webhookPayload(
        {
          alias: 'Crombolo.WorkspaceConflicted',
          key: 'w1',
          workspace: { ...workspace, state: 'open' },
          items: [
            {
              kind: 'file',
              path: 'pages/contentPage.type.ts',
              name: 'pages/contentPage.type.ts',
            },
          ],
        },
        'crombolo',
      ),
    ).toMatchObject({
      By: 'person',
      Items: [
        { Kind: 'file', Path: 'pages/contentPage.type.ts', Name: 'pages/contentPage.type.ts' },
      ],
    })
  })

  test('every event a workspace raises is one a webhook can choose', () => {
    for (const alias of WORKSPACE_EVENT_ALIASES) expect(WEBHOOK_EVENT_ALIASES.has(alias)).toBe(true)
  })
})
