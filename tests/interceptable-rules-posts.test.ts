/**
 * Story 727: a site's own rule for where to intercept, in a real process. Its config's rule
 * lets a workspace named UAT perform what it wraps, in Main's actions and in the workspace's
 * own process; an action's own rule is told the workspace's key and the workflows covering it;
 * a rule that intercepts on the live site answers the visitor as if performed, lists nothing,
 * and is a warning in the log each time, and at the start; `crombolo status` names it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_PLACE_FIELD } from '@crombolo/common'
import type { InterceptRule } from '@crombolo/crombolo/server'
import { ContentTypeRepository } from '@crombolo/data'
import { loadConfig, siteStatus } from '@crombolo/server'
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

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

const VIEW = `import * as notes from '../actions/notes.ts'

export default function Page() {
  return <main><form action={notes.send}><input name="to" /></form></main>
}
`

/** A workflow covering types and code, so a workspace changing an action module is covered. */
const CODE_REVIEW = `import { workflow } from '@crombolo/crombolo/schema'

export const codeReview = workflow({
  name: 'Code review',
  appliesTo: { kinds: ['types'] },
  publishersMaySkip: false,
  stages: [{ alias: 'code', name: 'Code', approvers: ['admin'], sendBack: 'editor' }],
})
`

/** The actions: one sending with no rule of its own, one whose rule says what it was told. */
const notes = (by: string) => `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

export async function send(form) {
  const sent = await interceptable('Send an email', async () => 'performed', {
    shows: String(form.get('to') ?? ''),
    whenIntercepted: () => 'intercepted',
  })
  return ok({ by: '${by}', sent })
}

export async function told(form) {
  let place
  const sent = await interceptable('Send an email', async () => 'performed', {
    whenIntercepted: () => 'intercepted',
    interceptIn: (given) => {
      place = given
      return given.workspace !== 'UAT'
    },
  })
  return ok({ by: '${by}', sent, place })
}

export const made = interceptable(async (form, { site }) => {
  const page = await site().content.create({ parent: null, contentType: 'contentPage', name: 'Kept aside' })
  return page.isOk() ? ok({ by: '${by}', sent: 'made' }) : page
}, { interceptIn: () => true })
`

const uatIsReal: InterceptRule = ({ preview, workspace }) =>
  preview || (workspace !== undefined && workspace !== 'UAT')
const notUat: InterceptRule = ({ workspace }) => workspace !== 'UAT'

async function site(rule: InterceptRule) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'interceptable-rules-posts-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/actions/notes.ts': notes('main'),
    'components/workflows/codeReview.ts': CODE_REVIEW,
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const config = {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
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
    interceptIn: rule,
  }
  const h = await signedInServer({ eachPublished: true, config: config as never })
  open.push(h)
  h.server.jobs.stop()
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const home = created.headers.get('umb-generated-resource') as string
  await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })

  /** Gives a workspace its own actions, so they run in its own process. */
  const change = async (key: string) => {
    const saved = await send(
      'PUT',
      `${V1}/partial-view/${enc('/actions/notes.ts')}`,
      { content: notes('workspace') },
      key,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const opened = async (name: string, changed: boolean) => {
    const made = await send('POST', WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    if (changed) await change(key)
    return key
  }
  const hostOf = (key: string) => `http://${key.replaceAll('-', '')}.preview.test`
  /** Every line of the log. */
  const lines = () =>
    readdirSync(join(root, 'logs'))
      .flatMap((file) => readFileSync(join(root, 'logs', file), 'utf8').split('\n'))
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  const intercepted = () => lines().filter((line) => line.SourceContext === 'crombolo.intercepted')
  return { h, root, config, opened, change, hostOf, lines, intercepted }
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
      if (/Max-Age=0/i.test(set)) jar.delete((pair ?? '').slice(0, at))
      else jar.set((pair ?? '').slice(0, at), (pair ?? '').slice(at + 1))
    }
    return response
  }
  return { fetch, get: (url: string) => fetch(url) }
}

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
  value: { by: string; sent: string; place?: Record<string, unknown> }
  intercepted?: Array<{ does: string; shows?: string }>
}

/** What an action answered, from a page drawn at `page` and posted to `origin`. */
async function post(
  fetch: (url: string, init?: RequestInit) => Promise<Response>,
  origin: string,
  page: string,
  id: string,
): Promise<Answer> {
  const html = await (await fetch(page)).text()
  const place = new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(html)?.[1]
  const posted = await fetch(`${origin}/crombolo/actions/${id}`, {
    method: 'POST',
    body: new URLSearchParams({
      to: 'ada@example.test',
      ...(place ? { [ACTION_PLACE_FIELD]: place } : {}),
    }),
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
  })
  expect(posted.status, await posted.clone().text()).toBe(200)
  return (await posted.json()) as Answer
}

