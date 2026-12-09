/**
 * Story 044: webhooks kept with the site's files or in this environment, raised
 * by changes, delivered by a background job with retries, every attempt logged,
 * delivered once across a cluster — and a bundle's handlers on the same queue.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  bundleEventProblems,
  MASKED,
  openSecret,
  readWebhookFile,
  type ServerBundle,
  sealSecret,
  subscribersFor,
  usableSecretKey,
  type WebhookDefinition,
  webhookKeyFor,
  webhookProblems,
  webhookStoreView,
} from '@crombolo/server'
import { siteDeclaring } from './support/bundles.ts'
import {
  createPage,
  type TreeSite,
  treeOps,
  treeSite,
  writeTreeSchema,
} from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const KEY = 'a-secret-key-that-is-long-enough-to-use-0123'

const sites: TreeSite[] = []
const dirs: string[] = []
const listeners: Array<{ stop(force?: boolean): void }> = []
afterEach(async () => {
  while (sites.length > 0) await sites.pop()?.close()
  while (listeners.length > 0) listeners.pop()?.stop(true)
  delete Bun.env.WEBHOOK_TEST_TOKEN
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const definition = (over: Partial<WebhookDefinition> = {}): WebhookDefinition => ({
  key: '5d3c1a2b-0044-4c1a-9e7d-3a5b8c2d4e44',
  name: 'Search index',
  description: null,
  url: 'https://search.example/hook',
  enabled: true,
  events: ['Crombolo.ContentPublish'],
  contentTypeKeys: [],
  headers: {},
  ...over,
})

describe('the rules a webhook is held to', () => {
  test('a good one has no problems, in either store', () => {
    expect(webhookProblems(definition(), 'files')).toEqual([])
    expect(
      webhookProblems(definition({ headers: { Authorization: 'Bearer x' } }), 'database'),
    ).toEqual([])
  })

  test('the URL, the events and the headers are each named when wrong', () => {
    expect(
      webhookProblems(
        definition({
          url: 'ftp://nope',
          events: ['Umbraco.Nothing'],
          headers: { 'Webhook-Event': 'x', 'bad name': 'y' },
        }),
        'database',
      ),
    ).toEqual([
      'The URL must be a web address starting http:// or https://.',
      '"Umbraco.Nothing" is not an event this site raises.',
      'The header "Webhook-Event" is set on every delivery, so it cannot be set here.',
      '"bad name" is not a header name.',
    ])
  })

  test("a typed-in header value cannot go in the site's files; an env reference can", () => {
    expect(
      webhookProblems(definition({ headers: { Authorization: 'Bearer x' } }), 'files'),
    ).toEqual([
      'The header "Authorization" would put its value in the site\'s files. Give it as env:NAME and set NAME on the server.',
    ])
    expect(
      webhookProblems(definition({ headers: { Authorization: 'env:TOKEN' } }), 'files'),
    ).toEqual([])
  })
})

/** A webhook's file, `schema/webhooks/<alias>.ts`, as the site holds it. */
const webhookTs = (
  alias: string,
  fields: { url: string; events?: string[]; headers?: Record<string, string>; payload?: string },
  extra = '',
) => {
  const lines = [
    `  url: ${JSON.stringify(fields.url)},`,
    `  events: ${JSON.stringify(fields.events ?? ['Crombolo.ContentPublish'])},`,
    ...(fields.headers ? [`  headers: ${JSON.stringify(fields.headers)},`] : []),
    ...(fields.payload ? [`  payload: ${JSON.stringify(fields.payload)},`] : []),
  ]
  return `import { webhook } from '@crombolo/crombolo/schema'\n${extra}\nexport const ${alias} = webhook({\n${lines.join('\n')}\n})\n`
}

