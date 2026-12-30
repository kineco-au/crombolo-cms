/**
 * Story 725: an operation wrapped in `interceptable` is performed on the live site and
 * intercepted everywhere else: from Main's preview, a workspace's site and its preview, in an
 * action (in Main or a workspace's own process), a route handler, middleware, a content event
 * a post set off, and a job a post queued. The page a post returns to lists what was not
 * performed, to the poster alone and once; each is one line of the log, without what it shows.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_PLACE_FIELD, ok, route } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'
import { ContentTypeRepository, JobRepository } from '@crombolo/data'
import { componentRoutes } from './support/component-routes.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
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

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`

const VIEW = `import * as notes from '../actions/notes.ts'

export default function Page() {
  return (
    <main>
      <form action={notes.send}><input name="to" /></form>
    </main>
  )
}
`

/** What each side performed, where the test can see it: Main's actions run in this process. */
const performed = () => ((globalThis as { __performed?: string[] }).__performed ??= [])

/** The actions: a helper wrapped once, called by two of them; one that wraps nothing. */
const notes = (by: string) => `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

function sendMail(to) {
  return interceptable('Send an email', async () => {
    ;(globalThis.__performed ??= []).push('mail ' + to)
    return { messageId: 'real' }
  }, {
    shows: { to, subject: 'Welcome' },
    whenIntercepted: ({ preview, workspace }) => ({ messageId: 'intercepted ' + preview + ' ' + (workspace ?? 'main') }),
  })
}

export async function send(form, { site }) {
  const to = String(form.get('to') ?? '')
  const sent = await sendMail(to)
  const job = await site().jobs.enqueue('notes.later', { to })
  return ok({ by: '${by}', sent, job })
}

export async function welcome(form) {
  return ok({ by: '${by}', sent: await sendMail(String(form.get('to') ?? '')) })
}

export async function plain(form) {
  ;(globalThis.__performed ??= []).push('plain')
  return ok({ by: '${by}', plain: true })
}

export async function publish(form, { site }) {
  const content = site().content
  const made = await content.create({ parent: null, contentType: 'contentPage', name: String(form.get('name')) })
  if (!made.isOk()) return made
  const published = await content.publish(made.value.key)
  if (!published.isOk()) return published
  return ok({ key: made.value.key })
}
`

