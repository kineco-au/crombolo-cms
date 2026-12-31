/**
 * Story 803: what a previewed page and its posts logged, in the page's report and with each post:
 * by which component, action or middleware; Crombolo's own beside it; what `after()` writes, added
 * once it has run; from a workspace's process too; and never a line of anybody else's.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ACTION_PLACE_FIELD,
  type DeveloperReport,
  type ReportComponent,
  type ReportLogs,
  type ReportPost,
} from '@crombolo/common'
import { CliTokenPermissions, FormPermissions } from '@crombolo/core'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { after } from '@crombolo/render'
import { expectServerError } from './support/answers.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { localSite, serveSite } from './support/local-site.ts'
import { cliLive, commandBesideLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const SECRET = 'correct horse battery'
const BORN = '1990-02-17'

const ACTIONS = (by: string) => `import { after, ok } from '@crombolo/crombolo/server'
import { interceptable } from '@crombolo/crombolo/server'

export const note = interceptable(async (form) => {
  console.log('${by} was sent', String(form.get('note')))
  console.warn({ password: form.get('password') })
  console.log('born ' + form.get('dateOfBirth'))
  after(async () => {
    await globalThis.__later
    console.log('${by} afterwards')
  })
  return ok({})
})
export async function queue(_form, { site }) {
  await site().jobs.enqueue('club.welcome', {})
  await globalThis.__gate?.promise
  console.log('queued it')
  return ok({})
}
`
const VIEW = (by: string) => `import * as club from '../actions/club.ts'
import { Card } from '../shared/card.tsx'

export default async ({ model }) => {
  console.info('${by} page')
  await globalThis.__gate?.promise
  return <html lang="en"><body><main><h1>{model.name}</h1><Card title="Rye" />
    <form action={club.note}><input name="note" /></form><form action={club.queue}></form>
  </main></body></html>
}
`
const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`,
  'components/content-types/contentPage.tsx': VIEW('Main'),
  'components/content-types/broken.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const broken = pageType({ name: 'Broken', allowAtRoot: true })
`,
  'components/content-types/broken.tsx': `export default () => {
  console.error('about to fail')
  throw new Error('No oven')
}
`,
  'components/shared/card.tsx': `export const Card = ({ title }) => {
  console.warn('No price for', title)
  return <p>{title}</p>
}
`,
  'components/actions/club.ts': ACTIONS('Main'),
  'tsconfig.json': JSON.stringify({
    compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
  }),
}

const shared = globalThis as { __gate?: PromiseWithResolvers<void>; __later?: Promise<void> }
const drawingsIn = (components: readonly ReportComponent[]): number[] =>
  components.flatMap((one) => [...one.drawings.map(({ id }) => id), ...drawingsIn(one.children)])
const said = (logs?: ReportLogs) =>
  (logs?.lines ?? []).filter(({ from }) => from === 'site').map(({ text }) => text)

let h: Harness
let dev: Harness
let root: string
let home: string
let broken: string
let listening: ReturnType<typeof Bun.serve>
let jobs = 0
let quiet: Array<{ mockRestore(): void }> = []

const enter = async (as: Harness, inside?: string) => {
  const entered = await as.call(
    `${V1}/document/${home}/preview-url?providerAlias=umbDocumentUrlProvider`,
    { headers: inside ? { 'crombolo-workspace': inside } : {} },
  )
  expect(entered.status, await entered.clone().text()).toBe(200)
}
const draw = async (as: Harness, page = home) =>
  (await as.call(`/${page}`, { headers: { 'sec-fetch-dest': 'iframe' } })).text()
const visit = async () => (await h.server.fetch(new Request(`${ORIGIN}/`))).text()
const reportIn = async (as: Harness, html: string) => {
  const id = /data-report="([^"]+)"/.exec(html)?.[1]
  expect(id, html).toBeDefined()
  return as.json<DeveloperReport>(`${BACKOFFICE}/crombolo/api/preview/report/${id}`)
}
const send = async (
  as: Harness,
  action: string,
  fields: Record<string, string> = {},
  drawn?: string,
) => {
  const html = drawn ?? (await draw(as))
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.append(name, value)
  body.append('__return', `/${home}`)
  const place = new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(html)?.[1]
  body.append(ACTION_PLACE_FIELD, place ?? '')
  const answered = await as.call(`/crombolo/actions/${action}`, {
    method: 'POST',
    body,
    headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' },
  })
  expect(answered.status, await answered.text()).toBeLessThan(400)
}
const posts = async (as: Harness, workspace = '') =>
  (
    await as.json<{ posts: ReportPost[] }>(
      `${BACKOFFICE}/crombolo/api/preview/activity?workspace=${workspace}`,
    )
  ).posts
/** Reads until `after()` has nothing more to write. */
async function settled<T extends { logs?: ReportLogs }>(read: () => Promise<T | undefined>) {
  for (let n = 0; n < 100; n++) {
    const one = await read()
    if (one?.logs && !one.logs.waiting) return one
    await Bun.sleep(50)
  }
  throw new Error('after() never ended')
}

