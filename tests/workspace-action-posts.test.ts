/**
 * Story 724: a post is run by the workspace whose page drew the form. A workspace's site
 * answers `/crombolo/actions/{id}` from its own actions, in its own process; every form it or
 * a preview draws carries a signed field saying where, and the post is run there, never
 * chosen by a cookie. A draft action's page writes are the workspace's changes; the rest it
 * reaches is Main's.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import { ACTION_PLACE_FIELD } from '@crombolo/common'
import {
  AuditLog,
  ContentTypeRepository,
  DocumentRepository,
  UserGroupRepository,
} from '@crombolo/data'
import { renderScope, serializeProps } from '@crombolo/render'
import { readActionPlace, signActionPlace } from '@crombolo/server'
import { actedAnswer, cannotAnswer } from '../packages/server/src/workspace-posts.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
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
const LINKS = `${BACKOFFICE}/crombolo/api/preview-link`
const HISTORY = `${BACKOFFICE}/crombolo/api/history/content`
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }
const enc = encodeURIComponent

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`

const VIEW = `import { actionState } from '@crombolo/crombolo'
import * as notes from '../actions/notes.ts'

export default function Page() {
  const state = actionState(notes.save)
  return (
    <main>
      <p id="state">{JSON.stringify(state ?? null)}</p>
      <form action={notes.save}><input name="name" /></form>
    </main>
  )
}
`

/** Main's actions: each says who answered, and where it was told it was posted from. */
const MAIN_NOTES = `import { ok } from '@crombolo/common'

export async function save(form, { preview, workspace }) {
  return ok({ by: 'main', name: String(form.get('name') ?? ''), preview, workspace: workspace ?? null, pid: process.pid })
}
`

/** The workspace's: a field Main's form does not have, and page writes of its own. */
const DRAFT_NOTES = `import { ok, Outcome } from '@crombolo/common'
import { cart } from '@crombolo/crombolo/server'

export async function save(form, { preview, workspace }) {
  return ok({ by: 'workspace', name: String(form.get('name') ?? ''), colour: String(form.get('colour') ?? ''), preview, workspace: workspace ?? null, pid: process.pid })
}

export async function write(form, { site }) {
  const content = site().content
  const made = await content.create({ parent: null, contentType: 'contentPage', name: 'Made by the action' })
  if (!made.isOk()) return Outcome.badRequest(made.message ?? 'not made')
  const published = await content.publish(made.value.key)
  if (!published.isOk()) return Outcome.badRequest(published.message ?? 'not published')
  const changed = await content.update(String(form.get('home')), { name: 'Home, changed' })
  if (!changed.isOk()) return Outcome.badRequest(changed.message ?? 'not changed')
  const gone = await content.delete(String(form.get('about')))
  if (!gone.isOk()) return Outcome.badRequest(gone.message ?? 'not deleted')
  const job = await site().jobs.enqueue('notes.ping', { from: 'workspace' })
  return ok({ made: made.value.key, job })
}

export async function member(form, { site }) {
  const members = site().members
  const me = await members.me()
  if (!me.isOk()) return Outcome.badRequest(me.message ?? 'nobody')
  const saved = await members.update(me.value.key, { properties: { address: String(form.get('address')) } })
  if (!saved.isOk()) return Outcome.badRequest(saved.message ?? 'not saved')
  return ok(me.value.key)
}

export async function basket(form, context) {
  const added = await cart(context).add({ variantId: String(form.get('variant')), quantity: 2 })
  if (!added.ok) return Outcome.badRequest(added.message)
  return ok(added.cart?.id ?? null)
}

export async function quiet() {
  return ok('nothing written')
}

export async function crash() {
  process.exit(3)
}
`

const DRAFT_VIEW = VIEW.replace(
  '<input name="name" />',
  '<input name="name" /><input name="colour" />',
)

const MEMBER_TYPE = `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const recorder = memberType({
  name: 'Recorder',
  properties: {
    address: { type: textstring, name: 'Address', memberCanView: true, memberCanEdit: true },
  },
})
`

const MUG = 'sample:variant:MUG-S'