describe(`the config's rule for where to intercept (story 727, ${dialectUnderTest})`, () => {
  test("a workspace named UAT performs, in Main's actions and in its own process", async () => {
    const s = await site(uatIsReal)
    const uat = await s.opened('UAT', false)
    const spring = await s.opened('Spring', false)
    const onUat = await onSite(s, uat)
    const inUat = await post(onUat.fetch, s.hostOf(uat), `${s.hostOf(uat)}/`, 'notes.send')
    expect(inUat.value).toEqual({ by: 'main', sent: 'performed' })
    expect(inUat.intercepted).toBeUndefined()
    const onSpring = await onSite(s, spring)
    const inSpring = await post(
      onSpring.fetch,
      s.hostOf(spring),
      `${s.hostOf(spring)}/`,
      'notes.send',
    )
    expect(inSpring.value).toEqual({ by: 'main', sent: 'intercepted' })
    expect(inSpring.intercepted).toEqual([{ does: 'Send an email', shows: 'ada@example.test' }])

    // Its own actions, in its own process, ask the node for the config's rule.
    await s.change(uat)
    const inOwn = await post(onUat.fetch, s.hostOf(uat), `${s.hostOf(uat)}/`, 'notes.send')
    expect(inOwn.value).toEqual({ by: 'workspace', sent: 'performed' })
    expect(s.h.server.workspaceProcesses?.pidOf(uat)).toBeDefined()
    await s.change(spring)
    const ownSpring = await post(
      onSpring.fetch,
      s.hostOf(spring),
      `${s.hostOf(spring)}/`,
      'notes.send',
    )
    expect(ownSpring.value).toEqual({ by: 'workspace', sent: 'intercepted' })
  })

  test("an action's own rule is told the workspace's name, key and covering workflows", async () => {
    const s = await site(uatIsReal)
    const key = await s.opened('Spring', true)
    const b = await onSite(s, key)
    const answer = await post(b.fetch, s.hostOf(key), `${s.hostOf(key)}/`, 'notes.told')
    expect(answer.value.by).toBe('workspace')
    expect(answer.value.sent).toBe('intercepted')
    expect(answer.value.place).toEqual({
      preview: false,
      workspace: 'Spring',
      workspaceKey: key,
      workflows: ['codeReview'],
    })
    // On the live site, as Main's action: none of the last three.
    const live = await post(browser(s.h).fetch, ORIGIN, '/', 'notes.told')
    expect(live.value).toEqual({ by: 'main', sent: 'intercepted', place: { preview: false } })
  })
})

describe(`a rule that intercepts on the live site (story 727, ${dialectUnderTest})`, () => {
  test('is warned of at the start, by status, and each time it intercepts', async () => {
    const s = await site(notUat)
    const started = s.lines().map((line) => String(line.message ?? ''))
    expect(started).toContain(
      'interceptIn in crombolo.config.ts would intercept on the live site: what it covers would not be performed there.',
    )
    expect(started).toContain(
      'The action notes.made would be intercepted on the live site by its interceptIn.',
    )

    const visitor = browser(s.h)
    for (let i = 0; i < 2; i++) {
      const answer = await post(visitor.fetch, ORIGIN, '/', 'notes.send')
      expect(answer.value).toEqual({ by: 'main', sent: 'intercepted' })
      expect(answer.intercepted).toBeUndefined()
    }
    expect(await (await visitor.get('/')).text()).not.toContain('Intercepted, not performed')
    const warned = s.intercepted()
    expect(warned).toHaveLength(2)
    expect(warned[0]).toMatchObject({
      '@l': 'Warning',
      does: 'Send an email',
      from: 'the action notes.send',
    })
    expect(JSON.stringify(warned)).not.toContain('ada@example.test')

    // A whole action its rule intercepts there keeps its writes aside, and lists nothing.
    const made = await post(visitor.fetch, ORIGIN, '/', 'notes.made')
    expect(made.value).toEqual({ by: 'main', sent: 'made' })
    expect(made.intercepted).toBeUndefined()
    expect(s.intercepted().at(-1)).toMatchObject({
      '@l': 'Warning',
      does: 'Make a page',
      from: 'the action notes.made',
    })
    const pages = (await (await s.h.call(`${V1}/tree/document/root?skip=0&take=10`)).json()) as {
      items: Array<{ variants: Array<{ name: string }> }>
    }
    expect(pages.items.map((item) => item.variants[0]?.name)).toEqual(['Home'])

    await s.h.db.close()
    const status = await siteStatus(loadConfig(s.config as never))
    expect(status.interceptOnLive).toEqual({ config: true, actions: ['notes.made'] })
    expect(status.warnings).toContain(
      'interceptIn in crombolo.config.ts would intercept on the live site: what it covers would not be performed there.',
    )
  })
})