/** One webhook file, read as the server reads `schema/webhooks/`. */
const readOne = (name: string, text: string, files: Record<string, string> = {}) => {
  const root = mkdtempSync(join(process.cwd(), 'output', 'webhook-file-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...files, [`schema/webhooks/${name}`]: text })
  return readWebhookFile(join(root, 'schema', 'webhooks'), name)
}

describe('a webhook as a file', () => {
  test('a file names itself by alias, derives its key, and names content types by alias', () => {
    const parsed = readOne(
      'searchIndex.ts',
      `import { webhook } from '@crombolo/crombolo/schema'
import { article } from '../../components/content-types/article.type.ts'

export const searchIndex = webhook({
  url: 'https://search.example/hook',
  events: ['Crombolo.ContentPublish'],
  contentTypes: [article],
})
`,
      {
        'components/content-types/article.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const article = pageType({ name: 'Article' })
`,
      },
    )
    expect(parsed.problems).toEqual([])
    expect(parsed.webhook).toMatchObject({
      alias: 'searchIndex',
      key: webhookKeyFor('searchIndex'),
      contentTypeKeys: ['article'],
    })
  })

  test('an unknown setting is refused, with the file named', () => {
    const parsed = readOne(
      'w.ts',
      webhookTs('w', { url: 'https://search.example/hook' }).replace(
        'events:',
        'colour2: 1,\n  events:',
      ),
    )
    expect(parsed.webhook).toBeUndefined()
    expect(
      parsed.problems.some((p) => p.includes('schema/webhooks/w.ts') && p.includes('colour2')),
    ).toBe(true)
  })
})

describe('sealing secrets', () => {
  test('opens with its key, and not with another', () => {
    const sealed = sealSecret('Bearer hunter2', KEY)
    expect(sealed).not.toContain('hunter2')
    expect(openSecret(sealed, KEY)).toBe('Bearer hunter2')
    expect(() => openSecret(sealed, `${KEY}-other`)).toThrow()
  })

  test('a key shorter than 32 characters is not used', () => {
    expect(usableSecretKey('short')).toBeUndefined()
    expect(usableSecretKey(KEY)).toBe(KEY)
  })
})

describe('who hears about an event', () => {
  const event = { alias: 'Crombolo.ContentPublish', key: 'k' }
  const page = 'type-page'

  test('enabled webhooks naming the event, of the item’s type or of any; then bundles', () => {
    const webhooks = [
      definition({ key: 'all' }),
      definition({ key: 'pages', contentTypeKeys: [page] }),
      definition({ key: 'other-type', contentTypeKeys: ['type-other'] }),
      definition({ key: 'off', enabled: false }),
      definition({ key: 'unpublish-only', events: ['Crombolo.ContentUnpublish'] }),
    ]
    const bundles = [
      { id: 'acme', events: { 'Crombolo.ContentPublish': () => ({ ok: true as const }) } },
    ]
    expect(subscribersFor(event, page, webhooks, bundles)).toEqual(['all', 'pages', 'bundle:acme'])
  })

  test('an item whose type cannot be read is not filtered out', () => {
    expect(
      subscribersFor(event, undefined, [definition({ key: 'pages', contentTypeKeys: [page] })], []),
    ).toEqual(['pages'])
  })

  test('a bundle handling an event that does not exist is refused at boot', () => {
    expect(
      bundleEventProblems([{ id: 'acme', events: { 'Umbraco.Nope': () => ({ ok: true }) } }]),
    ).toEqual(['The bundle "acme": "Umbraco.Nope" is not an event this site raises.'])
  })

  test('the panel says why a store is unavailable', () => {
    expect(webhookStoreView('files', { files: true, database: false })).toEqual({
      store: 'files',
      available: { files: true, database: false },
      unavailable: {
        files: null,
        database: 'Keeping it in this environment needs CROMBOLO_SECRET_KEY set on the server.',
      },
    })
  })
})

/** A receiver that records what it is sent and answers with the next status in line. */
function receiver(statuses: number[] = []) {
  const received: Array<{ headers: Record<string, string>; body: unknown }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      received.push({
        headers: Object.fromEntries(request.headers),
        body: await request.json(),
      })
      return new Response('thanks', { status: statuses.shift() ?? 200 })
    },
  })
  listeners.push(server)
  return { url: `${server.url}hook`, received }
}

/** Deliveries go to a receiver on this machine, so a site allows that unless a test says not. */
const LOCAL = { headerVariables: ['WEBHOOK_TEST_TOKEN', 'TOKEN'] }

async function site(config: Record<string, unknown> = {}) {
  const s = await treeSite({
    config: { secretKey: KEY, webhooks: LOCAL, allowPrivateAddresses: true, ...config },
  })
  sites.push(s)
  return s
}

const create = (s: TreeSite, body: Record<string, unknown>) =>
  s.h.post(`${V1}/webhook`, {
    enabled: true,
    contentTypeKeys: [],
    headers: {},
    events: ['Crombolo.ContentPublish'],
    ...body,
  })

describe('webhooks through the API', () => {
  test('are created, listed, read, edited and deleted; a typed-in secret never comes back', async () => {
    const s = await site()
    const created = await create(s, {
      name: 'Search',
      url: 'https://search.example/hook',
      headers: { Authorization: 'Bearer hunter2', 'X-Env': 'env:WEBHOOK_TEST_TOKEN' },
    })
    expect(created.status).toBe(201)
    const id = created.headers.get('umb-generated-resource') as string

    const read = await s.h.json<{
      headers: Record<string, string>
      events: Array<{ alias: string; eventName: string; eventType: string }>
    }>(`${V1}/webhook/${id}`)
    expect(read.headers).toEqual({ Authorization: MASKED, 'X-Env': 'env:WEBHOOK_TEST_TOKEN' })
    expect(read.events).toEqual([
      { alias: 'Crombolo.ContentPublish', eventName: 'Content Published', eventType: 'Content' },
    ])
    expect(JSON.stringify(await s.h.json(`${V1}/webhook?skip=0&take=10`))).not.toContain('hunter2')
    const rows = await s.h.server.db.query<{ headers: string }>('SELECT headers FROM webhook')
    expect(rows[0]?.headers).not.toContain('hunter2')

    // Sending the mask back keeps the secret; the rest changes.
    expect(
      (
        await s.h.put(`${V1}/webhook/${id}`, {
          ...read,
          events: ['Crombolo.ContentPublish', 'Crombolo.ContentUnpublish'],
          contentTypeKeys: [],
          enabled: true,
        })
      ).status,
    ).toBe(200)
    expect((await s.h.json<{ events: unknown[] }>(`${V1}/webhook/${id}`)).events).toHaveLength(2)

    const items = await s.h.json<Array<{ name: string; events: string }>>(
      `${V1}/item/webhook?id=${id}`,
    )
    expect(items[0]).toMatchObject({
      name: 'Search',
      events: 'Content Published, Content Unpublished',
    })

    expect((await s.h.del(`${V1}/webhook/${id}`)).status).toBe(200)
    expect((await s.h.call(`${V1}/webhook/${id}`)).status).toBe(404)
  })

  test('an invalid one is refused with what is wrong', async () => {
    const s = await site()
    const refused = await create(s, { url: 'nope', events: [] })
    expect(refused.status).toBe(400)
    const problem = (await refused.json()) as { detail: string }
    expect(problem.detail).toContain('The URL must be a web address')
    expect(problem.detail).toContain('Choose at least one event.')
  })

  test('the events it may name are listed', async () => {
    const s = await site()
    const events = await s.h.json<{ total: number; items: Array<{ alias: string }> }>(
      `${V1}/webhook/events?skip=0&take=100`,
    )
    expect(events.items.map((e) => e.alias)).toContain('Crombolo.ContentPublish')
    expect(events.total).toBe(events.items.length)
  })
})

describe('delivery', () => {
  test('a publish is delivered after the request, with the headers, the payload and a log entry', async () => {
    Bun.env.WEBHOOK_TEST_TOKEN = 'from-the-environment'
    const remote = receiver()
    const s = await site()
    const id = (
      await create(s, {
        url: remote.url,
        headers: { Authorization: 'Bearer hunter2', 'X-Env': 'env:WEBHOOK_TEST_TOKEN' },
      })
    ).headers.get('umb-generated-resource') as string
    const page = await createPage(s, 'Home')
    expect((await treeOps(s).publish(page)).status).toBe(200)
    // Nothing has been sent yet: delivery is the job's, not the request's.
    expect(remote.received).toEqual([])
    await Bun.sleep(20)
    expect(await s.h.server.jobs.runWebhooks()).toEqual({
      claimed: 1,
      done: 1,
      retrying: 0,
      failed: 0,
    })
    expect(remote.received).toHaveLength(1)
    const [delivered] = remote.received
    expect(delivered?.body).toEqual({ Id: page })
    expect(delivered?.headers).toMatchObject({
      'content-type': 'application/json',
      'webhook-event': 'Crombolo.ContentPublish',
      'webhook-retry-count': '0',
      'webhook-id': id,
      authorization: 'Bearer hunter2',
      'x-env': 'from-the-environment',
    })
    expect(delivered?.headers['umb-webhook-event']).toBeUndefined()

    const logs = await s.h.json<{
      total: number
      items: Array<{
        statusCode: string
        isSuccessStatusCode: boolean
        requestHeaders: string
        responseBody: string
        webhookKey: string
      }>
    }>(`${V1}/webhook/${id}/logs?skip=0&take=10`)
    expect(logs.total).toBe(1)
    expect(logs.items[0]).toMatchObject({
      statusCode: '200',
      isSuccessStatusCode: true,
      responseBody: 'thanks',
      webhookKey: id,
    })
    expect(logs.items[0]?.requestHeaders).not.toContain('hunter2')
    expect(logs.items[0]?.requestHeaders).not.toContain('from-the-environment')
    expect((await s.h.json<{ total: number }>(`${V1}/webhook/logs?skip=0&take=10`)).total).toBe(1)
  })

  test('a receiver at fault is retried on the back-off; one that refuses is not', async () => {
    const flaky = receiver([503, 200])
    const s = await site()
    await create(s, { url: flaky.url })
    const page = await createPage(s, 'Home')
    await treeOps(s).publish(page)
    await Bun.sleep(20)
    expect((await s.h.server.jobs.runWebhooks()).retrying).toBe(1)
    expect((await s.h.server.jobs.runWebhooks()).claimed).toBe(0)
    expect((await s.h.server.jobs.runWebhooks(new Date(Date.now() + 2 * 60_000))).done).toBe(1)
    expect(flaky.received.map((r) => r.headers['webhook-retry-count'])).toEqual(['0', '1'])

    const refusing = receiver([422])
    const other = await site()
    await create(other, { url: refusing.url })
    await treeOps(other).publish(await createPage(other, 'Home'))
    await Bun.sleep(20)
    expect((await other.h.server.jobs.runWebhooks()).failed).toBe(1)
  })

  test('a webhook for another content type hears nothing', async () => {
    const remote = receiver()
    const s = await site()
    await create(s, { url: remote.url, contentTypeKeys: [crypto.randomUUID()] })
    await treeOps(s).publish(await createPage(s, 'Home'))
    await Bun.sleep(20)
    expect((await s.h.server.jobs.runWebhooks()).claimed).toBe(0)
  })

  test('a scheduled publish raises the same event as one by hand', async () => {
    const remote = receiver()
    const s = await site()
    await create(s, { url: remote.url })
    const page = await createPage(s, 'Home')
    await s.h.put(`${V1}/document/${page}/publish`, {
      publishSchedules: [
        { culture: null, schedule: { publishTime: new Date(Date.now() + 60_000).toISOString() } },
      ],
    })
    await s.h.server.jobs.runScheduledPublishing(new Date(Date.now() + 2 * 60_000))
    await s.h.server.jobs.runWebhooks()
    expect(remote.received.map((r) => r.body)).toEqual([{ Id: page }])
  })
})

describe("Crombolo's payload (story 208)", () => {
  test('a file may ask for it, the database may not hold it, and it reads back', () => {
    const asked = { url: 'https://search.example/hook', payload: 'crombolo' }
    expect(readOne('x.ts', webhookTs('x', asked)).webhook?.payload).toBe('crombolo')
    expect(readOne('x.ts', webhookTs('x', { ...asked, payload: 'full' })).problems).toEqual([
      'schema/webhooks/x.ts: webhook.payload must be "minimal" or "crombolo"',
    ])
    expect(webhookProblems(definition({ payload: 'crombolo' }), 'database')).toEqual([
      "This webhook sends Crombolo's payload, which is set in its file, so it stays with the site's files.",
    ])
  })

  test('carries the content type and the ancestors, nearest first, as they were at the change', async () => {
    const remote = receiver()
    const s = await site()
    const dir = join(s.h.server.config.schemaDir, 'webhooks')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'next.ts'),
      webhookTs('next', {
        url: remote.url,
        events: [
          'Crombolo.ContentPublish',
          'Crombolo.ContentUnpublish',
          'Crombolo.ContentMovedToRecycleBin',
        ],
        payload: 'crombolo',
      }),
    )
    const home = await createPage(s, 'Home')
    const section = await createPage(s, 'Section', home)
    const page = await createPage(s, 'Page', section)
    const ops = treeOps(s)
    for (const key of [home, section, page]) expect((await ops.publish(key)).status).toBe(200)
    await s.h.server.jobs.runWebhooks()
    const published = remote.received.at(-1)?.body as Record<string, unknown>
    expect(published).toEqual({
      Id: page,
      ContentType: expect.any(String),
      Ancestors: [section, home],
    })
    expect(remote.received[0]?.body).toMatchObject({ Id: home, Ancestors: [] })

    expect((await ops.unpublish(page)).status).toBe(200)
    expect((await ops.trash(page)).status).toBe(200)
    await s.h.server.jobs.runWebhooks()
    const later = remote.received.slice(3).map((r) => r.body as Record<string, unknown>)
    expect(later.length).toBeGreaterThanOrEqual(2)
    for (const body of later) expect(body).toMatchObject({ Id: page, Ancestors: [section, home] })
  })
})

describe('where a webhook is kept', () => {
  const store = (_s: TreeSite, id: string) => `${BACKOFFICE}/crombolo/api/webhooks/${id}/store`

  test('without a secret key a new webhook goes to the files, and may not hold a typed-in secret', async () => {
    const s = await site({ secretKey: undefined })
    const refused = await create(s, {
      url: 'https://x.example/',
      headers: { Authorization: 'Bearer x' },
    })
    expect(refused.status).toBe(400)
    const created = await create(s, {
      url: 'https://x.example/',
      headers: { Authorization: 'env:TOKEN' },
    })
    expect(created.status).toBe(201)
    const id = created.headers.get('umb-generated-resource') as string
    // One file, named for the alias the webhook was given (story 161).
    const files = readdirSync(join(s.root, 'schema', 'webhooks'))
    expect(files).toEqual([`webhook${id.replaceAll('-', '').slice(0, 8)}.ts`])
    const file = join(s.root, 'schema', 'webhooks', files[0] as string)
    expect(readFileSync(file, 'utf8')).toContain("Authorization: 'env:TOKEN'")
    const view = await s.h.json<{ store: string; available: { database: boolean } }>(store(s, id))
    expect(view).toMatchObject({ store: 'files', available: { database: false } })
    expect((await s.h.put(store(s, id), { store: 'database' })).status).toBe(400)
  })

  test('with a key it starts in the environment, and moves to the files once it holds no typed-in secret', async () => {
    const s = await site()
    const id = (
      await create(s, { url: 'https://x.example/', headers: { Authorization: 'Bearer x' } })
    ).headers.get('umb-generated-resource') as string
    expect((await s.h.json<{ store: string }>(store(s, id))).store).toBe('database')
    const blocked = await s.h.put(store(s, id), { store: 'files' })
    expect(blocked.status).toBe(400)
    expect(((await blocked.json()) as { problems: string[] }).problems[0]).toContain('env:NAME')

    await s.h.put(`${V1}/webhook/${id}`, {
      url: 'https://x.example/',
      events: ['Crombolo.ContentPublish'],
      enabled: true,
      contentTypeKeys: [],
      headers: { Authorization: 'env:TOKEN' },
    })
    expect((await s.h.put(store(s, id), { store: 'files' })).status).toBe(200)
    expect(readdirSync(join(s.root, 'schema', 'webhooks'))).toHaveLength(1)
    expect(await s.h.server.db.query('SELECT key FROM webhook')).toEqual([])
    expect((await s.h.json<{ store: string }>(store(s, id))).store).toBe('files')
  })

  test('on a locked site one in the files is a change’s: moved, edited, given workflows or deleted, it is refused; one in the database is the site’s (story 555)', async () => {
    const s = await site()
    const made = async () =>
      (await create(s, { url: 'https://x.example/' })).headers.get(
        'umb-generated-resource',
      ) as string
    const filed = await made()
    expect((await s.h.put(store(s, filed), { store: 'files' })).status).toBe(200)
    const own = await made()
    Object.assign(s.h.server.config, {
      contentEditing: 'locked',
      contentEditedAt: 'https://edit.example.test/crombolo',
    })
    const words = 'This site takes its content by change'
    const where = "This site's content is edited at https://edit.example.test/crombolo."
    const refused = async (response: Response, name: string) => {
      expect(response.status, name).toBe(409)
      const said = JSON.stringify(await response.json())
      expect(said, name).toContain(words)
      expect(said, name).toContain(where)
    }
    const edit = (id: string) =>
      s.h.put(`${V1}/webhook/${id}`, {
        url: 'https://y.example/',
        events: ['Crombolo.ContentPublish'],
        enabled: true,
        contentTypeKeys: [],
        headers: {},
      })
    const view = await s.h.json<{ available: { files: boolean }; unavailable: { files: string } }>(
      store(s, filed),
    )
    expect(view).toMatchObject({ available: { files: false }, unavailable: { files: words } })
    await refused(await s.h.put(store(s, filed), { store: 'database' }), 'to the database')
    await refused(await edit(filed), 'edited')
    await refused(
      await s.h.put(`${BACKOFFICE}/crombolo/api/webhooks/${filed}/workflows`, { workflows: [] }),
      'workflows',
    )
    await refused(await s.h.call(`${V1}/webhook/${filed}`, { method: 'DELETE' }), 'deleted')
    expect(readdirSync(join(s.root, 'schema', 'webhooks'))).toHaveLength(1)
    await refused(await s.h.put(store(s, own), { store: 'files' }), 'to the files')

    expect((await edit(own)).status).toBe(200)
    expect((await s.h.call(`${V1}/webhook/${own}`, { method: 'DELETE' })).status).toBe(200)
  })

  test('a node that can write neither refuses to add one, and says what to set', async () => {
    const s = await site({ secretKey: undefined, schemaWritable: false })
    const refused = await create(s, { url: 'https://x.example/' })
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { title: string }).title).toContain('CROMBOLO_SECRET_KEY')
  })
})

describe('a bundle handles the events', () => {
  test('its handler runs from the queue, once, with the payload; a failure is retried', async () => {
    const calls: Array<{ event: string; payload: unknown; attempt: number }> = []
    const bundle: ServerBundle = {
      id: 'acme-hooks',
      section: 'settings',
      capabilities: [],
      routes: [],
      events: {
        'Crombolo.ContentPublish': ({ event, payload, attempt }) => {
          calls.push({ event, payload, attempt })
          return attempt === 1 ? { ok: false, error: 'not yet', retry: true } : { ok: true }
        },
      },
    }
    const root = writeTreeSchema(
      siteDeclaring('webhook-bundle', {
        '@acme/hooks': {
          json: {
            crombolo: {
              id: 'acme-hooks',
              server: 'hooks',
              permissions: { 'events.content': 'Is told when a page is published' },
            },
          },
        },
      }),
    )
    const s = await treeSite({ root, config: { siteDir: root, bundles: [bundle] } })
    sites.push(s)
    const page = await createPage(s, 'Home')
    await treeOps(s).publish(page)
    await Bun.sleep(20)
    expect(calls).toEqual([])
    expect((await s.h.server.jobs.runWebhooks()).retrying).toBe(1)
    expect((await s.h.server.jobs.runWebhooks(new Date(Date.now() + 2 * 60_000))).done).toBe(1)
    expect(calls).toEqual([
      { event: 'Crombolo.ContentPublish', payload: { Id: page }, attempt: 1 },
      { event: 'Crombolo.ContentPublish', payload: { Id: page }, attempt: 2 },
    ])
    const logs = await s.h.json<{ items: Array<{ url: string; isSuccessStatusCode: boolean }> }>(
      `${V1}/webhook/logs?skip=0&take=10`,
    )
    expect(logs.items.map((l) => [l.url, l.isSuccessStatusCode])).toEqual([
      ['bundle:acme-hooks', true],
      ['bundle:acme-hooks', false],
    ])
  })

  test('its fetch goes to no address the site does not send to (story 301)', async () => {
    let refusal = ''
    const bundle: ServerBundle = {
      id: 'acme-hooks',
      section: 'settings',
      capabilities: [],
      routes: [],
      events: {
        'Crombolo.ContentPublish': async ({ fetch }) => {
          await fetch('https://169.254.169.254/latest/meta-data').catch((error: Error) => {
            refusal = error.message
          })
          return { ok: true }
        },
      },
    }
    const root = writeTreeSchema(
      siteDeclaring('webhook-bundle', {
        '@acme/hooks': {
          json: {
            // Its origins let the address through, and the address rule still refuses it (story 301).
            crombolo: {
              id: 'acme-hooks',
              server: 'hooks',
              permissions: {
                'events.content': 'Is told when a page is published',
                'http.outbound': {
                  reason: 'Tells the cloud',
                  origins: ['https://169.254.169.254'],
                },
              },
            },
          },
        },
      }),
    )
    const s = await treeSite({
      root,
      config: { siteDir: root, bundles: [bundle], allowPrivateAddresses: false },
    })
    sites.push(s)
    await treeOps(s).publish(await createPage(s, 'Home'))
    await Bun.sleep(20)
    await s.h.server.jobs.runWebhooks()
    expect(refusal).toContain('a link-local address')
  })
})

test.skipIf(dialectUnderTest !== 'postgres')(
  'two nodes draining the queue at once deliver each event once',
  async () => {
    const remote = receiver()
    const a = await site({ nodeId: 'node-a' })
    const b = await treeSite({
      root: a.root,
      keepDatabase: true,
      config: { secretKey: KEY, nodeId: 'node-b' },
    })
    sites.push(b)
    await create(a, { url: remote.url })
    for (const name of ['One', 'Two', 'Three']) await treeOps(a).publish(await createPage(a, name))
    await Bun.sleep(50)
    const [first, second] = await Promise.all([
      a.h.server.jobs.runWebhooks(),
      b.h.server.jobs.runWebhooks(),
    ])
    expect((first?.done ?? 0) + (second?.done ?? 0)).toBe(3)
    expect(remote.received).toHaveLength(3)
  },
)

describe('what a webhook may reach (story 301)', () => {
  /** A webhook written straight to the site's files, as a deploy or an older version left it. */
  const filed = (s: TreeSite, over: { url: string; headers?: Record<string, string> }) => {
    const dir = join(s.h.server.config.schemaDir, 'webhooks')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'filed.ts'), webhookTs('filed', over))
  }

  const publishOnce = async (s: TreeSite) => {
    await treeOps(s).publish(await createPage(s, 'Home'))
    await Bun.sleep(20)
    return s.h.server.jobs.runWebhooks()
  }

  const lastLog = async (s: TreeSite) => {
    const logs = await s.h.json<{ items: Array<{ responseBody: string }> }>(
      `${V1}/webhook/logs?skip=0&take=10`,
    )
    return logs.items[0]?.responseBody ?? ''
  }

  test('a header may not send the server\u2019s own secrets; a listed or CROMBOLO_WEBHOOK_ name it may', async () => {
    const s = await site()
    for (const variable of ['DATABASE_PASSWORD', 'CROMBOLO_SECRET_KEY']) {
      const refused = await create(s, {
        url: 'https://search.example/hook',
        headers: { 'X-Token': `env:${variable}` },
      })
      expect(refused.status).toBe(400)
      expect(((await refused.json()) as { detail: string }).detail).toContain(
        `names ${variable}, which a webhook may not send`,
      )
    }
    for (const variable of ['WEBHOOK_TEST_TOKEN', 'CROMBOLO_WEBHOOK_PARTNER'])
      expect(
        (
          await create(s, {
            url: 'https://search.example/hook',
            headers: { 'X-Token': `env:${variable}` },
          })
        ).status,
      ).toBe(201)
  })

  test('a stored webhook naming one sends nothing, says why, and is not retried', async () => {
    Bun.env.DATABASE_PASSWORD_FOR_TEST = 'hunter2'
    const remote = receiver()
    const s = await site()
    filed(s, { url: remote.url, headers: { 'X-Token': 'env:DATABASE_PASSWORD_FOR_TEST' } })
    expect((await publishOnce(s)).failed).toBe(1)
    expect(remote.received).toEqual([])
    expect(await lastLog(s)).toContain('which a webhook may not send')
    delete Bun.env.DATABASE_PASSWORD_FOR_TEST
  })

  test('an address on this machine or its network is refused when saved', async () => {
    const s = await site({ allowPrivateAddresses: false })
    for (const url of [
      'http://127.0.0.1:8080/hook',
      'http://10.0.0.1/hook',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/hook',
      'http://[::ffff:10.0.0.1]/hook',
    ]) {
      const refused = await create(s, { url })
      expect(refused.status, url).toBe(400)
      expect(((await refused.json()) as { detail: string }).detail).toContain(
        'which this site does not send to',
      )
    }
  })

  test('a delivery to one is refused without connecting, and not retried; the config may allow it', async () => {
    const remote = receiver()
    const s = await site({ allowPrivateAddresses: false })
    filed(s, { url: remote.url })
    expect((await publishOnce(s)).failed).toBe(1)
    expect(remote.received).toEqual([])
    expect(await lastLog(s)).toContain('a loopback address')

    const allowed = await site()
    filed(allowed, { url: remote.url })
    expect((await publishOnce(allowed)).done).toBe(1)
    expect(remote.received).toHaveLength(1)
  })

  test('the log keeps the status, the content type and 1 KB of a text answer, no other header', async () => {
    const server = Bun.serve({
      port: 0,
      fetch: (request) =>
        new URL(request.url).pathname === '/binary'
          ? new Response(new Uint8Array(4096), {
              status: 400,
              headers: { 'content-type': 'image/png' },
            })
          : new Response('x'.repeat(5000), {
              status: 400,
              headers: { 'content-type': 'text/html', 'set-cookie': 'session=secret' },
            }),
    })
    listeners.push(server)
    const s = await site()
    filed(s, { url: `${server.url}text` })
    await publishOnce(s)
    const logs = await s.h.json<{
      items: Array<{ statusCode: string; responseHeaders: string; responseBody: string }>
    }>(`${V1}/webhook/logs?skip=0&take=10`)
    const [text] = logs.items
    expect(text?.statusCode).toBe('400')
    expect(text?.responseBody).toHaveLength(1024)
    expect(text?.responseHeaders).toContain('text/html')
    expect(text?.responseHeaders).not.toContain('session=secret')

    const other = await site()
    filed(other, { url: `${server.url}binary` })
    await publishOnce(other)
    expect(await lastLog(other)).toBe('(a binary answer, not kept)')
  })
})