const CODE_REVIEW = `import { workflow } from '@crombolo/crombolo/schema'

export const codeReview = workflow({
  name: 'Code review',
  appliesTo: { kinds: ['types'] },
  publishersMaySkip: false,
  stages: [{ alias: 'code', name: 'Code stage', approvers: ['code'], sendBack: 'editor' }],
})
`

async function site(
  options: {
    host?: string | null
    workflow?: boolean
    memory?: boolean
    shop?: Map<string, unknown>
  } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-action-posts-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/member-types/recorder.type.ts': MEMBER_TYPE,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/actions/notes.ts': MAIN_NOTES,
    'package.json': '{ "name": "site", "type": "module" }\n',
    ...(options.workflow ? { 'components/workflows/codeReview.ts': CODE_REVIEW } : {}),
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost:
        options.host === null ? undefined : (options.host ?? '{workspace}.preview.test'),
      links: { maxDays: 30 },
      // A real process: a database file another process opens (story 378).
      ...(options.memory ? {} : { sqliteFile: join(root, 'site.sqlite') }),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      jobs: { notes: { ping: async () => {} } } as never,
      ...(options.shop ? { commerce: sampleCommerce({ carts: options.shop as never }) } : {}),
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const db = h.server.db
  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const page = async (name: string, parent: string | null) => {
    const created = await send(h, 'POST', `${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await send(h, 'PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }
  const home = await page('Home', null)
  const about = await page('About', home)

  /** A workspace, its form and action changed, as `by`. */
  const opened = async (name: string, by: Harness = h, change = true) => {
    const made = await send(by, 'POST', WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    if (change)
      for (const [path, content] of [
        ['/actions/notes.ts', DRAFT_NOTES],
        ['/content-types/contentPage.tsx', DRAFT_VIEW],
      ] as const) {
        const saved = await send(h, 'PUT', `${V1}/partial-view/${enc(path)}`, { content }, key)
        expect(saved.status, await saved.clone().text()).toBe(200)
      }
    return key
  }
  const hostOf = (key: string) => `http://${key.replaceAll('-', '')}.preview.test`
  return { h, db, send, home, about, opened, hostOf, typeKey }
}

/** A browser of its own: the cookies it was given, sent to whatever it asks. */
function browser(h: Harness, cookie = '') {
  const jar = new Map<string, string>()
  for (const pair of cookie.split('; ').filter(Boolean)) {
    const at = pair.indexOf('=')
    jar.set(pair.slice(0, at), pair.slice(at + 1))
  }
  const header = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0)
      headers.set('cookie', [header(), headers.get('cookie')].filter(Boolean).join('; '))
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
  return {
    fetch,
    get: (url: string) => fetch(url),
    /** Posts a form to an action, asking for JSON unless `form` is set. */
    post: (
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
      }),
    cookie: header,
  }
}

/** The signed field a page's action form carries, or undefined. */
const placeIn = (html: string) =>
  new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(html)?.[1]

/** A browser let into a workspace's site, through its open handoff, as `who`. */
async function onSite(s: Awaited<ReturnType<typeof site>>, key: string, who: Harness = s.h) {
  const opening = await s.send(who, 'POST', `${WORKSPACES}/${key}/open`, { path: '/' })
  expect(opening.status, await opening.clone().text()).toBe(200)
  const b = browser(s.h)
  expect((await b.get(((await opening.json()) as { url: string }).url)).status).toBe(303)
  return b
}

