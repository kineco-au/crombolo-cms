/**
 * Story 799: what drew a page, asked for on a site and read back. Who may ask, and where; a
 * report read by its own person alone; a prop whose name says secret withheld in what is kept
 * and in what the command prints; and a workspace's page drawn by its own components, the ones
 * it changed marked. The report itself is covered by `developer-render.test.ts`.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DeveloperReport, ReportComponent } from '@crombolo/common'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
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

const SECRET = 'sk-do-not-print-me'

const files = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    supplierToken: { type: textstring, name: 'Supplier token' },
    note: { type: textstring, name: 'Note' },
  },
})
`,
  'components/content-types/contentPage.tsx': `import { Card } from '../shared/card.tsx'
import { Frame } from '../shared/frame.tsx'

export default ({ model }) => (
  <Frame title={model.name}>
    {[1, 2, 3].map((n) => <Card n={n} settings={{ apiToken: '${SECRET}', shown: 'yes' }} />)}
  </Frame>
)
`,
  'components/content-types/newsPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const newsPage = pageType({
  name: 'News',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/newsPage.tsx': `import { search } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'

const Found = async () => <p>{(await search('bread')).total}</p>
const Me = async () => <p>{(await site().members.byEmail('a@example.com')).ok ? 'yes' : 'no'}</p>
const Picture = async ({ of }) => {
  const found = await site().media.get(of)
  return <i>{found.ok ? found.value.name : 'none'}</i>
}
export default () => <main><Found /><Me />{['one', 'two'].map((of) => <Picture of={of} />)}</main>
`,
  'components/shared/frame.tsx':
    'export const Frame = ({ title, children }) => <main><h1>{title}</h1>{children}</main>\n',
  'components/shared/card.tsx': 'export const Card = ({ n }) => <p>Card {n}</p>\n',
}

const named = (components: ReportComponent[], name: string): ReportComponent | undefined => {
  for (const one of components) {
    const found = one.name === name ? one : named(one.children, name)
    if (found) return found
  }
  return undefined
}

const ENV = `${REMOTE_API_PATH}/environments/production`
const remote = {
  enabled: true,
  environment: 'production',
  protected: false,
  approvals: false,
  maxUploadBytes: 1024 ** 2,
  oidcIssuers: [],
}

describe('on a site', () => {
  let h: Harness
  let root: string
  let home: string
  let workspace: string
  let listening: ReturnType<typeof Bun.serve>
  let token: string

  const inspect = async (as: Harness, page = '/Home', headers: Record<string, string> = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${ENV}/inspect/${encodeURIComponent(page)}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await as.bearer()}`, ...headers },
      }),
    )
  const report = (as: Harness, id: string) =>
    as.call(`${BACKOFFICE}/crombolo/api/preview/report/${id}`)
  const kept = async () => (await h.server.db.query('SELECT data FROM developer_report')).length
  const send = async (method: string, path: string, body: unknown, inside?: string) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(inside ? { 'crombolo-workspace': inside } : {}),
      },
      body: JSON.stringify(body),
    })
    expect(response.status, await response.clone().text()).toBeLessThan(300)
    return response
  }
  /** Someone in a group of their own with these sections, starting at a page or at the root. */
  const someone = async (alias: string, sections: string[], reads = true) => {
    const groups = new UserGroupRepository(h.server.db)
    const writer = await groups.byAlias('writer')
    if (!writer) throw new Error('no writer group')
    await groups.save({
      ...writer,
      key: crypto.randomUUID(),
      alias,
      name: alias,
      sections,
      ...(reads ? {} : { permissions: [] }),
    })
    return signInAsGroup(h, alias)
  }

  beforeAll(async () => {
    root = mkdtempSync(join(process.cwd(), 'output', 'developer-tools-'))
    writeFiles(root, { ...files, 'package.json': '{ "name": "site", "type": "module" }\n' })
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
        remote,
      },
    })
    h.server.jobs.stop()
    const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: type },
      parent: null,
      values: [
        { alias: 'title', culture: null, segment: null, value: 'Fresh' },
        { alias: 'supplierToken', culture: null, segment: null, value: SECRET },
      ],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    })
    home = created.headers.get('umb-generated-resource') as string
    const opened = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    workspace = ((await opened.json()) as { key: string }).key
    await send(
      'PUT',
      `${V1}/partial-view/${encodeURIComponent('shared/card.tsx')}`,
      { content: 'export const Card = ({ n }) => <b>Spring card {n}</b>\n' },
      workspace,
    )
    listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    writeFileSync(join(root, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    token = (
      (await (
        await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'inspect' })
      ).json()) as { token: string }
    ).token
  }, 120_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.db.close()
    rmSync(root, { recursive: true, force: true })
  })

  const hosted = (...args: string[]) =>
    commandBesideLive(['content', 'inspect', ...args, '--profile', 'prod'], {
      cwd: root,
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
        CROMBOLO_TOKEN: token,
      },
    })

  test('a page drawn for the site, or for an editor who did not ask, keeps no report', async () => {
    await h.call(`${BACKOFFICE}/crombolo/api/preview?id=${home}`)
    await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(await kept()).toBe(0)
  })

  test('its report is read by whoever asked, and nobody else', async () => {
    const response = await inspect(h)
    expect(response.status, await response.clone().text()).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    const { activity, ...made } = (await response.json()) as DeveloperReport
    expect(activity).toEqual([])
    expect(made).toMatchObject({
      version: 1,
      status: 'drawn',
      workspace: null,
      page: { key: home, name: 'Home', type: 'contentPage' },
    })
    expect(named(made.components, 'Card')).toMatchObject({ file: 'components/shared/card.tsx' })
    expect(named(made.components, 'Card')?.drawings).toHaveLength(3)

    const read = await report(h, made.id)
    expect(read.status).toBe(200)
    expect(await read.json()).toEqual(made)
    const other = await someone('developer', ['content', 'code'])
    expect((await report(other, made.id)).status).toBe(404)
    expect((await report(await signInAsGroup(h, 'writer'), made.id)).status).toBe(404)
    const nobody = await h.server.fetch(
      new Request(`${ORIGIN}${BACKOFFICE}/crombolo/api/preview/report/${made.id}`),
    )
    expect(nobody.status).toBe(401)
    expect((await report(h, 'not-a-report')).status).toBe(404)
  })

  test('asking needs Code, and the page to be one they may read', async () => {
    const before = await kept()
    const writer = await inspect(await signInAsGroup(h, 'writer', 'second@example.com'))
    expect(writer.status).toBe(403)
    expect(((await writer.json()) as { title: string }).title).toContain('Code permission')
    const unread = await inspect(await someone('unread', ['content', 'code'], false), home)
    expect(unread.status).toBe(404)
    expect((await inspect(h, '/Nowhere')).status).toBe(404)
    expect(await kept()).toBe(before)
  })

  test('a value whose name says secret is in neither what is kept nor what is answered', async () => {
    const answered = await (await inspect(h)).text()
    expect(answered).not.toContain(SECRET)
    expect(answered).toContain('withheld')
    const rows = await h.server.db.query('SELECT data FROM developer_report')
    expect(rows.length).toBeGreaterThan(0)
    expect(JSON.stringify(rows)).not.toContain(SECRET)
  })

  test('it says what the page was given, every property its type has among it', async () => {
    const properties = [
      { alias: 'title', value: 'Fresh', from: 'own', culture: null },
      { alias: 'supplierToken', value: { $: 'withheld' }, from: 'own', culture: null },
      { alias: 'note', value: null, from: 'nothing' },
    ]
    const places: Record<string, string>[] = [{}, { 'crombolo-workspace': workspace }]
    for (const inside of places) {
      const made = (await (await inspect(h, '/Home', inside)).json()) as DeveloperReport
      expect(made.data).toMatchObject({ properties, blocks: {}, visitor: null, dictionary: [] })
    }
    const run = await hosted('/Home', '--data')
    expect(run.code, run.err).toBe(0)
    expect(run.out).toMatch(/title +"Fresh" {2}\(all languages\)/)
    expect(run.out).toMatch(/supplierToken +Withheld/)
    expect(run.out).toMatch(/note +nothing/)
    expect(run.out).toMatch(/Visitor +signed out/)
    expect(run.out).not.toContain('Card × 3')
    expect(run.out).not.toContain(SECRET)
    const inSpring = await hosted('/Home', '--data', '--workspace', 'Spring')
    expect(inSpring.out).toMatch(/title +"Fresh"/)
    const json = JSON.parse((await hosted('/Home', '--data', '-o', 'json')).out) as DeveloperReport
    expect(json.data?.properties).toEqual(properties as never)
  }, 90_000)

  test('in a workspace it is that workspace’s page, with what it changed marked', async () => {
    const response = await inspect(h, '/Home', { 'crombolo-workspace': workspace })
    expect(response.status, await response.clone().text()).toBe(200)
    const made = (await response.json()) as DeveloperReport
    expect(made.workspace).toEqual({ key: workspace, name: 'Spring' })
    expect(named(made.components, 'Card')).toMatchObject({
      file: 'components/shared/card.tsx',
      changed: true,
    })
    expect(named(made.components, 'Frame')?.file).toBe('components/shared/frame.tsx')
    expect(named(made.components, 'Frame')?.changed).toBeUndefined()
    expect((await inspect(h, '/Home', { 'crombolo-workspace': home })).status).toBe(404)
  }, 60_000)

  test('the command prints the tree of a hosted site, in Main and in a workspace', async () => {
    const run = await hosted('/Home')
    expect(run.code, run.err).toBe(0)
    expect(run.out).toMatch(/Home {2}\(contentPage\) {2}drawn in [\d.]+ ms/)
    expect(run.out).toMatch(/\n {4,}Card × 3 {2}components\/shared\/card\.tsx {2}[\d.]+ ms\n/)
    expect(run.out).not.toContain(SECRET)
    expect(run.out).not.toContain('changed in this workspace')

    const inSpring = await hosted('/Home', '--workspace', 'Spring', '--components')
    expect(inSpring.code, inSpring.err).toBe(0)
    expect(inSpring.out).toContain('› workspace Spring')
    expect(inSpring.out).toMatch(/Card × 3 .*changed in this workspace/)

    const json = await hosted('/Home', '-o', 'json')
    expect(json.code, json.err).toBe(0)
    const made = JSON.parse(json.out) as DeveloperReport & { where: string }
    expect(made.where).toContain('(main)')
    expect(named(made.components, 'Card')?.drawings).toHaveLength(3)
    expect((await hosted('/Nowhere')).code).toBe(ERROR_KINDS.not_found.exitCode)
  }, 90_000)

  test('its lookups are timed for what made them, in Main and in a workspace', async () => {
    const type = (await new ContentTypeRepository(h.server.db).byAlias('newsPage'))?.key
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: type },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'News' }],
    })
    const key = created.headers.get('umb-generated-resource')
    // Published, so that it is drawn once more as a visitor's: that one's are not counted.
    await send('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
    const calls = ({ components, timing }: DeveloperReport) =>
      ['Found', 'Me', 'Picture'].map((name) => {
        const ids = named(components, name)?.drawings.map(({ id }) => id) ?? []
        const made = timing?.lookups.filter(({ by }) => by !== null && ids.includes(by)) ?? []
        return made.flatMap(({ lookups }) =>
          lookups.map((one) => [one.name, ...one.args].join(' ')),
        )
      })
    const expected = [
      ['search bread'],
      ['members.byEmail a@example.com'],
      ['media.get one', 'media.get two'],
    ]
    for (const headers of [{}, { 'crombolo-workspace': workspace }]) {
      const response = await inspect(h, '/News', headers as Record<string, string>)
      expect(response.status, await response.clone().text()).toBe(200)
      const made = (await response.json()) as DeveloperReport
      if (made.workspace === null) expect(made.route?.visitor.status).toBe('notShared')
      expect(calls(made).map((all) => all.sort())).toEqual(expected)
      expect(made.timing?.lookups.reduce((sum, { count }) => sum + count, 0)).toBe(4)
    }

    for (const inside of [[], ['--workspace', 'Spring']]) {
      const run = await hosted('/News', '--timing', ...inside)
      expect(run.code, run.err).toBe(0)
      expect(run.out).toMatch(/\n {2}[\d.]+ ms to draw News\n/)
      expect(run.out).toMatch(/\n {4}Picture × 2 +[\d.]+ ms {2}2 lookups, [\d.]+ ms\n/)
      expect(run.out).toMatch(/\n +[\d.]+ ms {2}search "bread"\n/)
    }
    const json = await hosted('/News', '--timing', '-o', 'json')
    expect(calls(JSON.parse(json.out)).map((all) => all.sort())).toEqual(expected)
  }, 120_000)

  test('a page’s head is in its report, by the component of the workspace’s that wrote it', async () => {
    const seo = `import { usePage } from '@crombolo/crombolo'
export const Seo = () => <><title>{usePage().model.name + ' & more'}</title><meta name="description" content="Bread" /></>
`
    const frame = `import { Seo } from './seo.tsx'
export const Frame = ({ children }) => <html><head><Seo /></head><body>{children}</body></html>
`
    const inside = { 'crombolo-workspace': workspace }
    await send(
      'POST',
      `${V1}/partial-view`,
      { name: 'seo.tsx', parent: { path: '/shared' }, content: seo },
      workspace,
    )
    await send(
      'PUT',
      `${V1}/partial-view/${encodeURIComponent('shared/frame.tsx')}`,
      { content: frame },
      workspace,
    )
    const made = (await (await inspect(h, '/Home', inside)).json()) as DeveloperReport
    const by = named(made.components, 'Seo')?.drawings[0]?.id
    expect(by).toBeNumber()
    expect(made.head).toEqual({
      missing: [{ kind: 'canonical' }],
      entries: [
        { kind: 'title', value: 'Home & more', by: by as number },
        { kind: 'description', value: 'Bread', by: by as number },
      ],
    })
    const main = (await (await inspect(h)).json()) as DeveloperReport
    expect(main.head).toEqual({
      missing: [{ kind: 'title' }, { kind: 'description' }, { kind: 'canonical' }],
      entries: [],
    })

    const run = await hosted('/Home', '--head', '--workspace', 'Spring')
    expect(run.code, run.err).toBe(0)
    expect(run.out).toMatch(/\n {2}Missing\n {4}Canonical\n {2}In the head\n/)
    expect(run.out).toMatch(/\n {4}Title {13}Home & more {2}Seo\n/)
    expect(run.out).not.toContain('Card × 3')
    const json = await hosted('/Home', '--head', '-o', 'json')
    expect(json.code, json.err).toBe(0)
    expect(JSON.parse(json.out).head).toEqual(main.head)
  }, 90_000)

  test('turned off, nobody may ask or read, and the command names the setting', async () => {
    const { id } = (await (await inspect(h)).json()) as DeveloperReport
    const before = await kept()
    h.server.config.developerTools = false
    try {
      const refused = await inspect(h)
      expect(refused.status).toBe(403)
      expect(((await refused.json()) as { title: string }).title).toContain(
        'CROMBOLO_DEVELOPER_TOOLS',
      )
      expect((await report(h, id)).status).toBe(404)
      const run = await hosted('/Home')
      expect(run.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(run.err).toContain('CROMBOLO_DEVELOPER_TOOLS=true')
      expect(await kept()).toBe(before)
    } finally {
      h.server.config.developerTools = true
    }
  }, 60_000)
})