beforeAll(async () => {
  quiet = (['log', 'info', 'warn', 'error'] as const).map((method) =>
    spyOn(console, method).mockImplementation(() => {}),
  )
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'developer-logs-'))
  writeFiles(root, FILES)
  h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      sqliteFile: join(root, 'site.sqlite'),
      schemaWritable: true,
      workspaces: true,
      cliTokens: true,
      developerTools: true,
      jobs: {
        club: {
          welcome: async () => {
            console.log('from a job')
            jobs++
          },
        },
      },
      middleware: {
        request: [
          {
            name: 'counts',
            handle: async (_request: Request, next: () => Promise<Response>) => {
              console.log('counted')
              after(async () => console.log('counted afterwards'))
              return next()
            },
          },
        ],
      },
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        oidcIssuers: [],
      },
    } as never,
  })
  const page = async (alias: string, name: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: (await new ContentTypeRepository(h.server.db).byAlias(alias))?.key },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  home = await page('contentPage', 'Home')
  broken = await page('broken', 'Broken')
  const published = await h.put(`${V1}/document/${home}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  expect(published.status, await published.clone().text()).toBeLessThan(300)
  const groups = new UserGroupRepository(h.server.db)
  const editor = await groups.byAlias('editor')
  if (!editor) throw new Error('no editor group')
  await groups.save({
    ...editor,
    key: crypto.randomUUID(),
    alias: 'developer',
    name: 'Developer',
    sections: [...editor.sections, 'code'],
    permissions: [
      ...editor.permissions.filter((one) => one !== FormPermissions.EntriesSensitive),
      CliTokenPermissions.Create,
    ],
  })
  dev = await signInAsGroup(h, 'developer')
  listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
  writeFileSync(join(root, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  for (const as of [h, dev]) {
    await enter(as)
    const on = await as.put(`${BACKOFFICE}/crombolo/api/preview/developer-tools`, { on: true })
    expect(on.status).toBe(200)
  }
}, 120_000)
afterAll(async () => {
  for (const one of quiet) one.mockRestore()
  listening?.stop(true)
  await h?.db.close()
  rmSync(root, { recursive: true, force: true })
})

describe('a page in a preview', () => {
  test('lists each line with the component or the middleware that wrote it', async () => {
    const html = await draw(h)
    const { logs, components } = await settled(() => reportIn(h, html))
    expect(said(logs)).toEqual(['counted afterwards', 'No price for Rye', 'Main page', 'counted'])
    const [late, card, page, counted] = (logs?.lines ?? []).filter(({ from }) => from === 'site')
    const listed = drawingsIn(components)
    expect(card?.level).toBe('warning')
    expect(listed).toContain(card?.drawing as number)
    expect(listed).toContain(page?.drawing as number)
    expect(card?.drawing).not.toBe(page?.drawing)
    expect(counted).toMatchObject({ level: 'info', middleware: 'counts' })
    expect(late?.middleware).toBe('counts')
    expect(logs?.site).toBe(4)
  })

  test('has Crombolo’s errors of it, though it could not be drawn', async () => {
    expectServerError('No oven')
    const html = await draw(h, broken)
    const { logs } = await settled(() => reportIn(h, html))
    expect(logs?.lines).toContainEqual(
      expect.objectContaining({ text: 'about to fail', level: 'error', from: 'site' }),
    )
    const crombolo = logs?.lines.find(({ from, level }) => from === 'crombolo' && level === 'error')
    expect(JSON.stringify(crombolo?.text)).toContain('No oven')
  })

  test('has no line of a visitor’s, or of somebody else’s preview, drawn at the same time', async () => {
    shared.__gate = Promise.withResolvers()
    try {
      const all = [draw(h), draw(dev), visit()] as const
      await Bun.sleep(300)
      shared.__gate.resolve()
      const [mine, theirs, visited] = await Promise.all(all)
      expect(visited).toContain('<h1>Home</h1>')
      for (const [as, html] of [
        [h, mine],
        [dev, theirs],
      ] as const)
        expect((await settled(() => reportIn(as, html))).logs?.site).toBe(4)
    } finally {
      delete shared.__gate
    }
  })

  test('leaves console as it is for a visitor, and in a preview with the tools off', async () => {
    const { log } = console
    const turn = (on: boolean) =>
      h.put(`${BACKOFFICE}/crombolo/api/preview/developer-tools`, { on })
    await turn(false)
    shared.__gate = Promise.withResolvers()
    try {
      const drawing = Promise.all([visit(), draw(h)])
      await Bun.sleep(200)
      expect(console.log).toBe(log)
      shared.__gate.resolve()
      expect((await drawing)[1]).not.toContain('data-report')
    } finally {
      delete shared.__gate
      await turn(true)
    }
    const html = await draw(h)
    await settled(() => reportIn(h, html))
    expect(console.log).toBe(log)
  })
})

describe('a post in a preview', () => {
  test('keeps its lines, with what after() writes once it has run', async () => {
    const later = Promise.withResolvers<void>()
    shared.__later = later.promise
    try {
      await send(h, 'club.note', { note: 'two loaves', password: SECRET, dateOfBirth: BORN })
      const [before] = await posts(h)
      expect(before?.logs?.waiting).toBe(true)
      expect(said(before?.logs)).not.toContain('Main afterwards')
      later.resolve()
      const post = await settled(async () => (await posts(h))[0])
      expect(said(post.logs)).toEqual(
        expect.arrayContaining(['Main afterwards', 'Main was sent two loaves', `born ${BORN}`]),
      )
      expect(post.logs?.lines.find(({ level }) => level === 'warning')?.text).toEqual({
        $: 'withheld',
      })
    } finally {
      delete shared.__later
    }
    const kept = await h.server.db.query("SELECT data FROM scratch_record WHERE kind = 'post'")
    expect(JSON.stringify(kept)).not.toContain(SECRET)
  })

  test('one that has gone is not brought back by after()', async () => {
    const later = Promise.withResolvers<void>()
    shared.__later = later.promise
    try {
      await enter(dev)
      await send(dev, 'club.note', { note: 'gone' })
      expect(await posts(dev)).toHaveLength(1)
      await dev.call(`${V1}/preview`, { method: 'DELETE' })
      later.resolve()
      await Bun.sleep(300)
      const kept = await h.server.db.query("SELECT data FROM scratch_record WHERE kind = 'post'")
      expect(JSON.stringify(kept)).not.toContain('gone')
    } finally {
      delete shared.__later
      await enter(dev)
    }
  })

  test('has no line of the job it queued, run while it is', async () => {
    const before = jobs
    // The page is drawn first, then the action waits for the job to have run.
    const html = await draw(h)
    shared.__gate = Promise.withResolvers()
    try {
      const sending = send(h, 'club.queue', {}, html)
      for (let n = 0; n < 200 && jobs === before; n++) await Bun.sleep(50)
      expect(jobs).toBe(before + 1)
      shared.__gate.resolve()
      await sending
    } finally {
      delete shared.__gate
    }
    const post = await settled(async () => (await posts(h))[0])
    expect(said(post.logs)).toContain('queued it')
    expect(JSON.stringify(post.logs)).not.toContain('from a job')
  })
})

describe('in a workspace', () => {
  test('the page, the action and its after() come back from its process', async () => {
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    const { key } = (await opened.json()) as { key: string }
    for (const [path, content] of [
      ['/actions/club.ts', ACTIONS('Spring')],
      ['/content-types/contentPage.tsx', VIEW('Spring')],
    ] as const) {
      const saved = await h.call(`${V1}/partial-view/${encodeURIComponent(path)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
        body: JSON.stringify({ content }),
      })
      expect(saved.status, await saved.clone().text()).toBeLessThan(300)
    }
    await enter(h, key)
    try {
      const html = await draw(h)
      const { logs, components } = await settled(() => reportIn(h, html))
      expect(said(logs)).toEqual(
        expect.arrayContaining(['No price for Rye', 'Spring page', 'counted']),
      )
      const card = logs?.lines.find(({ text }) => text === 'No price for Rye')
      expect(drawingsIn(components)).toContain(card?.drawing as number)

      await send(h, 'club.note', { note: 'rye', password: SECRET })
      const post = await settled(async () => (await posts(h, key))[0])
      expect(said(post.logs)).toEqual(
        expect.arrayContaining(['Spring afterwards', 'Spring was sent rye']),
      )
      expect(JSON.stringify(post.logs)).not.toContain(SECRET)
    } finally {
      await enter(h)
    }
  })
})

