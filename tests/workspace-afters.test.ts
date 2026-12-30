/**
 * Story 772: `after()` in a workspace's own action. The code stays in the workspace's process, and
 * runs there once the node has sent the answer: with the workspace's place and `site()`, in the
 * request's order, under the node's time, limit, count and stop.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_PLACE_FIELD } from '@crombolo/common'
import { ContentTypeRepository, JobRepository } from '@crombolo/data'
import { siteStatus } from '@crombolo/server'
import { SENDS_OWNER } from '../packages/server/src/held-sends.ts'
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

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`
const VIEW = `import * as notes from '../actions/notes.ts'

export default function Page() {
  return <main><form action={notes.save}><input name="how" /></form></main>
}
`
const MAIN = `import { ok } from '@crombolo/common'

export const save = async () => ok('main')
`
const DRAFT = (root: string) => `import { ok } from '@crombolo/common'
import { after, interceptable, site as here } from '@crombolo/crombolo/server'
import { appendFileSync } from 'node:fs'

const said = (what) => appendFileSync(${JSON.stringify(join(root, 'said.jsonl'))}, JSON.stringify({ what, pid: process.pid }) + '\\n')

export async function save(form, { site, setCookie, workspace }) {
  const how = String(form.get('how'))
  if (how === 'order') {
    after(async () => {
      await Bun.sleep(50)
      said('one')
      after(() => said('inside one'))
    })
    after(() => said('two'))
  }
  if (how === 'site')
    after(async () => {
      const made = await here().content.create({ parent: null, contentType: 'contentPage', name: 'Made after' })
      said('made ' + made.isOk() + ' in ' + workspace)
      await interceptable('Tell the newsletter', async () => said('performed'))
      const sent = await site().email.send({ to: 'team@shop.test', subject: 'After', body: 'After' })
      said('sent ' + sent.isOk())
      try {
        setCookie('late', '1')
      } catch (error) {
        said(error.message)
      }
    })
  if (how === 'throws')
    after(() => {
      throw new Error('It broke in the workspace.')
    })
  if (how === 'overruns')
    after(({ signal }) => new Promise(() => signal.addEventListener('abort', () => said('aborted'))))
  if (how === 'crashes') after(() => process.exit(3))
  return ok(how)
}
`

const until = async (what: () => boolean | Promise<boolean>, ms = 10_000) => {
  const end = Date.now() + ms
  while (!(await what())) {
    if (Date.now() > end) throw new Error('It did not happen in time.')
    await Bun.sleep(20)
  }
}

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-afters-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/actions/notes.ts': MAIN,
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      sqliteFile: join(root, 'site.sqlite'),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      runJobs: false,
      email: {
        description: 'the test’s',
        provider: 'custom',
        from: { email: 'shop@shop.test', name: 'The shop' },
        send: async () => ({ ok: true, id: null }),
      },
      ...config,
    } as never,
  })
  open.push(h)
  const db = h.server.db
  const send = (method: string, path: string, body: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  const home = created.headers.get('umb-generated-resource') as string
  await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })

  const made = await send('POST', WORKSPACES, { name: 'Spring' })
  const key = ((await made.json()) as { key: string }).key
  const saved = await send(
    'PUT',
    `${V1}/partial-view/${encodeURIComponent('/actions/notes.ts')}`,
    { content: DRAFT(root) },
    key,
  )
  expect(saved.status, await saved.clone().text()).toBe(200)
  await db.q.deleteFrom('job').execute()

  const origin = `http://${key.replaceAll('-', '')}.preview.test`
  const jar = new Map<string, string>()
  const visit = async (url: string, init: RequestInit = {}) => {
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
      const [pair = ''] = set.split(';')
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    }
    return response
  }
  const opening = await send('POST', `${WORKSPACES}/${key}/open`, { path: '/' })
  expect((await visit(((await opening.json()) as { url: string }).url)).status).toBe(303)
  const html = await (await visit(`${origin}/`)).text()
  const place = new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(html)?.[1] as string
  expect(place).toBeDefined()

  const post = (how: string) =>
    visit(`${origin}/crombolo/actions/notes.save`, {
      method: 'POST',
      body: new URLSearchParams({ how, [ACTION_PLACE_FIELD]: place }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
    })
  const said = () =>
    existsSync(join(root, 'said.jsonl'))
      ? readFileSync(join(root, 'said.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((entry) => JSON.parse(entry) as { what: string; pid: number })
      : []
  const logged = (from: string) =>
    readdirSync(join(root, 'logs'))
      .flatMap((file) => readFileSync(join(root, 'logs', file), 'utf8').split('\n'))
      .filter(Boolean)
      .map((entry) => JSON.parse(entry) as Record<string, unknown>)
      .filter((entry) => entry.SourceContext === `crombolo.${from}`)
  const lost = async () => (await siteStatus(h.server.config)).after.lost
  return { h, db, key, post, said, logged, lost }
}

describe(`after() in a workspace's process (story 772, ${dialectUnderTest})`, () => {
  test('runs there, in order, once the node has sent the answer', async () => {
    const s = await site()
    const answer = await s.post('order')
    await Bun.sleep(150)
    expect(s.said()).toEqual([])
    expect(await answer.json()).toEqual({ ok: true, value: 'order' })
    await until(() => s.said().length === 3)
    expect(s.said().map(({ what }) => what)).toEqual(['one', 'two', 'inside one'])
    expect(s.said()[0]?.pid).toBe(s.h.server.workspaceProcesses?.pidOf(s.key) as number)
    expect(await s.lost()).toBe(0)
  }, 60_000)

  test('is in the workspace still: its pages, what it wraps, what it sends, and no cookie', async () => {
    const s = await site()
    const answer = await s.post('site')
    expect(await answer.json()).toEqual({ ok: true, value: 'site' })
    await until(() => s.said().length === 3)
    expect(s.said().map(({ what }) => what)).toEqual([
      'made true in Spring',
      'sent true',
      'setCookie() was called inside after(): the answer has gone, so it can be given no cookie and no header.',
    ])
    // Off the live site an e-mail is listed, never sent; both are logged as the action's.
    await until(() => s.logged('intercepted').length === 2)
    expect(s.logged('intercepted')[0]).toMatchObject({
      does: 'Tell the newsletter',
      place: 'the workspace "Spring"',
      from: 'the action notes.save',
    })
    expect((await new JobRepository(s.db).list({ owner: SENDS_OWNER })).items).toEqual([])
    const published = await s.h.json<{ items: Array<{ variants: Array<{ name: string }> }> }>(
      `${V1}/tree/document/root?skip=0&take=10`,
    )
    expect(JSON.stringify(published)).not.toContain('Made after')
  }, 60_000)

  test('one that throws, overruns or takes its process with it is logged and counted', async () => {
    const s = await site({ afterTimeoutMs: 400 })
    for (const how of ['throws', 'overruns']) await (await s.post(how)).text()
    await until(() => s.logged('after').length === 2)
    await until(() => s.said().length === 1)
    expect(s.said()[0]?.what).toBe('aborted')
    await (await s.post('crashes')).text()
    await until(() => s.logged('after').length === 3)
    const errors = s
      .logged('after')
      .map((line) => String(line['@x']))
      .join('\n')
    expect(errors).toContain('It broke in the workspace.')
    expect(errors).toContain('It took longer than 400ms, and was cut off.')
    expect(errors).toContain('The workspace "Spring" stopped on its own')
    await until(async () => (await s.lost()) === 3)
  }, 60_000)

  test('a stop lets it run before the process goes', async () => {
    const s = await site()
    await s.post('order')
    await s.h.server.close()
    open.length = 0
    expect(s.said().map(({ what }) => what)).toEqual(['one', 'two', 'inside one'])
  }, 60_000)
})
