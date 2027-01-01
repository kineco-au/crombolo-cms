/** Story 1311: what a site tells others as a blueprint is published, set beside a page. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  AuditLog,
  ContentEventRepository,
  ContentNotificationRepository,
  ContentTypeRepository,
  WebhookDeliveryRepository,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { WORKSPACES } from './support/workspace-site.ts'

setDefaultTimeout(60_000)

const open: Harness[] = []
const dirs: string[] = []
/** What the site's own handlers heard, and what open back offices were told. */
const heard: string[] = []
const shown: string[] = []
const hears = (alias: string) => async (event: unknown) => {
  heard.push(`${alias} ${(event as { key?: string }).key}`)
}
const ALIASES = ['Crombolo.ContentSaved', 'Crombolo.ContentPublish', 'Crombolo.ContentDelete']
afterEach(async () => {
  heard.length = 0
  shown.length = 0
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true, properties: {} })
`

/** What was said of one item, without its key. */
const about = (said: readonly string[], key: string) =>
  said.filter((one) => one.endsWith(key)).map((one) => one.slice(0, -key.length - 1))

/** A site with a webhook for what happens to pages, and a person told of them. */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'blueprint-announced-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      workspaces: true,
      events: Object.fromEntries(ALIASES.map((alias) => [alias, hears(alias)])),
      secretKey: 'k'.repeat(40),
      applicationUrl: 'https://site.example',
      email: {
        description: 'test',
        provider: 'custom',
        send: async () => ({ ok: true, id: 'x' }),
      },
    },
  })
  open.push(h)
  const broadcast = h.server.events.broadcast.bind(h.server.events)
  h.server.events.broadcast = (target, args) => {
    for (const one of args as Array<{ eventSource?: string; eventType?: string; key?: string }>)
      if (one.key) shown.push(`${one.eventSource} ${one.eventType} ${one.key}`)
    return broadcast(target, args)
  }
  const db = h.server.db
  const type = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (method: string, path: string, body: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
  const ok = async (...asked: Parameters<typeof send>) => {
    const answer = await send(...asked)
    expect(answer.status, `${asked[1]}: ${await answer.clone().text()}`).toBeLessThan(300)
    return answer
  }
  await ok('POST', `${V1}/webhook`, {
    enabled: true,
    contentTypeKeys: [],
    headers: {},
    events: ALIASES,
    url: 'http://127.0.0.1:9/hook',
  })
  const body = (name: string, values: Record<string, unknown> = {}) => ({
    documentType: { id: type },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
    ...values,
  })
  const inWorkspace = async (
    name: string,
    work: (workspace: string) => Promise<unknown>,
    accept: string[] = [],
  ) => {
    const { key } = (await (await ok('POST', WORKSPACES, { name })).json()) as { key: string }
    await work(key)
    await ok('POST', `${WORKSPACES}/${key}/publish`, { accept })
  }
  /** What was sent of one item: the events kept for it, and what was queued from them. */
  const told = async (key: string) => {
    await h.server.jobs.runEvents()
    while ((await h.server.jobs.runWebhooks()).claimed > 0);
    while ((await h.server.backgroundJobs.runDue()) > 0);
    return {
      kept: (await new ContentEventRepository(db).all())
        .filter((event) => event.entityKey === key)
        .map((event) => [event.kind, event.entityType]),
      webhooks: (await new WebhookDeliveryRepository(db).all())
        .filter((delivery) => JSON.stringify(delivery).includes(key))
        .map(
          (delivery) => `${delivery.eventAlias} ${JSON.stringify(delivery.payload ?? delivery)}`,
        ),
      people: (await new ContentNotificationRepository(db).all())
        .filter((row) => row.nodeKey === key)
        .map((row) => row.actionId),
      code: about(heard, key),
    }
  }
  const keyOf = (answer: Response) => answer.headers.get('umb-generated-resource') as string
  return { h, send, ok, body, inWorkspace, told, keyOf }
}
const NOBODY = { kept: [], webhooks: [], people: [], code: [] }

describe(`a blueprint published (${dialectUnderTest})`, () => {
  test('nobody is told of it as of a page: made, renamed and deleted', async () => {
    aboutMain('1119')
    const { h, send, ok, body, inWorkspace, told, keyOf } = await site()
    let page = ''
    let blueprint = ''
    await inWorkspace('Spring', async (where) => {
      page = keyOf(await ok('POST', `${V1}/document`, body('Home'), where))
      blueprint = keyOf(await ok('POST', `${V1}/document-blueprint`, body('Landing'), where))
    })
    const first = await told(page)
    expect(first.webhooks.join()).toContain('Crombolo.ContentPublish')
    expect(first.code).toContain('Crombolo.ContentPublish')
    const made = await told(blueprint)

    const editor = await signInAsGroup(h, 'editor')
    open.push(editor)
    const asks = async (key: string) =>
      (
        await editor.put(`${V1}/document/${key}/notifications`, {
          subscribedActionIds: ['Umb.Document.Update', 'Umb.Document.Publish'],
        })
      ).status
    expect(await asks(page)).toBe(200)
    const asked = await asks(blueprint)
    await inWorkspace('Summer', async (where) => {
      await ok('PUT', `${V1}/document/${page}`, body('House'), where)
      await ok('PUT', `${V1}/document-blueprint/${blueprint}`, body('Landing page'), where)
    })
    expect((await told(page)).people).not.toEqual([])
    const renamed = await told(blueprint)
    await inWorkspace(
      'Autumn',
      (where) => ok('DELETE', `${V1}/document-blueprint/${blueprint}`, undefined, where),
      ['page-deleted'],
    )
    const gone = await told(blueprint)
    const main = await send('POST', `${V1}/document-blueprint`, body('Straight in'))
    const straight = main.ok ? await told(keyOf(main)) : main.status
    expect({ made, asked, renamed, gone, straight }).toEqual({
      made: NOBODY,
      asked: 404,
      renamed: NOBODY,
      gone: NOBODY,
      straight: main.ok ? NOBODY : 409,
    })
    const entries = await new AuditLog(h.server.db).page({}, { limit: 100 })
    const its = entries.items.filter((entry) => entry.entityKey === blueprint)
    expect(new Set(its.map((entry) => entry.entityType))).toEqual(new Set(['DocumentBlueprint']))
  })

  test('an open back office is told of it as a blueprint, and of a page as a page', async () => {
    aboutMain('1119')
    const { ok, body, inWorkspace, keyOf } = await site()
    let page = ''
    let blueprint = ''
    const since = async (...asked: Parameters<typeof inWorkspace>) => {
      let from = 0
      const [name, work, accept] = asked
      const worked = async (where: string) => {
        await work(where)
        from = shown.length
      }
      await inWorkspace(name, worked, accept)
      return shown.slice(from)
    }
    const made = await since('Spring', async (where) => {
      page = keyOf(await ok('POST', `${V1}/document`, body('Home'), where))
      blueprint = keyOf(await ok('POST', `${V1}/document-blueprint`, body('Landing'), where))
    })
    const renamed = await since('Summer', (where) =>
      ok('PUT', `${V1}/document-blueprint/${blueprint}`, body('Landing page'), where),
    )
    const gone = await since(
      'Autumn',
      (where) => ok('DELETE', `${V1}/document-blueprint/${blueprint}`, undefined, where),
      ['page-deleted'],
    )
    expect(about(made, page)).toContain('Umbraco:CMS:Document Created')
    expect({
      made: about(made, blueprint),
      renamed: about(renamed, blueprint),
      gone: about(gone, blueprint),
    }).toEqual({
      made: ['Umbraco:CMS:DocumentBlueprint Created'],
      renamed: ['Umbraco:CMS:DocumentBlueprint Updated'],
      gone: ['Umbraco:CMS:DocumentBlueprint Deleted'],
    })
  })
})