describe('the command', () => {
  test('prints them of a hosted site, Crombolo’s information lines only when asked', async () => {
    await send(dev, 'club.note', { note: 'by command', password: SECRET })
    await settled(async () => (await posts(dev))[0])
    const made = await dev.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'inspect' })
    const { token } = (await made.json()) as { token: string }
    const run = (...args: string[]) =>
      commandBesideLive(['content', 'inspect', home, ...args, '--profile', 'prod'], {
        cwd: root,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
    const printed = await run('--logs')
    expect(printed.code, printed.err).toBe(0)
    expect(printed.out).toMatch(/\d\d:\d\d:\d\d\.\d{3} {2}Warning {2}No price for Rye {2}Card/)
    expect(printed.out).toMatch(/Info +Main was sent by command {2}.+, posted \d\d:\d\d:\d\d/)
    expect(printed.out).toContain('Withheld')
    expect(printed.out).not.toContain(SECRET)
    const json = JSON.parse((await run('--logs', '-o', 'json')).out)
    expect(json.logs.site).toBeGreaterThan(0)
    const everything = JSON.parse((await run('--logs', '--everything', '-o', 'json')).out)
    expect(everything.logs.lines.length).toBeGreaterThanOrEqual(json.logs.lines.length)
    for (const { from, level } of json.logs.lines)
      expect(from === 'crombolo' && level === 'info').toBe(false)
  })

  test('prints them of a site folder, whose answer they are never part of', async () => {
    const here = localSite('inspect-logs')
    try {
      writeFiles(here.dir, FILES)
      const run = (...args: string[]) =>
        cliLive(here, args, { NODE_ENV: 'development', CROMBOLO_DEVELOPER_TOOLS: 'true' })
      expect(run('types', 'sync').code).toBe(0)
      await (await serveSite(here, {}, {}, { eachPublished: true })).db.close()
      const made = run('content', 'new', '/Home', '--type', 'contentPage')
      expect(made.code, made.err).toBe(0)
      const printed = run('content', 'inspect', '/Home', '--logs')
      expect(printed.code, printed.err).toBe(0)
      expect(printed.out).toMatch(/Info +Main page {2}/)
      const json = run('content', 'inspect', '/Home', '--logs', '-o', 'json')
      expect(said(JSON.parse(json.out).logs)).toEqual(['No price for Rye', 'Main page'])
      expect(json.err).toContain('Main page')
    } finally {
      rmSync(here.dir, { recursive: true, force: true })
    }
  }, 120_000)
})