describe('the setting', () => {
  const developerTools = async (env: Record<string, string>) => {
    const proc = Bun.spawnSync({
      cmd: [
        process.execPath,
        '-e',
        "import { loadConfig } from '@crombolo/server'; console.log(loadConfig().developerTools)",
      ],
      cwd: process.cwd(),
      env: { ...process.env, CROMBOLO_SECRET_KEY: 'a'.repeat(40), ...env },
    })
    return proc.stdout.toString().trim()
  }

  test('is on in development alone, unless it says', async () => {
    expect(await developerTools({ NODE_ENV: 'development' })).toBe('true')
    expect(await developerTools({ NODE_ENV: 'production' })).toBe('false')
    const off = { CROMBOLO_DEVELOPER_TOOLS: 'false' }
    expect(await developerTools({ NODE_ENV: 'development', ...off })).toBe('false')
    const on = { CROMBOLO_DEVELOPER_TOOLS: 'true' }
    expect(await developerTools({ NODE_ENV: 'production', ...on })).toBe('true')
  }, 30_000)
})

describe('in a site folder', () => {
  test('the command draws the page here, and says when the tools are off', async () => {
    const here = localSite('inspect-cli')
    try {
      writeFiles(here.dir, {
        ...files,
        'components/actions/notes.ts': `import { Outcome } from '@crombolo/crombolo/server'

export const keep = async () => Outcome.unprocessableContent([], 'Not now.')
`,
        'components/shared/card.tsx': `import { keep } from '../actions/notes.ts'

export const Card = ({ n }) => <form action={keep}>Card {n}</form>
`,
        'tsconfig.json': JSON.stringify({
          compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
        }),
      })
      const run = (args: string[], env: Record<string, string> = {}) => {
        const on = { NODE_ENV: 'development', CROMBOLO_DEVELOPER_TOOLS: 'true' }
        return cliLive(here, args, { ...on, ...env })
      }
      expect(run(['types', 'sync']).code).toBe(0)
      await (await serveSite(here, {}, {}, { eachPublished: true })).db.close()
      const made = run(['content', 'new', '/Home', '--type', 'contentPage'])
      expect(made.code, made.err).toBe(0)

      const drawn = run(['content', 'inspect', '/Home'])
      expect(drawn.code, drawn.err).toBe(0)
      expect(drawn.out).toContain('Frame  components/shared/frame.tsx')
      expect(drawn.out).toContain('Card × 3  components/shared/card.tsx')
      expect(drawn.out).not.toContain(SECRET)

      const data = run(['content', 'inspect', '/Home', '--data'])
      expect(data.code, data.err).toBe(0)
      expect(data.out).toMatch(/title +nothing/)
      expect(data.out).toContain('This render')

      const head = run(['content', 'inspect', '/Home', '--head'])
      expect(head.code, head.err).toBe(0)
      expect(head.out).toMatch(/Missing\n {4}Title\n {4}Description\n {4}Canonical\n/)

      expect(drawn.out).not.toContain('No posts yet.')
      const none = run(['content', 'inspect', '/Home', '--activity'])
      expect(none.out).toContain('No posts yet.')
      expect(none.out).not.toContain('Card × 3')

      const { page } = JSON.parse(run(['content', 'inspect', '/Home', '-o', 'json']).out)

      // Posted in the site's own preview, listed here for the person this folder works as.
      const served = await serveSite(here, { developerTools: true }, {}, { eachPublished: true })
      try {
        const preview = `${V1}/document/${page.key}/preview-url?providerAlias=umbDocumentUrlProvider`
        expect((await served.call(preview)).status).toBe(200)
        const on = `${BACKOFFICE}/crombolo/api/preview/developer-tools`
        expect((await served.put(on, { on: true })).status).toBe(200)
        const html = await (await served.call(`/${page.key}`)).text()
        const body = new FormData()
        body.append('__place', /name="__place" value="([^"]+)"/.exec(html)?.[1] ?? '')
        body.append('__return', `/${page.key}`)
        body.append('note', 'hello there')
        body.append('password', SECRET)
        const posted = await served.call('/crombolo/actions/notes.keep', {
          method: 'POST',
          body,
          headers: { 'sec-fetch-site': 'same-origin' },
        })
        expect(posted.status, await posted.clone().text()).toBe(303)
      } finally {
        await served.db.close()
      }
      const posts = run(['content', 'inspect', '/Home', '--activity', '--components'])
      expect(posts.code, posts.err).toBe(0)
      expect(posts.out).toContain('Card × 3')
      expect(posts.out).toMatch(/notes\.keep {2}Refused 422 {2}Not now\./)
      expect(posts.out).toMatch(/Sent +note: hello there/)
      expect(posts.out).not.toContain(SECRET)

      const timing = run(['content', 'inspect', '/Home', '--timing'])
      expect(timing.code, timing.err).toBe(0)
      expect(timing.out).toMatch(/ms to draw Home\n/)
      expect(timing.out).toMatch(/\n {4}Card × 3 +[\d.]+ ms\n/)

      const off = run(['content', 'inspect', '/Home'], { CROMBOLO_DEVELOPER_TOOLS: 'false' })
      expect(off.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(off.err).toContain('CROMBOLO_DEVELOPER_TOOLS=true')
      expect(run(['content', 'inspect', '/Nowhere']).code).toBe(ERROR_KINDS.not_found.exitCode)
      expect(run(['content', 'inspect']).code).toBe(ERROR_KINDS.usage.exitCode)
    } finally {
      rmSync(here.dir, { recursive: true, force: true })
    }
  }, 300_000)
})