/** A config function wrapping its own operation, for routes, middleware, events and jobs. */
const wrapped = (does: string, what: string) =>
  interceptable(
    does,
    async () => {
      performed().push(what)
      return 'performed'
    },
    {
      shows: what,
      whenIntercepted: ({ preview, workspace }) => `intercepted ${preview} ${workspace ?? 'main'}`,
    },
  )

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'interceptable-posts-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/actions/notes.ts': notes('main'),
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      sqliteFile: join(root, 'site.sqlite'),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      jobs: {
        notes: {
          later: async ({ to }: { to: string }) => {
            performed().push(`job ${await wrapped('Send a reminder', `reminder ${to}`)}`)
          },
        },
      } as never,
      events: {
        'Crombolo.ContentPublish': async () => {
          performed().push(`event ${await wrapped('Tell the newsletter', 'newsletter')}`)
        },
      },
      ...componentRoutes(
        [
          route('/api/mail', {
            POST: async () => ok({ answer: await wrapped('Send from a route', 'route mail') }),
          }),
          route('/api/back', {
            POST: async () => {
              await wrapped('Send from a route', 'route back')
              return new Response(null, { status: 303, headers: { location: '/' } })
            },
          }),
        ],
        join(root, 'components'),
      ),
      middleware: {
        request: [
          {
            name: 'counts visits',
            matcher: ['/visit'],
            async handle(_request: Request, next: () => Promise<Response>) {
              performed().push(`middleware ${await wrapped('Count a visit', 'visit')}`)
              return next()
            },
          },
        ],
      },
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
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const home = created.headers.get('umb-generated-resource') as string
  await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })

  /** A workspace; `change` gives it its own actions, so they run in its own process. */
  const opened = async (name: string, change: boolean) => {
    const made = await send('POST', WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    if (change) {
      const saved = await send(
        'PUT',
        `${V1}/partial-view/${enc('/actions/notes.ts')}`,
        { content: notes('workspace') },
        key,
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    return key
  }
  const settle = async () => {
    await h.server.jobs.runEvents()
    await h.server.jobs.runWebhooks()
    await h.server.backgroundJobs.runDue()
  }
  // What setting up the site set off is done before the test starts counting.
  await settle()
  performed().length = 0
  const hostOf = (key: string) => `http://${key.replaceAll('-', '')}.preview.test`
  /** Main's preview of a draft, or a workspace's, entered by the administrator. */
  const enterPreview = async (workspace?: string) => {
    const entered = await send(
      'GET',
      `${V1}/document/${home}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      workspace,
    )
    expect(entered.status).toBe(200)
  }
  /** The lines the log holds of what was intercepted. */
  const logged = () =>
    readdirSync(join(root, 'logs'))
      .flatMap((file) => readFileSync(join(root, 'logs', file), 'utf8').split('\n'))
      .filter((line) => line.includes('"SourceContext":"crombolo.intercepted"'))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  return { h, db, home, opened, hostOf, enterPreview, logged, settle, typeKey }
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

/** Posts a form to an action, asking for JSON unless `form` is set. */
const post = (
  fetch: (url: string, init?: RequestInit) => Promise<Response>,
  origin: string,
  id: string,
  fields: Record<string, string>,
  options: { form?: boolean } = {},
) =>
  fetch(`${origin}/crombolo/actions/${id}`, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(options.form ? {} : { accept: 'application/json' }),
    },
  })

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
  value: { by: string; sent?: { messageId: string }; job?: string; plain?: boolean }
  intercepted?: Array<{ does: string; shows?: string }>
}

/** What `notes.send` answered, from a page drawn at `page` and posted to `origin`. */
async function sendFrom(
  fetch: (url: string, init?: RequestInit) => Promise<Response>,
  origin: string,
  page: string,
  id = 'notes.send',
): Promise<Answer> {
  const place = placeIn(await (await fetch(page)).text())
  const posted = await post(fetch, origin, id, {
    to: 'ada@example.test',
    ...(place ? { [ACTION_PLACE_FIELD]: place } : {}),
  })
  expect(posted.status, await posted.clone().text()).toBe(200)
  return (await posted.json()) as Answer
}

const MAIL = { does: 'Send an email', shows: '{"to":"ada@example.test","subject":"Welcome"}' }

describe(`an operation wrapped in an action (story 725, ${dialectUnderTest})`, () => {
  test('on the live site it is performed, and nothing is listed or logged', async () => {
    const s = await site()
    const visitor = browser(s.h)
    const answer = await sendFrom(visitor.fetch, ORIGIN, '/')
    expect(answer.value).toMatchObject({ by: 'main', sent: { messageId: 'real' } })
    expect(answer.intercepted).toBeUndefined()
    expect(performed()).toEqual(['mail ada@example.test'])
    const form = await post(visitor.fetch, ORIGIN, 'notes.send', { to: 'x@y.z' }, { form: true })
    expect(form.status).toBe(303)
    expect(form.headers.getSetCookie().join()).not.toContain('crombolo-intercepted')
    expect(await (await visitor.get('/')).text()).not.toContain(CARD)
    expect(s.logged()).toEqual([])
  })

  test("from Main's preview it is intercepted, listed and logged", async () => {
    const s = await site()
    await s.enterPreview()
    const answer = await sendFrom(s.h.call, '', `/${s.home}`)
    expect(answer.value).toMatchObject({ by: 'main', sent: { messageId: 'intercepted true main' } })
    expect(answer.intercepted).toEqual([MAIL])
    expect(performed()).toEqual([])
    expect(s.logged()).toHaveLength(1)
    expect(s.logged()[0]).toMatchObject({
      does: 'Send an email',
      place: "Main's preview",
      from: 'the action notes.send',
    })
    expect(JSON.stringify(s.logged())).not.toContain('ada@example.test')
  })

  test("from a workspace's site, where it changed no component, it is intercepted", async () => {
    const s = await site()
    const key = await s.opened('Untouched', false)
    const b = await onSite(s, key)
    const answer = await sendFrom(b.fetch, s.hostOf(key), `${s.hostOf(key)}/`)
    expect(answer.value).toMatchObject({
      by: 'main',
      sent: { messageId: 'intercepted false Untouched' },
    })
    expect(answer.intercepted).toEqual([MAIL])
    expect(performed()).toEqual([])
    expect(s.logged()[0]).toMatchObject({ place: 'the workspace "Untouched"' })
  })

  test("from a workspace's site and its preview, its own action in its process intercepts it", async () => {
    const s = await site()
    const key = await s.opened('Spring sale', true)
    const b = await onSite(s, key)
    const onItsSite = await sendFrom(b.fetch, s.hostOf(key), `${s.hostOf(key)}/`)
    expect(onItsSite.value).toMatchObject({
      by: 'workspace',
      sent: { messageId: 'intercepted false Spring sale' },
    })
    expect(onItsSite.intercepted).toEqual([MAIL])
    expect(s.h.server.workspaceProcesses?.pidOf(key)).toBeDefined()

    await s.enterPreview(key)
    const inPreview = await sendFrom(s.h.call, '', `/${s.home}`)
    expect(inPreview.value).toMatchObject({
      by: 'workspace',
      sent: { messageId: 'intercepted true Spring sale' },
    })
    // Logged here, by the node, as the action that was posted to.
    expect(s.logged().map((line) => [line.place, line.from])).toEqual([
      ['the workspace "Spring sale"', 'the action notes.send'],
      ['the preview of the workspace "Spring sale"', 'the action notes.send'],
    ])
    expect(performed()).toEqual([])
  })

  test('an action that wraps nothing is untouched, on the live site and off it', async () => {
    const s = await site()
    const key = await s.opened('Untouched', false)
    const b = await onSite(s, key)
    const visitor = browser(s.h)
    const plain = async (fetch: typeof visitor.fetch, origin: string, page: string) =>
      (await sendFrom(fetch, origin, page, 'notes.plain')) as Answer
    expect((await plain(visitor.fetch, ORIGIN, '/')).value).toEqual({ by: 'main', plain: true })
    expect((await plain(b.fetch, s.hostOf(key), `${s.hostOf(key)}/`)).value).toEqual({
      by: 'main',
      plain: true,
    })
    await s.enterPreview()
    const preview = await plain(s.h.call, '', `/${s.home}`)
    expect(preview.value).toEqual({ by: 'main', plain: true })
    expect(preview.intercepted).toBeUndefined()
    expect(performed()).toEqual(['plain', 'plain', 'plain'])
    expect(s.logged()).toEqual([])
  })
})

describe(`the list after a post (story 725, ${dialectUnderTest})`, () => {
  test('the page returned to shows it to whoever posted, once, and to nobody else', async () => {
    const s = await site()
    const key = await s.opened('Spring sale', true)
    const b = await onSite(s, key)
    const host = s.hostOf(key)
    const place = placeIn(await (await b.get(`${host}/`)).text()) as string
    const form = await post(
      b.fetch,
      host,
      'notes.send',
      { to: 'ada@example.test', __return: '/', [ACTION_PLACE_FIELD]: place },
      { form: true },
    )
    expect(form.status).toBe(303)
    expect(b.jar.has('crombolo-intercepted')).toBe(true)

    // Someone else on the same site sees nothing.
    const other = await onSite(s, key)
    expect(await (await other.get(`${host}/`)).text()).not.toContain(CARD)

    const back = await b.get(`${host}/`)
    expect(back.headers.get('cache-control')).toBe('private, no-store')
    const html = await back.text()
    expect(html).toContain(CARD)
    expect(html).toContain('<span class="does">Send an email</span>')
    expect(html).toContain(
      '<span class="shows">{&quot;to&quot;:&quot;ada@example.test&quot;,&quot;subject&quot;:&quot;Welcome&quot;}</span>',
    )
    expect(b.jar.has('crombolo-intercepted')).toBe(false)
    // Gone on the next page; nothing of it was kept.
    expect(await (await b.get(`${host}/`)).text()).not.toContain(CARD)
    const jobs = await s.db.q.selectFrom('job').select(['payload']).execute()
    expect(JSON.stringify(jobs)).not.toContain('Send an email')
  })

  test("in Main's preview too", async () => {
    const s = await site()
    await s.enterPreview()
    const place = placeIn(await (await s.h.call(`/${s.home}`)).text()) as string
    const form = await post(
      s.h.call,
      '',
      'notes.welcome',
      { to: 'ada@example.test', __return: `/${s.home}`, [ACTION_PLACE_FIELD]: place },
      { form: true },
    )
    expect(form.status).toBe(303)
    const back = await (await s.h.call(`/${s.home}`)).text()
    expect(back).toContain(CARD)
    expect(await (await s.h.call(`/${s.home}`)).text()).not.toContain(CARD)
  })
})

describe(`wherever there is a request (story 725, ${dialectUnderTest})`, () => {
  test('a route handler intercepts as an action does, and a redirect carries the list', async () => {
    const s = await site()
    const key = await s.opened('Untouched', false)
    const b = await onSite(s, key)
    const live = browser(s.h)
    const mail = async (fetch: typeof live.fetch, origin: string) =>
      (
        (await (await fetch(`${origin}/api/mail`, { method: 'POST' })).json()) as {
          answer: string
        }
      ).answer
    expect(await mail(live.fetch, ORIGIN)).toBe('performed')
    expect(await mail(b.fetch, s.hostOf(key))).toBe('intercepted false Untouched')
    await s.enterPreview()
    expect(await mail(s.h.call, '')).toBe('intercepted true main')
    expect(performed()).toEqual(['route mail'])
    expect(s.logged().map((line) => [line.place, line.from])).toEqual([
      ['the workspace "Untouched"', 'the route POST /api/mail'],
      ["Main's preview", 'the route POST /api/mail'],
    ])

    const redirected = await b.fetch(`${s.hostOf(key)}/api/back`, { method: 'POST' })
    expect(redirected.status).toBe(303)
    const page = await (await b.get(`${s.hostOf(key)}/`)).text()
    expect(page).toContain(CARD)
    expect(page).toContain('Send from a route')
  })

  test('middleware intercepts as an action does', async () => {
    const s = await site()
    const key = await s.opened('Untouched', false)
    const b = await onSite(s, key)
    await browser(s.h).get('/visit')
    await b.get(`${s.hostOf(key)}/visit`)
    expect(performed()).toEqual([
      'visit',
      'middleware performed',
      'middleware intercepted false Untouched',
    ])
    expect(s.logged().map((line) => [line.does, line.from])).toEqual([
      ['Count a visit', 'the middleware'],
    ])
  })

  test("a content event a post set off in Main's preview intercepts what it wraps", async () => {
    const s = await site()
    const live = browser(s.h)
    const made = await post(live.fetch, ORIGIN, 'notes.publish', { name: 'Live page' })
    expect(made.status, await made.clone().text()).toBe(200)
    await s.settle()
    expect(performed()).toEqual(['newsletter', 'event performed'])

    await s.enterPreview()
    const place = placeIn(await (await s.h.call(`/${s.home}`)).text()) as string
    const fromPreview = await post(s.h.call, '', 'notes.publish', {
      name: 'Preview page',
      [ACTION_PLACE_FIELD]: place,
    })
    expect(fromPreview.status, await fromPreview.clone().text()).toBe(200)
    await s.settle()
    expect(performed()).toEqual(['newsletter', 'event performed', 'event intercepted true main'])
    expect(s.logged().map((line) => [line.does, line.place, line.from])).toEqual([
      ['Tell the newsletter', "Main's preview", 'the handler for Crombolo.ContentPublish'],
    ])
  })
})

describe(`a job takes the place of the post that queued it (story 725, ${dialectUnderTest})`, () => {
  test('queued off the live site it carries where, and intercepts what it wraps', async () => {
    const s = await site()
    const key = await s.opened('Spring sale', true)
    const b = await onSite(s, key)
    const fromWorkspace = await sendFrom(b.fetch, s.hostOf(key), `${s.hostOf(key)}/`)
    await s.enterPreview(key)
    const fromPreview = await sendFrom(s.h.call, '', `/${s.home}`)
    const jobs = new JobRepository(s.db)
    expect(await jobs.get(fromWorkspace.value.job as string)).toMatchObject({
      preview: false,
      workspace: 'Spring sale',
    })
    expect(await jobs.get(fromPreview.value.job as string)).toMatchObject({
      preview: true,
      workspace: 'Spring sale',
    })
    await s.settle()
    expect(performed()).toEqual([
      'job intercepted false Spring sale',
      'job intercepted true Spring sale',
    ])
    expect(
      s
        .logged()
        .filter((line) => line.from === 'the job notes.later')
        .map((line) => [line.does, line.place]),
    ).toEqual([
      ['Send a reminder', 'the workspace "Spring sale"'],
      ['Send a reminder', 'the preview of the workspace "Spring sale"'],
    ])
    expect(JSON.stringify(s.logged())).not.toContain('reminder ada')
  })

  test('queued on the live site, or by nothing, it performs', async () => {
    const s = await site()
    const live = await sendFrom(browser(s.h).fetch, ORIGIN, '/')
    const jobs = new JobRepository(s.db)
    expect(await jobs.get(live.value.job as string)).toMatchObject({
      preview: false,
      workspace: null,
    })
    await s.h.server.backgroundJobs.jobsFor('site', null).enqueue('notes.later', { to: 'nobody' })
    performed().length = 0
    await s.settle()
    expect(performed().sort()).toEqual([
      'job performed',
      'job performed',
      'reminder ada@example.test',
      'reminder nobody',
    ])
    expect(s.logged()).toEqual([])
  })
})
