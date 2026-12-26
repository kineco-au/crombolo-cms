/**
 * Story 298: site code writes pages through `site().content`, as the API user the
 * config's `content.actAs` names, and handles content events from `events`, each
 * run as a site job.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { route } from '@crombolo/common'
import type { Result } from '@crombolo/core'
import {
  AuditLog,
  DbDate,
  defineSiteTables,
  JobRepository,
  type TablesDatabase,
  UserRepository,
} from '@crombolo/data'
import type { SiteContentEvent, SiteServices } from '@crombolo/render'
import { componentRoutes } from './support/component-routes.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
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

const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

const LISTING = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const listing = pageType({
  name: 'Listing',
  allowAtRoot: true,
  get allowChildren() {
    return [listing]
  },
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true },
    price: { type: textstring, name: 'Price' },
  },
})
`

const NOTICE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const notice = pageType({
  name: 'Notice',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

const tables = defineSiteTables([
  {
    name: 'listing-index',
    release: '1.0.0',
    up: (s) => s.createTable('listing_index', { key: s.text().primaryKey(), title: s.text() }),
  },
])
type Tables = TablesDatabase<typeof tables>

type Written = Result<{ key: string }, 400 | 403 | 404 | 422>
const answer = (result: Written) =>
  result.isOk()
    ? Response.json({ ok: true, key: result.value.key })
    : Response.json(
        { ok: false, status: result.status, message: result.message, errors: result.errors },
        { status: result.status },
      )

/** A site whose code creates, publishes and indexes listings. */
async function site(
  options: { actAs?: boolean; events?: Record<string, unknown>; workflow?: boolean } = {},
) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-content-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/listing.type.ts': LISTING,
    'components/content-types/notice.type.ts': NOTICE,
    'components/content-types/listing.tsx':
      'export default function Listing({ model }) { return <h1>{model.name}</h1> }\n',
  })
  if (options.workflow)
    writeFiles(root, {
      'components/workflows/gated.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { listing } from '../../components/content-types/listing.type.ts'

export const gated = workflow({
  name: 'Gated',
  appliesTo: { branches: [], contentTypes: [listing] },
  publishersMaySkip: false,
  stages: [{ alias: 'review', approvers: ['admin'] }],
})
`,
    })
  // Story 644: the action is a module under components/actions/, as a site keeps it.
  writeFiles(root, {
    'components/actions/listings.ts': `export async function publish(form, { site }) {
  const result = await site().content.publish(String(form.get('key')))
  return result.isOk()
    ? Response.json({ ok: true, key: result.value.key })
    : Response.json(
        { ok: false, status: result.status, message: result.message, errors: result.errors },
        { status: result.status },
      )
}
`,
  })
  const routes = [
    route('/listings', {
      async POST(request, { site }) {
        const body = (await request.json()) as { name: string; values: Record<string, unknown> }
        return answer(
          await (site() as SiteServices).content.create({
            parent: null,
            contentType: 'listing',
            name: body.name,
            values: body.values,
          }),
        )
      },
    }),
    route('/notices', {
      async POST(request, { site }) {
        const { key, culture, name } = (await request.json()) as Record<string, string>
        const content = (site() as SiteServices).content
        const values = { title: name }
        return answer(
          key
            ? await content.update(key, { culture, name, values } as never)
            : await content.create({
                ...{ parent: null, contentType: 'notice', culture, name, values },
              } as never),
        )
      },
    }),
    route('/listings/:key', {
      async GET(_request, { site, params }) {
        const found = await (site() as SiteServices).content.get(params.key as string)
        return found.isOk()
          ? Response.json(found.value)
          : new Response(null, { status: found.status })
      },
    }),
  ]
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      apiClient: CLIENT,
      ...(options.actAs === false ? {} : { content: { actAs: CLIENT.id } }),
      database: { tables },
      ...componentRoutes(routes as never, join(root, 'components')),
      ...(options.events ? { events: options.events as never } : {}),
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const create = (name: string, values: Record<string, unknown>) =>
    h.call('/listings', {
      method: 'POST',
      body: JSON.stringify({ name, values }),
      headers: { 'content-type': 'application/json' },
    })
  const publish = (key: string) =>
    h.server.fetch(
      new Request(`${ORIGIN}/crombolo/actions/listings.publish`, {
        method: 'POST',
        body: new URLSearchParams({ key }),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
      }),
    )
  /** The outbox, then deliveries, then the site's jobs, as the background loop runs them. */
  const settle = async () => {
    await h.server.jobs.runEvents()
    await h.server.jobs.runWebhooks()
    await h.server.backgroundJobs.runDue()
  }
  return { h, create, publish, settle }
}

describe('site().content', () => {
  test('a route creates a draft and an action publishes it, both audited as the API user', async () => {
    const { h, create, publish } = await site()
    const made = await create('Harbour view', { title: 'Harbour view', price: '450000' })
    expect(made.status, await made.clone().text()).toBe(200)
    const { key } = (await made.json()) as { key: string }

    const read = (await (await h.call(`/listings/${key}`)).json()) as Record<string, unknown>
    expect(read).toMatchObject({
      key,
      contentType: 'listing',
      name: 'Harbour view',
      values: { title: 'Harbour view', price: '450000' },
      published: false,
    })

    const published = await publish(key)
    expect(published.status, await published.clone().text()).toBe(200)
    const doc = await h.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)
    expect(doc.variants[0]?.state).toBe('Published')

    const audit = (await new AuditLog(h.server.db).query({}, { skip: 0, take: 50 })).items.filter(
      (entry) => entry.entityKey === key,
    )
    const details = audit.map((entry) => `${entry.userName}: ${entry.detail}`)
    expect(details).toContain('API client: Through route POST /listings')
    expect(details).toContain('API client: Through action listings.publish')
  })

  test('story 543: on a locked site it reads and never writes, saying where content is edited', async () => {
    const { h, create, publish } = await site()
    const made = await create('Harbour view', { title: 'Harbour view' })
    const { key } = (await made.json()) as { key: string }
    h.server.config.contentEditing = 'locked'
    h.server.config.contentEditedAt = 'https://edit.example.test/crombolo'

    const read = await h.call(`/listings/${key}`)
    expect(read.status).toBe(200)
    expect(((await read.json()) as { name: string }).name).toBe('Harbour view')

    const refused = await create('Bay view', { title: 'Bay view' })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { message: string }).message).toBe(
      "This site's content is edited at https://edit.example.test/crombolo. Changes reach it from there.",
    )
    expect((await publish(key)).status).toBe(403)
  })

  test('invalid values answer unprocessableContent with the fields', async () => {
    const { create, publish } = await site()
    const unknown = await create('Odd', { title: 'Odd', colour: 'red' })
    expect(unknown.status).toBe(422)
    expect(
      ((await unknown.json()) as { errors: { field: string }[] }).errors.map((e) => e.field),
    ).toEqual(['colour'])
    // A draft may be incomplete, as in the back office; publishing it is checked.
    const draft = await create('No title', { price: '1' })
    expect(draft.status).toBe(200)
    const { key } = (await draft.json()) as { key: string }
    const missing = await publish(key)
    expect(missing.status).toBe(422)
    expect(
      ((await missing.json()) as { errors: { field: string }[] }).errors.map((e) => e.field),
    ).toContain('title')
  })

  test('a language the site lacks is refused, and nothing is saved (story 897)', async () => {
    const { h } = await site()
    const send = async (body: object) =>
      (await (
        await h.call('/notices', {
          method: 'POST',
          body: JSON.stringify(body),
          headers: { 'content-type': 'application/json' },
        })
      ).json()) as { key: string }
    const refused = { ok: false, status: 400, message: 'The site has no language "fr-FR".' }
    expect(await send({ culture: 'fr-FR', name: 'Avis' })).toMatchObject(refused)
    const { key } = await send({ culture: 'en-US', name: 'Notice' })
    expect(await send({ key, culture: 'fr-FR', name: 'Avis' })).toMatchObject(refused)
    const page = await h.json<{ variants: Array<{ name: string }>; values: unknown[] }>(
      `${V1}/document/${key}`,
    )
    expect(page.variants.map((v) => v.name)).toEqual(['Notice'])
    expect(page.values).toHaveLength(1)
  })

  test('a write outside the API user’s start node answers forbidden', async () => {
    const { h, create } = await site()
    const elsewhere = (await (await create('Elsewhere', { title: 'Elsewhere' })).json()) as {
      key: string
    }
    const home = (await (await create('Home', { title: 'Home' })).json()) as { key: string }
    // The API user is narrowed to Home after the boot; it is read again for each write.
    // Story 433: a person's Users lists people, so the API user is found by its login.
    const apiUser = { id: (await new UserRepository(h.server.db).byUserName(CLIENT.id))?.key }
    const detail = await h.json<{ userGroupIds: Array<{ id: string }> }>(`${V1}/user/${apiUser.id}`)
    // Story 339: a user works where their groups do, so a group narrows it.
    const first = await h.json<{ fallbackPermissions: string[]; sections: string[] }>(
      `${V1}/user-group/${detail.userGroupIds[0]?.id}`,
    )
    const narrow = await h.post(`${V1}/user-group`, {
      name: 'Home only',
      alias: 'homeOnly',
      sections: first.sections,
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: home.key },
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: true,
      elementStartNode: null,
      fallbackPermissions: first.fallbackPermissions,
      permissions: [],
    })
    expect(narrow.status, await narrow.clone().text()).toBe(201)
    const updated = await h.put(`${V1}/user/${apiUser.id}`, {
      ...detail,
      email: 'site-code@example.com',
      userName: 'site-code@example.com',
      userGroupIds: [{ id: narrow.headers.get('umb-generated-resource') }],
    })
    expect(updated.status, await updated.text()).toBeLessThan(300)
    expect((await h.call(`/listings/${elsewhere.key}`)).status).toBe(404)
    const refused = await h.server.fetch(
      new Request(`${ORIGIN}/crombolo/actions/listings.publish`, {
        method: 'POST',
        body: new URLSearchParams({ key: elsewhere.key }),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
      }),
    )
    expect(refused.status).toBe(403)
  })

  test('without actAs, each write answers forbidden, saying why', async () => {
    const { create } = await site({ actAs: false })
    const refused = await create('Nope', { title: 'Nope' })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { message: string }).message).toContain('content.actAs')
  })

  test('a page an approval workflow covers is not made in Main: the workflow is named (story 669)', async () => {
    const { create } = await site({ workflow: true })
    const held = await create('Gated', { title: 'Gated' })
    expect(held.status).toBe(400)
    expect(((await held.json()) as { message: string }).message).toBe(
      'Gated covers "Gated": make the change in a workspace.',
    )
  })
})

describe('the config’s events', () => {
  test('a ContentPublish handler writes to the site’s tables, and runs again after a failure', async () => {
    let calls = 0
    let indexed = 0
    const seen: SiteContentEvent[] = []
    const { h, create, publish, settle } = await site({
      events: {
        'Crombolo.ContentPublish': async (event: SiteContentEvent, { db }: { db: Tables }) => {
          calls++
          seen.push(event)
          if (calls === 1) throw new Error('not yet')
          await db
            .insertInto('listing_index')
            .values({ key: event.key, title: 'indexed' })
            .execute()
          indexed = (await db.selectFrom('listing_index').selectAll().execute()).length
        },
      },
    })
    const { key } = (await (await create('Indexed', { title: 'Indexed' })).json()) as {
      key: string
    }
    expect((await publish(key)).status).toBe(200)
    await settle()
    expect(calls).toBe(1)
    const jobs = await new JobRepository(h.server.db).list({ owner: 'site' })
    const job = jobs.items.find((j) => j.name === 'crombolo:event') as { id: string; state: string }
    expect(job.state).toBe('queued')
    // Retried on the jobs' back-off: brought forward rather than waited for.
    await h.server.db.q
      .updateTable('job')
      .set({ next_attempt_at: DbDate.toDb(new Date(Date.now() - 1000)) })
      .where('id', '=', job.id)
      .execute()
    await h.server.backgroundJobs.runDue()
    expect(calls).toBe(2)
    expect(seen[0]).toMatchObject({
      alias: 'Crombolo.ContentPublish',
      key,
      contentType: 'listing',
      actor: { kind: 'user', name: 'API client' },
    })
    expect(indexed).toBe(1)
  })

  test('a handler that updates its own page is not called again for that change', async () => {
    let calls = 0
    const { create, settle } = await site({
      events: {
        'Crombolo.ContentSaved': async (
          event: SiteContentEvent,
          { site }: { site: SiteServices },
        ) => {
          calls++
          const updated = await site.content.update(event.key, { values: { price: 'checked' } })
          if (!updated.isOk()) throw new Error(updated.message)
        },
      },
    })
    expect((await create('Checked', { title: 'Checked' })).status).toBe(200)
    await settle()
    await settle()
    expect(calls).toBe(1)
  })
})

describe('the boot', () => {
  test('refuses an unknown event name, and an actAs that names no API user', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'site-content-boot-'))
    dirs.push(root)
    await expect(
      signedInServer({
        config: { siteDir: root, events: { 'Umbraco.Nothing': () => {} } as never },
      }),
    ).rejects.toThrow('not an event this site raises')
    await expect(
      signedInServer({ config: { siteDir: root, content: { actAs: 'nobody' } } }),
    ).rejects.toThrow('no API user')
  })
})