describe(`a post on a workspace's site (story 724, ${dialectUnderTest})`, () => {
  test("runs the workspace's action in its process, with its form; Main answers with Main's", async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const b = await onSite(s, key)
    const page = await b.get(`${s.hostOf(key)}/`)
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('name="colour"')
    const place = placeIn(html) as string
    expect(place).toBeDefined()

    const posted = await b.post(s.hostOf(key), 'notes.save', {
      name: 'Ada',
      colour: 'teal',
      [ACTION_PLACE_FIELD]: place,
    })
    expect(posted.status, await posted.clone().text()).toBe(200)
    const answer = (await posted.json()) as { value: Record<string, unknown> }
    expect(answer.value).toMatchObject({
      by: 'workspace',
      name: 'Ada',
      colour: 'teal',
      preview: false,
      workspace: 'Spring sale',
    })
    // Where its templates are drawn: the workspace's own process.
    expect(answer.value.pid).toBe(s.h.server.workspaceProcesses?.pidOf(key) as number)
    expect(answer.value.pid).not.toBe(process.pid)

    // Without JavaScript: back to the page, which shows what its own action answered.
    const form = await b.post(
      s.hostOf(key),
      'notes.save',
      { name: 'Grace', colour: 'red', __return: '/', [ACTION_PLACE_FIELD]: place },
      { form: true },
    )
    expect(form.status).toBe(303)
    expect(form.headers.get('location')).toBe('/')
    const back = await (await b.get(`${s.hostOf(key)}/`)).text()
    expect(back).toContain('&quot;by&quot;:&quot;workspace&quot;')
    expect(back).toContain('Grace')

    // The live site draws no field, and answers with Main's action, here.
    const visitor = browser(s.h)
    const live = await (await visitor.get('/')).text()
    expect(live).not.toContain('name="colour"')
    expect(placeIn(live)).toBeUndefined()
    const main = (await (await visitor.post(ORIGIN, 'notes.save', { name: 'Ada' })).json()) as {
      value: Record<string, unknown>
    }
    expect(main.value).toMatchObject({ by: 'main', preview: false, workspace: null })
    expect(main.value.pid).toBe(process.pid)

    // Its own action the live site does not have is not found there.
    expect((await visitor.post(ORIGIN, 'notes.quiet', {})).status).toBe(404)

    // Each post it ran is audited, naming who posted.
    const { items } = await new AuditLog(s.db).page({ action: 'ActionPosted' }, { limit: 10 })
    expect(items.map((e) => [e.userName, e.entityName, e.detail])).toContainEqual([
      'Administrator',
      'Spring sale',
      'The action notes.save',
    ])
  })

  test.skipIf(dialectUnderTest !== 'sqlite')(
    'with no process, as a database in memory has, its own action runs here',
    async () => {
      const s = await site({ memory: true })
      const key = await s.opened('Spring sale')
      const b = await onSite(s, key)
      const place = placeIn(await (await b.get(`${s.hostOf(key)}/`)).text()) as string
      const answer = (await (
        await b.post(s.hostOf(key), 'notes.save', { name: 'Ada', [ACTION_PLACE_FIELD]: place })
      ).json()) as { value: Record<string, unknown> }
      expect(answer.value).toMatchObject({ by: 'workspace', workspace: 'Spring sale' })
      expect(answer.value.pid).toBe(process.pid)
      expect(s.h.server.workspaceProcesses).toBeUndefined()
    },
  )

  test("a workspace that changed no component runs Main's action, as the workspace", async () => {
    const s = await site()
    const key = await s.opened('Untouched', s.h, false)
    const b = await onSite(s, key)
    const place = placeIn(await (await b.get(`${s.hostOf(key)}/`)).text()) as string
    expect(place).toBeDefined()
    const answer = (await (
      await b.post(s.hostOf(key), 'notes.save', { name: 'Ada', [ACTION_PLACE_FIELD]: place })
    ).json()) as { value: Record<string, unknown> }
    expect(answer.value).toMatchObject({ by: 'main', preview: false, workspace: 'Untouched' })
    expect(s.h.server.workspaceProcesses?.pidOf(key)).toBeUndefined()
  })

  test('a field that does not verify, or names another place, is refused', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const other = await s.opened('Summer')
    const b = await onSite(s, sale)
    const place = placeIn(await (await b.get(`${s.hostOf(sale)}/`)).text()) as string

    const forged = await b.post(s.hostOf(sale), 'notes.save', {
      [ACTION_PLACE_FIELD]: `${place.split('.')[0]}.0000`,
    })
    expect(forged.status).toBe(403)
    expect(((await forged.json()) as { detail: string }).detail).toBe(
      'This form could not be checked. Load the page again and send it again.',
    )

    // Its field posted on another workspace's site, which this browser is let into too.
    const elsewhere = await onSite(s, other)
    const crossed = await elsewhere.post(s.hostOf(other), 'notes.save', {
      [ACTION_PLACE_FIELD]: place,
    })
    expect(crossed.status).toBe(404)

    // Its field posted on the live site, from a browser not let into it.
    const stranger = browser(s.h)
    const outside = await stranger.post(ORIGIN, 'notes.save', { [ACTION_PLACE_FIELD]: place })
    expect(outside.status).toBe(404)
    expect(((await outside.json()) as { detail: string }).detail).toBe(
      'There is no such workspace, or it is not yours to see.',
    )

    // On the workspace's own address, a form it did not draw.
    const unsigned = await b.post(s.hostOf(sale), 'notes.save', { name: 'Ada' })
    expect(unsigned.status).toBe(403)
    expect(((await unsigned.json()) as { detail: string }).detail).toBe(
      'This form was not drawn by this site. Load the page again and send it again.',
    )

    // A browser sees the refusal as a page.
    const page = await b.post(s.hostOf(sale), 'notes.save', {}, { form: true })
    expect(page.status).toBe(403)
    expect(await page.text()).toContain('This form was not drawn by this site.')
  })

  test("on a site with no workspace hosts, a workspace's cookie never chooses the action", async () => {
    const s = await site({ host: null })
    const key = await s.opened('Spring sale')
    const b = await onSite(s, key)
    const page = await (await b.get('/')).text()
    expect(page).toContain('name="colour"')
    const place = placeIn(page) as string

    // A form the live site drew, posted from the same browser: Main's action, for real.
    const live = (await (await b.post(ORIGIN, 'notes.save', { name: 'Ada' })).json()) as {
      value: Record<string, unknown>
    }
    expect(live.value).toMatchObject({ by: 'main', preview: false, workspace: null })
    // The workspace's own form: its action.
    const own = (await (
      await b.post(ORIGIN, 'notes.save', { name: 'Ada', [ACTION_PLACE_FIELD]: place })
    ).json()) as { value: Record<string, unknown> }
    expect(own.value).toMatchObject({ by: 'workspace', workspace: 'Spring sale' })
  })

  test('the action is told whether it was a preview, and in which workspace', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const enter = (workspace?: string) =>
      s.send(
        s.h,
        'GET',
        `${V1}/document/${s.home}/preview-url?providerAlias=umbDocumentUrlProvider`,
        undefined,
        workspace,
      )
    const postFrom = async (path: string) => {
      const html = await (await s.h.call(path)).text()
      const place = placeIn(html)
      const posted = await s.h.call('/crombolo/actions/notes.save', {
        method: 'POST',
        body: new URLSearchParams({
          name: 'Ada',
          ...(place ? { [ACTION_PLACE_FIELD]: place } : {}),
        }),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
      })
      expect(posted.status, await posted.clone().text()).toBe(200)
      return ((await posted.json()) as { value: Record<string, unknown> }).value
    }

    // Main's preview of a draft.
    expect((await enter()).status).toBe(200)
    expect(await postFrom(`/${s.home}`)).toMatchObject({
      by: 'main',
      preview: true,
      workspace: null,
    })
    // The workspace's preview.
    expect((await enter(key)).status).toBe(200)
    expect(await postFrom(`/${s.home}`)).toMatchObject({
      by: 'workspace',
      preview: true,
      workspace: 'Spring sale',
    })
    // Its site, and the live site, are no previews.
    const b = await onSite(s, key)
    const place = placeIn(await (await b.get(`${s.hostOf(key)}/`)).text()) as string
    expect(
      (
        (await (
          await b.post(s.hostOf(key), 'notes.save', { [ACTION_PLACE_FIELD]: place })
        ).json()) as { value: unknown }
      ).value,
    ).toMatchObject({ preview: false, workspace: 'Spring sale' })
    const live = browser(s.h)
    expect(
      ((await (await live.post(ORIGIN, 'notes.save', {})).json()) as { value: unknown }).value,
    ).toMatchObject({ preview: false, workspace: null })
  })

  test('a workspace that cannot answer says so, naming it, and never runs Main’s action', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const b = await onSite(s, key)
    const place = placeIn(await (await b.get(`${s.hostOf(key)}/`)).text()) as string
    const processes = s.h.server.workspaceProcesses
    if (!processes) throw new Error('no processes')

    // Short of memory (story 699): previews are off.
    await processes.pause(true)
    const paused = await b.post(s.hostOf(key), 'notes.save', { [ACTION_PLACE_FIELD]: place })
    expect(paused.status).toBe(503)
    const said = ((await paused.json()) as { detail: string }).detail
    expect(said).toBe('The workspace "Spring sale" could not answer: previews are off for now.')
    expect(said).not.toContain('main')
    const page = await b.post(
      s.hostOf(key),
      'notes.save',
      { [ACTION_PLACE_FIELD]: place },
      { form: true },
    )
    expect(page.status).toBe(503)
    expect(await page.text()).toContain('could not answer: previews are off for now.')
    await processes.pause(false)

    // Its process ending mid-post.
    const crashed = await b.post(s.hostOf(key), 'notes.crash', { [ACTION_PLACE_FIELD]: place })
    expect(crashed.status).toBe(503)
    expect(((await crashed.json()) as { detail: string }).detail).toStartWith(
      'The workspace "Spring sale" stopped on its own (',
    )
    // The next post starts it again.
    const again = await b.post(s.hostOf(key), 'notes.save', { [ACTION_PLACE_FIELD]: place })
    expect(((await again.json()) as { value: unknown }).value).toMatchObject({ by: 'workspace' })
  })

  test("its page writes are the workspace's changes; Main is untouched, and its jobs are Main's", async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const b = await onSite(s, key)
    const place = placeIn(await (await b.get(`${s.hostOf(key)}/`)).text()) as string
    const posted = await b.post(s.hostOf(key), 'notes.write', {
      home: s.home,
      about: s.about,
      [ACTION_PLACE_FIELD]: place,
    })
    expect(posted.status, await posted.clone().text()).toBe(200)
    const { made, job } = ((await posted.json()) as { value: { made: string; job: string } }).value

    // Main has none of it.
    const main = new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
    expect(await main.byKey(made)).toBeUndefined()
    expect((await main.byKey(s.home))?.variants[0]?.name).toBe('Home')
    expect((await main.byKey(s.about))?.isTrashed).toBe(false)

    // The workspace has it all, as `workspace diff` lists it.
    const diff = (await (
      await s.send(s.h, 'GET', `${WORKSPACES}/${key}/diff?against=main`)
    ).json()) as { pages: Array<{ name: string }> }
    const names = diff.pages.map((p) => p.name)
    expect(names).toContain('Made by the action')
    expect(names).toContain('Home, changed')
    const workspace = await s.send(s.h, 'GET', `${V1}/document/${made}`, undefined, key)
    expect(workspace.status).toBe(200)

    // Made as the API user, through the action, in the workspace's history.
    const history = await (
      await s.send(s.h, 'GET', `${HISTORY}/${s.home}/history`, undefined, key)
    ).text()
    expect(history).toContain('"name":"API client"')
    expect(history).toContain('"where":"workspace"')
    const audit = (await new AuditLog(s.db).query({}, { skip: 0, take: 100 })).items.filter(
      (entry) => entry.entityKey === made,
    )
    expect(audit.map((e) => `${e.userName}: ${e.detail}`)).toContain(
      'API client: In the workspace "Spring sale". Through action notes.write',
    )
    const changedHome = (await new AuditLog(s.db).query({}, { skip: 0, take: 100 })).items.filter(
      (entry) => entry.entityKey === s.home,
    )
    expect(changedHome.map((e) => e.detail)).toContain(
      'In the workspace "Spring sale". Through action notes.write',
    )

    // The job it queued is Main's, for real.
    const queued = await s.db.q.selectFrom('job').selectAll().where('id', '=', job).execute()
    expect(queued).toHaveLength(1)
  })

  test('a workspace that takes no edits refuses the page write with its own words', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const b = await onSite(s, key)
    const place = placeIn(await (await b.get(`${s.hostOf(key)}/`)).text()) as string
    await s.db.q
      .updateTable('workspace')
      .set({ staged_changes: JSON.stringify({ readOnly: true, changes: [] }) })
      .where('key', '=', key)
      .execute()
    const refused = await b.post(s.hostOf(key), 'notes.write', {
      home: s.home,
      about: s.about,
      [ACTION_PLACE_FIELD]: place,
    })
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain(
      'A staged change is not edited here: change it where it was made and stage it again.',
    )
  })
})

