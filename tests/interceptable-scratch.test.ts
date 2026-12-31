/**
 * Story 726: an action wrapped whole in `interceptable` is unchanged on the live site, and
 * anywhere else what it writes through `site()` is kept in the tester's visit's scratch store:
 * listed on the page, checked as the real write is, found by a later post of the same visit,
 * its pages drawn as the store has them for that visit alone, and never in the live tables or
 * the workspace. Exit preview, a merge, a discard and an hour without a visit end it.
 * Story 734: what a post keeps is its poster's, listed on the workspace's page for them alone
 * and cleared by them.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_PLACE_FIELD } from '@crombolo/common'
import { LIVE_NOT_CHANGED } from '@crombolo/content'
import { DocumentPermissions } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  JobRepository,
  MemberRepository,
  PublicAccessRepository,
  scratchRecords,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import {
  ADMIN,
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signIn,
  signInAsGroup,
  V1,
} from './support/harness.ts'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }
const enc = encodeURIComponent
const CARD = 'Intercepted, not performed'

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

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

const VIEW = `import * as shop from '../actions/shop.ts'

export default function Listing({ model }) {
  return (
    <main>
      <h1>{model.name}</h1>
      <p id="price">Price: {model.value('price')}</p>
      <form action={shop.change}><input name="price" /></form>
    </main>
  )
}
`

/** The actions, each wrapped whole but \`plain\`; \`by\` says whose copy answered. */
const SHOP = (by: string) => `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

const said = (r) => (r.isOk() ? r.value : { refused: r.status, message: r.message, errors: r.errors })

export const change = interceptable(async (form, { site }) =>
  ok({ by: '${by}', ...said(await site().content.update(String(form.get('key')), { values: { price: String(form.get('price')) } })) }),
)

export const make = interceptable(async (form, { site }) => {
  const content = site().content
  const made = await content.create({
    parent: form.get('parent') ? String(form.get('parent')) : null,
    contentType: String(form.get('type') ?? 'listing'),
    name: String(form.get('name')),
    values: form.get('title') ? { title: String(form.get('title')) } : {},
  })
  if (!made.isOk()) return ok(said(made))
  return ok(said(await content.publish(made.value.key)))
})

export const read = interceptable(async (form, { site }) => ok(said(await site().content.get(String(form.get('key'))))))

export const takeDown = interceptable(async (form, { site }) => ok(said(await site().content.unpublish(String(form.get('key'))))))

export const twice = interceptable(async (form, { site }) => {
  const content = site().content
  const key = String(form.get('key'))
  const first = await content.publish(key)
  if (!first.isOk()) return ok({ first: said(first) })
  if (form.get('price')) {
    const changed = await content.update(key, { values: { price: String(form.get('price')) } })
    if (!changed.isOk()) return ok({ changed: said(changed) })
  }
  return ok(said(await content.publish(key)))
})

export const remove = interceptable(async (form, { site }) => ok(said(await site().content.delete(String(form.get('key'))))))

export const list = interceptable(async (_form, { site }) => {
  const found = await site().content.children(null)
  return ok(found.isOk() ? found.value.map((page) => page.name) : said(found))
})

export const register = interceptable(async (form, { site }) =>
  ok(said(await site().members.register({ email: String(form.get('email')), name: 'Ada' }))),
)

export const queue = interceptable(async (_form, { site }) => ok({ job: await site().jobs.enqueue('shop.later', {}) }))

export async function plain(form, { site }) {
  return ok(said(await site().content.update(String(form.get('key')), { values: { price: String(form.get('price')) } })))
}
`

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'interceptable-scratch-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/listing.type.ts': TYPE,
    'components/content-types/listing.tsx': VIEW,
    'components/actions/shop.ts': SHOP('main'),
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      links: { maxDays: 30 },
      // A real process: a database file another process opens (story 378).
      sqliteFile: join(root, 'site.sqlite'),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      jobs: { shop: { later: async () => {} } } as never,
    } as never,
  })
  open.push(h)
  h.server.jobs.stop()
  const db = h.server.db
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const typeKey = (await new ContentTypeRepository(db).byAlias('listing'))?.key as string
  const page = async (name: string, parent: string | null, price: string) => {
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [
        { alias: 'title', culture: null, segment: null, value: name },
        { alias: 'price', culture: null, segment: null, value: price },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }
  const home = await page('Home', null, '1')
  const cottage = await page('Cottage', home, '100')
  /** A workspace; `own` gives it its own copy of the actions, run in its own process. */
  const opened = async (name: string, own = false) => {
    const made = await send('POST', WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    if (own) {
      const saved = await send(
        'PUT',
        `${V1}/partial-view/${enc('/actions/shop.ts')}`,
        { content: SHOP('workspace') },
        key,
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    return key
  }
  const hostOf = (key: string) => `http://${key.replaceAll('-', '')}.preview.test`
  /** The page's price as Main holds it, its draft included. */
  const livePrice = async (key: string) => {
    const read = await send('GET', `${V1}/document/${key}`)
    const { values } = (await read.json()) as { values: Array<{ alias: string; value: unknown }> }
    return values.find((v) => v.alias === 'price')?.value
  }
  const rows = async () =>
    Number((await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM scratch_record'))[0]?.n ?? 0)
  /** Main's preview, entered by the administrator, or a second administrator's visit. */
  const enterPreview = async (who: Harness = h, workspace?: string) => {
    const entered = await who.call(
      `${V1}/document/${home}/preview-url?providerAlias=umbDocumentUrlProvider`,
      workspace ? { headers: { 'crombolo-workspace': workspace } } : {},
    )
    expect(entered.status).toBe(200)
  }
  return { h, db, send, home, cottage, opened, hostOf, livePrice, rows, enterPreview, typeKey }
}

type Site = Awaited<ReturnType<typeof site>>

/** A browser of its own: the cookies it was given, sent to whatever it asks. */
function browser(h: Harness) {
  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await h.server.fetch(
      new Request(url.startsWith('/') ? `${ORIGIN}${url}` : url, {
        ...init,
        headers,
        redirect: 'manual',
      }),
    )
    for (const set of response.headers.getSetCookie()) {
      const [pair] = set.split(';')
      const at = (pair ?? '').indexOf('=')
      const name = (pair ?? '').slice(0, at)
      const value = (pair ?? '').slice(at + 1)
      if (value === '' || /Max-Age=0/i.test(set)) jar.delete(name)
      else jar.set(name, value)
    }
    return response
  }
  return { fetch, get: (url: string) => fetch(url), jar }
}
type Fetch = ReturnType<typeof browser>['fetch']

/** The signed field a page's action form carries, or undefined. */
const placeIn = (html: string) =>
  new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(html)?.[1]

/** A browser let into a workspace's site, through its open handoff. */
async function onSite(s: Site, key: string) {
  const opening = await s.h.call(`${WORKSPACES}/${key}/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: '/' }),
  })
  expect(opening.status, await opening.clone().text()).toBe(200)
  const b = browser(s.h)
  expect((await b.get(((await opening.json()) as { url: string }).url)).status).toBe(303)
  return b
}

interface Answer {
  ok: boolean
  value: Record<string, unknown>
  intercepted?: Array<{ does: string; shows?: string }>
}

/** Posts to an action from a page drawn at `page`, as JSON, or as a form when `form` is set. */
async function act(
  fetch: Fetch,
  origin: string,
  page: string,
  id: string,
  fields: Record<string, string>,
  options: { form?: boolean } = {},
) {
  const place = placeIn(await (await fetch(page)).text())
  return fetch(`${origin}/crombolo/actions/${id}`, {
    method: 'POST',
    body: new URLSearchParams({ ...fields, ...(place ? { [ACTION_PLACE_FIELD]: place } : {}) }),
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(options.form ? { referer: `${origin}${new URL(page, origin).pathname}` } : {}),
      ...(options.form ? {} : { accept: 'application/json' }),
    },
  })
}

async function answered(response: Response): Promise<Answer> {
  expect(response.status, await response.clone().text()).toBe(200)
  return (await response.json()) as Answer
}

const priceIn = async (response: Response) =>
  /Price: (?:<!--.*?-->)*([^<]*)/.exec(await response.text())?.[1]

describe(`an action wrapped whole, on the live site (story 726, ${dialectUnderTest})`, () => {
  test('is the action unchanged: its write is real, nothing is kept or listed', async () => {
    const s = await site()
    const visitor = browser(s.h)
    const post = async (action: string, fields: Record<string, string>) =>
      answered(await act(visitor.fetch, ORIGIN, '/cottage', action, fields))
    const answer = await post('shop.make', { parent: s.home, name: 'Barn', title: 'A barn' })
    expect(answer.intercepted).toBeUndefined()
    expect(await new DocumentRepository(s.db).byKey(answer.value.key as string)).toMatchObject({
      published: true,
    })
    // A page that is live is changed in a workspace (story 1119).
    const refused = await post('shop.change', { key: s.cottage, price: '120' })
    expect(refused.value).toMatchObject({ by: 'main', message: LIVE_NOT_CHANGED })
    expect(await s.livePrice(s.cottage)).toBe('100')
    expect(await s.rows()).toBe(0)
    expect(visitor.jar.has('crombolo-scratch')).toBe(false)
  })
})

describe(`an action wrapped whole, off the live site (story 726, ${dialectUnderTest})`, () => {
  test('a page made beside one of its name, live or the visit’s own, takes a free one', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const make = async (name: string) => {
      const answer = await answered(
        await act(tester.fetch, host, `${host}/cottage`, 'shop.make', { name, parent: s.home }),
      )
      return answer.intercepted?.[0]?.shows
    }
    expect(await make('Cottage')).toBe('Cottage (1)')
    expect(await make('Cottage')).toBe('Cottage (2)')
    expect(await make('Barn')).toBe('Barn')
    expect(await make('Barn')).toBe('Barn (1)')
  }, 30_000)

  test('a members-only page changed in a visit is still for its members (story 989)', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    await new PublicAccessRepository(s.db).save({
      nodeKey: s.cottage,
      loginNodeKey: s.home,
      errorNodeKey: s.home,
      memberGroupNames: [],
      memberUserNames: ['ada@example.test'],
    })
    const before = await (await tester.get(`${host}/cottage`)).text()
    expect(before).toContain('<h1>Home</h1>')
    await answered(
      await act(tester.fetch, host, `${host}/`, 'shop.change', { key: s.cottage, price: '90' }),
    )
    expect(await s.rows()).toBe(1)
    const after = await (await tester.get(`${host}/cottage`)).text()
    expect(after).toContain('<h1>Home</h1>')
    expect(after).not.toContain('Cottage')
  }, 30_000)

  test("from a workspace's site, a page change is the visit's alone, and listed", async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const other = await onSite(s, key)
    const answer = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.change', {
        key: s.cottage,
        price: '90',
      }),
    )
    expect(answer.value).toMatchObject({ by: 'main', key: s.cottage })
    expect(answer.intercepted).toEqual([{ does: 'Change a page', shows: 'Cottage' }])
    expect(tester.jar.has('crombolo-scratch')).toBe(true)
    // Nothing in the live tables, nor in the workspace.
    expect(await s.livePrice(s.cottage)).toBe('100')
    const inWorkspace = await s.send('GET', `${V1}/document/${s.cottage}`, undefined, key)
    expect(JSON.stringify(await inWorkspace.json())).not.toContain('"90"')
    expect(await s.rows()).toBe(1)

    // The same visit sees the change at the page's address; another visit the page as it is.
    const seen = await tester.get(`${host}/cottage`)
    expect(seen.headers.get('cache-control')).toContain('no-store')
    expect(await priceIn(seen)).toBe('90')
    expect(await priceIn(await other.get(`${host}/cottage`))).toBe('100')

    // A later post of the same visit reads what the store holds; another visit's does not.
    const read = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.read', { key: s.cottage }),
    )
    expect(read.value.values).toMatchObject({ price: '90' })
    const theirs = await answered(
      await act(other.fetch, host, `${host}/cottage`, 'shop.read', { key: s.cottage }),
    )
    expect(theirs.value.values).toMatchObject({ price: '100' })
  })

  test('one who may publish and not change publishes a page twice, and none that was changed (story 1019)', async () => {
    const s = await site()
    const groups = new UserGroupRepository(s.db)
    const users = new UserRepository(s.db)
    const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    const publishers = crypto.randomUUID()
    const saved = await groups.save({
      ...admins,
      ...{ key: publishers, alias: 'publishers', name: 'Publishers' },
      startNodes: Object.fromEntries(
        ['document', 'media', 'element', 'blueprint'].map((tree) => [
          tree,
          { root: true, key: null },
        ]),
      ) as never,
      permissions: admins.permissions.filter((p) => p !== DocumentPermissions.Update),
    })
    expect(saved).toBe('saved')
    const acting = (await users.byUserName(CLIENT.id))?.key as string
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const [tester, other] = [await onSite(s, key), await onSite(s, key)]
    const run = async (who: typeof tester, id: string, fields: Record<string, string> = {}) =>
      (await answered(await act(who.fetch, host, `${host}/`, id, { key: s.cottage, ...fields })))
        .value
    // Changed in this visit while its site code may still change pages.
    expect(await run(other, 'shop.change', { price: '90' })).toMatchObject({ key: s.cottage })
    await users.setGroups([acting], [publishers])

    expect(await run(tester, 'shop.twice')).toEqual({ key: s.cottage })
    expect(await run(tester, 'shop.takeDown')).toEqual({ key: s.cottage })
    expect(await run(tester, 'shop.twice')).toEqual({ key: s.cottage })
    // What it may not write is still refused, and so is publishing what was changed.
    expect(await run(tester, 'shop.twice', { price: '70' })).toMatchObject({
      changed: { refused: 403 },
    })
    expect(await run(other, 'shop.twice')).toMatchObject({ first: { refused: 403 } })
    expect(await s.livePrice(s.cottage)).toBe('100')
  }, 30_000)

  test('a form post returns to the changed page with the card, for that visit alone', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const posted = await act(
      tester.fetch,
      host,
      `${host}/cottage`,
      'shop.change',
      { key: s.cottage, price: '75', __return: '/cottage' },
      { form: true },
    )
    expect(posted.status).toBe(303)
    const page = await (await tester.get(`${host}${posted.headers.get('location')}`)).text()
    expect(page).toContain(CARD)
    expect(page).toContain('Change a page')
    expect(/Price: (?:<!-- -->)?([^<]*)/.exec(page)?.[1]).toBe('75')
    const other = await onSite(s, key)
    const theirs = await (await other.get(`${host}/cottage`)).text()
    expect(theirs).not.toContain(CARD)
    expect(/Price: (?:<!-- -->)?([^<]*)/.exec(theirs)?.[1]).toBe('100')
  })

  test("in a workspace's own process, its action's writes and its pages are the visit's", async () => {
    const s = await site()
    const key = await s.opened('Own actions', true)
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const answer = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.change', {
        key: s.cottage,
        price: '60',
      }),
    )
    expect(answer.value).toMatchObject({ by: 'workspace', key: s.cottage })
    expect(answer.intercepted).toEqual([{ does: 'Change a page', shows: 'Cottage' }])
    expect(s.h.server.workspaceProcesses?.pidOf(key)).toBeDefined()
    expect(await s.livePrice(s.cottage)).toBe('100')
    expect(await priceIn(await tester.get(`${host}/cottage`))).toBe('60')
    expect(await priceIn(await (await onSite(s, key)).get(`${host}/cottage`))).toBe('100')
  })

  test("from Main's preview, the store is the visit's, and Exit preview ends it", async () => {
    const s = await site()
    await s.enterPreview()
    const post = async (action: string, fields: Record<string, string>) =>
      answered(await act(s.h.call, '', `/${s.cottage}`, action, fields))
    // Refused as the live site would refuse it (story 1119).
    const refused = await post('shop.change', { key: s.cottage, price: '80' })
    expect(refused.value).toMatchObject({ message: LIVE_NOT_CHANGED })
    expect(await s.livePrice(s.cottage)).toBe('100')
    const down = await post('shop.takeDown', { key: s.cottage })
    expect(down.intercepted).toEqual([{ does: 'Unpublish a page', shows: 'Cottage' }])
    const changed = await post('shop.change', { key: s.cottage, price: '80' })
    expect(changed.intercepted).toEqual([{ does: 'Change a page', shows: 'Cottage' }])
    await post('shop.twice', { key: s.cottage })
    expect(await s.livePrice(s.cottage)).toBe('100')
    expect(await priceIn(await s.h.call(`/${s.cottage}`))).toBe('80')
    // Story 800: with Page tools on, what drew it is said of the page as the visit has it.
    s.h.server.config.developerTools = true
    const tools = `${BACKOFFICE}/crombolo/api/preview/developer-tools`
    expect((await s.h.put(tools, { on: true })).status).toBe(200)
    const inspected = await s.h.call(`/${s.cottage}`)
    expect(await inspected.clone().text()).toContain('data-report=')
    expect(await priceIn(inspected)).toBe('80')
    expect((await s.h.put(tools, { on: false })).status).toBe(200)
    // Another administrator previewing sees the page as it is.
    const other = await signIn(s.h.server, ADMIN)
    open.push(other)
    await s.enterPreview(other)
    expect(await priceIn(await other.call(`/${s.cottage}`))).toBe('100')

    const exited = await s.h.call(`${V1}/preview`, { method: 'DELETE' })
    expect(exited.status).toBe(200)
    expect(exited.headers.getSetCookie().join()).toMatch(/crombolo-scratch=;.*Max-Age=0/)
    expect(await s.rows()).toBe(0)
    await s.enterPreview()
    expect(await priceIn(await s.h.call(`/${s.cottage}`))).toBe('100')
  })

  test('a page made and published is at its address for the visit; lists are the live site’s', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const made = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.make', {
        parent: s.home,
        name: 'Barn',
        title: 'A barn',
      }),
    )
    expect(made.intercepted?.map((i) => i.does)).toEqual(['Make a page', 'Publish a page'])
    const barn = made.value.key as string
    expect(await new DocumentRepository(s.db).byKey(barn)).toBeUndefined()
    const page = await tester.get(`${host}/barn`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('<h1>Barn</h1>')
    expect((await (await onSite(s, key)).get(`${host}/barn`)).status).toBe(404)
    // Read by key in a later post; a list answers the live site's alone.
    const read = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.read', { key: barn }),
    )
    expect(read.value).toMatchObject({ key: barn, name: 'Barn', published: true })
    const listed = await answered(await act(tester.fetch, host, `${host}/cottage`, 'shop.list', {}))
    expect(listed.value as unknown).toEqual(['Home'])
  })

  test('a page unpublished or deleted in the store is not found, for that visit alone', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const down = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.takeDown', { key: s.cottage }),
    )
    expect(down.intercepted).toEqual([{ does: 'Unpublish a page', shows: 'Cottage' }])
    expect((await tester.get(`${host}/cottage`)).status).toBe(404)
    expect((await (await onSite(s, key)).get(`${host}/cottage`)).status).toBe(200)

    const deleter = await onSite(s, key)
    const gone = await answered(
      await act(deleter.fetch, host, `${host}/cottage`, 'shop.remove', { key: s.cottage }),
    )
    expect(gone.intercepted).toEqual([{ does: 'Delete a page', shows: 'Cottage' }])
    expect((await deleter.get(`${host}/cottage`)).status).toBe(404)
    const read = await answered(
      await act(deleter.fetch, host, `${host}/`, 'shop.read', { key: s.cottage }),
    )
    expect(read.value).toMatchObject({ refused: 404 })
    expect(await new DocumentRepository(s.db).byKey(s.cottage)).toMatchObject({ published: true })
  })

  test("each write is checked as the real one is, and refused in the real one's words", async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const visitor = browser(s.h)
    const both = async (fields: Record<string, string>) => {
      const off = await answered(
        await act(tester.fetch, host, `${host}/cottage`, 'shop.make', fields),
      )
      const live = await answered(await act(visitor.fetch, ORIGIN, '/cottage', 'shop.make', fields))
      return { off: off.value, live: live.value, listed: off.intercepted }
    }
    // A type there is none of.
    const noType = await both({ parent: s.home, name: 'Shed', type: 'nothing' })
    expect(noType.off).toMatchObject({ refused: 422 })
    expect(noType.off).toEqual(noType.live)
    // Published without its mandatory title: made in the store, its publish refused.
    const untitled = await both({ parent: s.home, name: 'Shed' })
    expect(untitled.off).toMatchObject({
      refused: 422,
      errors: [{ field: 'title', message: 'Value cannot be empty' }],
    })
    expect(untitled.off).toEqual(untitled.live)
    expect(untitled.listed?.map((i) => i.does)).toEqual(['Make a page'])
  })

  test('a member registered is found by the next write of the visit; an e-mail taken is refused', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const register = async (fetch: Fetch, email: string) =>
      answered(await act(fetch, host, `${host}/cottage`, 'shop.register', { email }))
    const made = await register(tester.fetch, 'ada@example.test')
    expect(made.value).toMatchObject({ name: 'Ada', email: 'ada@example.test' })
    expect(made.intercepted).toEqual([{ does: 'Register a member', shows: 'ada@example.test' }])
    expect(await new MemberRepository(s.db).byEmail('ada@example.test')).toBeUndefined()
    // The tester's own scratch member holds it.
    const again = await register(tester.fetch, 'ADA@example.test')
    expect(again.value).toMatchObject({
      refused: 422,
      errors: [{ field: 'email', message: 'Another member has that e-mail address.' }],
    })
    // Nobody else's visit sees it.
    expect((await register((await onSite(s, key)).fetch, 'ada@example.test')).value).toMatchObject({
      email: 'ada@example.test',
    })
    // A real member's address is refused too.
    const visitor = browser(s.h)
    const real = await answered(
      await act(visitor.fetch, ORIGIN, '/cottage', 'shop.register', {
        email: 'grace@example.test',
      }),
    )
    expect(real.value).toMatchObject({ email: 'grace@example.test' })
    expect(await new MemberRepository(s.db).byEmail('grace@example.test')).toBeDefined()
    expect((await register(tester.fetch, 'grace@example.test')).value).toMatchObject({
      refused: 422,
    })
  })

  test('a job the action queues is listed and not queued', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const before = (await new JobRepository(s.db).list({ owner: 'site' })).total
    const answer = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.queue', {}),
    )
    expect(String(answer.value.job)).toStartWith('scratch-')
    expect(answer.intercepted).toEqual([{ does: 'Queue a job', shows: 'shop.later' }])
    expect((await new JobRepository(s.db).list({ owner: 'site' })).total).toBe(before)
  })

  test('an action that is not wrapped is untouched: its write goes into the workspace', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    const answer = await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.plain', {
        key: s.cottage,
        price: '55',
      }),
    )
    expect(answer.intercepted).toBeUndefined()
    expect(await s.rows()).toBe(0)
    const inWorkspace = await s.send('GET', `${V1}/document/${s.cottage}`, undefined, key)
    expect(JSON.stringify(await inWorkspace.json())).toContain('"55"')
  })

  test("nor from Main's preview: its write is asked of Main, and no visit begins (story 735)", async () => {
    const s = await site()
    await s.enterPreview()
    const posted = await act(s.h.call, '', `/${s.cottage}`, 'shop.plain', {
      key: s.cottage,
      price: '56',
    })
    expect(posted.headers.getSetCookie().join()).not.toContain('crombolo-scratch')
    const said = await answered(posted)
    expect(said.intercepted).toBeUndefined()
    expect(said.value).toMatchObject({ message: LIVE_NOT_CHANGED })
    expect(await s.livePrice(s.cottage)).toBe('100')
    expect(await s.rows()).toBe(0)
  })
})

describe(`a visit's store ends (story 726, ${dialectUnderTest})`, () => {
  const changed = async (s: Site, key: string) => {
    const host = s.hostOf(key)
    const tester = await onSite(s, key)
    await answered(
      await act(tester.fetch, host, `${host}/cottage`, 'shop.change', {
        key: s.cottage,
        price: '42',
      }),
    )
    expect(await priceIn(await tester.get(`${host}/cottage`))).toBe('42')
    return { tester, host }
  }

  test('an hour after its last request', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const { tester, host } = await changed(s, key)
    const hourAgo = new Date(Date.now() - 61 * 60_000).toISOString()
    await s.db.exec('UPDATE scratch_record SET seen_at = ?', [
      s.db.dialect.name === 'postgres' ? hourAgo : hourAgo.replace('T', ' ').slice(0, 19),
    ])
    expect(await priceIn(await tester.get(`${host}/cottage`))).toBe('100')
    expect(await s.rows()).toBe(1)
    const visit = (await s.db.query<{ visit: string }>('SELECT visit FROM scratch_record'))[0]
    expect(await scratchRecords(s.db, { visit: visit?.visit ?? '', workspace: key })).toEqual([])
  })

  test('when its workspace is discarded', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const other = await s.opened('Summer')
    await changed(s, key)
    await changed(s, other)
    expect(await s.rows()).toBe(2)
    expect((await s.send('DELETE', `${WORKSPACES}/${key}`)).status).toBe(204)
    await Bun.sleep(50)
    expect(await s.rows()).toBe(1)
  })

  test('when its workspace is merged', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    await changed(s, key)
    const merged = await s.send('POST', `${WORKSPACES}/${key}/publish`, {})
    expect(merged.status, await merged.clone().text()).toBeLessThan(300)
    await Bun.sleep(50)
    expect(await s.rows()).toBe(0)
  })
})

describe(`a workspace's temporary records, the person's own (story 734, ${dialectUnderTest})`, () => {
  type Records = {
    total: number
    kinds: Array<{ kind: string; count: number }>
    items: Array<{ kind: string; name: string; detail: string | null; state: string }>
  }
  const records = async (who: Harness, key: string, query = '') => {
    const read = await who.call(`${WORKSPACES}/${key}/records${query}`)
    expect(read.status, await read.clone().text()).toBe(200)
    return (await read.json()) as Records
  }
  /** A browser let into a workspace's site by `who`, through its open handoff. */
  const openedBy = async (s: Site, who: Harness, key: string) => {
    const opening = await who.call(`${WORKSPACES}/${key}/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: '/' }),
    })
    expect(opening.status, await opening.clone().text()).toBe(200)
    const b = browser(s.h)
    expect((await b.get(((await opening.json()) as { url: string }).url)).status).toBe(303)
    return b
  }

  test('are listed by name and kind for the person whose visit made them, and nobody else', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const host = s.hostOf(key)
    const writer = await signInAsGroup(s.h, 'writer')
    const writerKey = (await writer.json<{ id: string }>(`${V1}/user/current`)).id
    const shared = await s.send('POST', `${WORKSPACES}/${key}/members`, { userKey: writerKey })
    expect(shared.status, await shared.clone().text()).toBeLessThan(300)

    const mine = await onSite(s, key)
    await answered(
      await act(mine.fetch, host, `${host}/cottage`, 'shop.change', { key: s.cottage, price: '9' }),
    )
    await answered(
      await act(mine.fetch, host, `${host}/cottage`, 'shop.register', {
        email: 'ada@example.test',
      }),
    )
    const theirs = await openedBy(s, writer, key)
    await answered(
      await act(theirs.fetch, host, `${host}/cottage`, 'shop.change', {
        key: s.cottage,
        price: '8',
      }),
    )
    // A link's holder is nobody's: their records are on no page.
    const link = await s.send('POST', `${WORKSPACES}/${key}/links`, { days: 1 })
    expect(link.status, await link.clone().text()).toBeLessThan(300)
    const holder = browser(s.h)
    expect((await holder.get(((await link.json()) as { url: string }).url)).status).toBe(303)
    await answered(
      await act(holder.fetch, host, `${host}/cottage`, 'shop.change', {
        key: s.cottage,
        price: '7',
      }),
    )
    expect(await s.rows()).toBe(4)

    expect(await records(s.h, key)).toEqual({
      total: 2,
      kinds: [
        { kind: 'member', count: 1 },
        { kind: 'page', count: 1 },
      ],
      items: [
        expect.objectContaining({ kind: 'page', name: 'Cottage', detail: null, state: 'changed' }),
        expect.objectContaining({
          kind: 'member',
          name: 'Ada',
          detail: 'ada@example.test',
          state: 'made',
        }),
      ],
    })
    const pages = await records(s.h, key, '?kind=page')
    expect(pages.items.map((r) => r.kind)).toEqual(['page'])
    expect(pages.kinds).toHaveLength(2)
    expect((await records(writer, key)).items).toEqual([
      expect.objectContaining({ kind: 'page', name: 'Cottage' }),
    ])
    // An administrator not in it sees none of theirs.
    const admin = await signInAsGroup(s.h, 'admin', 'second-admin@example.com')
    expect(await records(admin, key)).toEqual({ total: 0, kinds: [], items: [] })
    const unknown = await s.h.call(`${WORKSPACES}/${key}/records?kind=order`)
    expect(unknown.status).toBe(400)
  })

  test('Clear destroys the person’s own, and leaves everyone else’s', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const other = await s.opened('Summer')
    for (const where of [key, other]) {
      const host = s.hostOf(where)
      const tester = await onSite(s, where)
      await answered(
        await act(tester.fetch, host, `${host}/cottage`, 'shop.change', {
          key: s.cottage,
          price: '9',
        }),
      )
    }
    // The first is nobody's, as one kept before story 734 is; a later visit's is the person's.
    await s.db.exec('UPDATE scratch_record SET person = NULL WHERE visit = ?', [
      (
        await s.db.query<{ visit: string }>(
          'SELECT visit FROM scratch_record WHERE workspace = ? ORDER BY id',
          [key],
        )
      )[0]?.visit,
    ])
    const later = await onSite(s, key)
    await answered(
      await act(later.fetch, s.hostOf(key), `${s.hostOf(key)}/cottage`, 'shop.change', {
        key: s.cottage,
        price: '5',
      }),
    )
    expect(await s.rows()).toBe(3)
    expect((await records(s.h, key)).total).toBe(1)
    const cleared = await s.h.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })
    expect(cleared.status, await cleared.clone().text()).toBe(200)
    expect(await cleared.json()).toEqual({ cleared: 1 })
    expect((await records(s.h, key)).total).toBe(0)
    expect((await records(s.h, other)).total).toBe(1)
    expect(await s.rows()).toBe(2)
    // A stranger to the workspace is refused.
    const writer = await signInAsGroup(s.h, 'writer')
    expect((await writer.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })).status).toBe(
      404,
    )
  })
})