describe(`what else a workspace's action writes is Main's (story 724, ${dialectUnderTest})`, () => {
  test('a member it updates is changed in Main, as the member signed in on its site', async () => {
    const s = await site()
    const key = await s.opened('Spring sale')
    const types = await s.h.json<{ items: Array<{ id: string; name: string }> }>(
      `${V1}/tree/member-type/root?take=100`,
    )
    const made = await s.h.post(`${V1}/member`, {
      memberType: { id: types.items.find((t) => t.name === 'Recorder')?.id },
      email: 'ada@example.test',
      username: 'ada',
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [{ alias: 'address', culture: null, segment: null, value: '1 Oak Lane' }],
      variants: [{ culture: null, segment: null, name: 'ada' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const ada = made.headers.get('umb-generated-resource') as string

    const b = await onSite(s, key)
    const signedIn = await b.fetch(`${s.hostOf(key)}/umbraco/members/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: s.hostOf(key) },
      body: JSON.stringify({ username: 'ada', password: 'correct-horse-battery' }),
    })
    expect(signedIn.status, await signedIn.clone().text()).toBeLessThan(300)
    // The form as the page drew it for her: its token and its place.
    const html = await (await b.get(`${s.hostOf(key)}/`)).text()
    const antiforgery = /name="__antiforgery" value="([^"]+)"/.exec(html)?.[1] as string
    expect(antiforgery).toBeDefined()
    const posted = await b.post(s.hostOf(key), 'notes.member', {
      address: '2 Elm Road',
      __antiforgery: antiforgery,
      [ACTION_PLACE_FIELD]: placeIn(html) as string,
    })
    expect(posted.status, await posted.clone().text()).toBe(200)
    expect(((await posted.json()) as { value: string }).value).toBe(ada)

    // Main's record, for real: members have no workspace to land in.
    const stored = await s.h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/member/${ada}`,
    )
    expect(stored.values.find((v) => v.alias === 'address')?.value).toBe('2 Elm Road')
    const audit = (await new AuditLog(s.db).query({}, { skip: 0, take: 100 })).items.filter(
      (entry) => entry.entityKey === ada,
    )
    expect(audit.map((e) => `${e.action} ${e.userName}: ${e.detail}`)).toContain(
      'Save ada: As the member: address, through action notes.member',
    )
    // Run by the workspace's own process.
    expect(s.h.server.workspaceProcesses?.pidOf(key)).toBeDefined()
    const diff = (await (
      await s.send(s.h, 'GET', `${WORKSPACES}/${key}/diff?against=main`)
    ).json()) as { pages: unknown[] }
    expect(diff.pages).toEqual([])
  })

  test("a cart it adds to is the visitor's in Main's shop, its cookie set on the workspace's site", async () => {
    const carts = new Map<string, unknown>()
    const s = await site({ shop: carts })
    const key = await s.opened('Spring sale')
    const b = await onSite(s, key)
    const place = placeIn(await (await b.get(`${s.hostOf(key)}/`)).text()) as string
    const posted = await b.post(s.hostOf(key), 'notes.basket', {
      variant: MUG,
      [ACTION_PLACE_FIELD]: place,
    })
    expect(posted.status, await posted.clone().text()).toBe(200)
    const id = ((await posted.json()) as { value: string }).value
    expect(id).toBeTruthy()
    // The one shop, Main's: the workspace has none of its own.
    expect(carts.size).toBe(1)
    expect(carts.get(id)).toMatchObject({ lines: [{ sku: 'MUG-S', quantity: 2 }] })
    expect(s.h.server.workspaceProcesses?.pidOf(key)).toBeDefined()
    expect(b.cookie()).toContain(`crombolo-cart=${encodeURIComponent(id)}`)
  })
})

describe(`who may post to a workspace's action (story 724, ${dialectUnderTest})`, () => {
  /** Posts the page's own form from `b`, at `origin`, as it drew it at `path`. */
  const postFrom = async (b: ReturnType<typeof browser>, origin: string, path = '/') => {
    const page = await b.get(`${origin}${path}`)
    const place = placeIn(await page.text())
    return b.post(origin, 'notes.quiet', place ? { [ACTION_PLACE_FIELD]: place } : {})
  }

  test('a member, a link’s holder, a preview link’s holder and an administrator may; a stranger may not', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer')
    const key = await s.opened('Spring sale')
    const userKey = (await writer.json<{ id: string }>(`${V1}/user/current`)).id
    const shared = await s.send(s.h, 'POST', `${WORKSPACES}/${key}/members`, { userKey })
    expect(shared.status, await shared.clone().text()).toBeLessThan(300)

    // The member who opened it.
    const member = await onSite(s, key, writer)
    const asMember = await postFrom(member, s.hostOf(key))
    expect(asMember.status, await asMember.clone().text()).toBe(200)

    // A share link's holder, audited as the link.
    const link = (await (
      await s.send(writer, 'POST', `${WORKSPACES}/${key}/links`, { days: 2 })
    ).json()) as { url: string }
    const holder = browser(s.h)
    expect((await holder.get(link.url)).status).toBe(303)
    expect((await postFrom(holder, s.hostOf(key))).status).toBe(200)

    // A preview link's holder, at the site's own address.
    const made = await writer.post(LINKS, { document: s.home, workspace: key })
    expect(made.status, await made.clone().text()).toBe(200)
    const previewer = browser(s.h)
    const first = await previewer.get(((await made.json()) as { url: string }).url)
    expect(first.status).toBe(303)
    const linked = await postFrom(previewer, ORIGIN, `/${s.home}`)
    expect(linked.status, await linked.clone().text()).toBe(200)

    // An administrator not in it, who asked to read it.
    const theirs = await s.opened('Their sale', writer, false)
    const admin = await onSite(s, theirs, s.h)
    const theirPlace = placeIn(await (await admin.get(`${s.hostOf(theirs)}/`)).text()) as string
    expect(readActionPlace('x', theirPlace)).toBeUndefined()
    const asAdmin = await admin.post(s.hostOf(theirs), 'notes.save', {
      [ACTION_PLACE_FIELD]: theirPlace,
    })
    expect(asAdmin.status, await asAdmin.clone().text()).toBe(200)
    expect(((await asAdmin.json()) as { value: unknown }).value).toMatchObject({
      preview: false,
      workspace: 'Their sale',
    })

    const place = placeIn(await (await member.get(`${s.hostOf(key)}/`)).text()) as string
    // Someone else, with the same form, is answered as a stranger to its site is.
    const stranger = browser(s.h)
    const refused = await stranger.post(s.hostOf(key), 'notes.quiet', {
      [ACTION_PLACE_FIELD]: place,
    })
    expect(refused.status).toBe(404)
    const editor = await signInAsGroup(s.h, 'editor')
    const outsider = await editor.call('/crombolo/actions/notes.quiet', {
      method: 'POST',
      body: new URLSearchParams({ [ACTION_PLACE_FIELD]: place }),
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    })
    expect(outsider.status).toBe(404)

    const { items } = await new AuditLog(s.db).page({ action: 'ActionPosted' }, { limit: 10 })
    const said = items.map((e) => `${e.userName ?? '-'}: ${e.detail}`)
    expect(said).toContain(`writer@example.com: The action notes.quiet`)
    expect(said).toContain('-: The action notes.quiet, through a link made by writer@example.com')
    expect(said).toContain(
      '-: The action notes.quiet, from a preview, through a preview link made by writer@example.com',
    )
    expect(said).toContain('Administrator: The action notes.save')
  })

  test('an approver of its waiting request may, and its page writes are refused while it waits', async () => {
    const s = await site({ workflow: true })
    const groups = new UserGroupRepository(s.db)
    const writer = await groups.byAlias('writer')
    if (!writer) throw new Error('no writer group')
    expect(
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias: 'code',
        name: 'code',
        sections: [...writer.sections, 'approvals'],
      }),
    ).toBe('saved')
    const approver = await signInAsGroup(s.h, 'code')
    open.push(approver)
    const key = await s.opened('Spring sale')
    const plan = (await (await s.send(s.h, 'GET', `${WORKSPACES}/${key}/merge`)).json()) as {
      findings: Array<{ id: string }>
    }
    const sent = await s.send(s.h, 'POST', `${WORKSPACES}/${key}/send`, {
      accept: plan.findings.map((f) => f.id),
    })
    expect(sent.status, await sent.clone().text()).toBe(201)

    const entered = await s.send(
      approver,
      'GET',
      `${V1}/document/${s.home}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      key,
    )
    expect(entered.status, await entered.clone().text()).toBe(200)
    const place = placeIn(await (await approver.call(`/${s.home}`)).text()) as string
    expect(place).toBeDefined()
    const post = (id: string, fields: Record<string, string> = {}) =>
      approver.call(`/crombolo/actions/${id}`, {
        method: 'POST',
        body: new URLSearchParams({ ...fields, [ACTION_PLACE_FIELD]: place }),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
      })
    const quiet = await post('notes.quiet')
    expect(quiet.status, await quiet.clone().text()).toBe(200)
    const write = await post('notes.write', { home: s.home, about: s.about })
    expect(write.status).toBe(400)
    expect(await write.text()).toContain("Waiting for approval, so it can't be changed.")
  })
})

describe('the signed field (story 724)', () => {
  test('names the workspace and whether it was a preview, and nothing forged reads', () => {
    const field = signActionPlace('secret', { workspace: 'abc', preview: true })
    expect(readActionPlace('secret', field)).toEqual({ workspace: 'abc', preview: true })
    expect(readActionPlace('secret', signActionPlace('secret', { preview: false }))).toEqual({
      preview: false,
    })
    expect(readActionPlace('another', field)).toBeUndefined()
    expect(readActionPlace('secret', `${field}x`)).toBeUndefined()
    expect(readActionPlace('secret', 'nonsense')).toBeUndefined()
  })

  test("an island's action carries it, and the browser posts it", async () => {
    const save = Object.assign(async () => undefined, {})
    const props = renderScope(
      { request: { url: '/' } } as never,
      () => serializeProps({ save }, 'Notes'),
      { actions: { idOf: () => 'notes.save', place: 'the-field' } },
    )
    expect(JSON.parse(props)).toEqual({ save: { $action: 'notes.save', $place: 'the-field' } })
    const live = renderScope(
      { request: { url: '/' } } as never,
      () => serializeProps({ save }, 'Notes'),
      {
        actions: { idOf: () => 'notes.save' },
      },
    )
    expect(JSON.parse(live)).toEqual({ save: { $action: 'notes.save' } })
  })

  test('a process that cannot answer is said in words naming the workspace', async () => {
    const fail = async (message: string) => new Response(message, { status: 503 })
    const paused = (await actedAnswer(
      'Sale',
      { type: 'rendered', id: 1, status: 'error', error: 'Previews are off for now', paused: true },
      fail,
    )) as Response
    expect(await paused.text()).toBe(
      'The workspace "Sale" could not answer: previews are off for now.',
    )
    const unloaded = (await actedAnswer(
      'Sale',
      { type: 'acted', id: 1, status: 'unloaded' },
      fail,
    )) as Response
    expect(await unloaded.text()).toBe(
      'The workspace "Sale" could not answer: its actions could not be loaded.',
    )
    expect(cannotAnswer('Sale', 'The workspace "Sale" stopped on its own (exit code 3).')).toBe(
      'The workspace "Sale" stopped on its own (exit code 3).',
    )
    expect(
      ((await actedAnswer('Sale', { type: 'acted', id: 1, status: 'missing' }, fail)) as Response)
        .status,
    ).toBe(404)
    await expect(
      actedAnswer('Sale', { type: 'acted', id: 1, status: 'error', error: 'boom' }, fail),
    ).rejects.toThrow('In the workspace "Sale": boom')
  })
})
