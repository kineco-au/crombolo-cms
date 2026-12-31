/**
 * Story 806: a page's problems in one list. What a render says its components missed; which type
 * errors are the page's, and whether types were checked at all; a site's own check, waited for or
 * put in the report once it is done; what the command prints and exits with; and the panel's list.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  DeveloperReport,
  ReportComponent,
  ReportDrawing,
  ReportProblem,
} from '@crombolo/common'
import { ContentTypeRepository } from '@crombolo/data'
import { PublishedContent, Renderer, ViewSnapshots } from '@crombolo/render'
import { createTypeWatch, REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { typeFindings } from '../packages/server/src/live-reload.ts'
import { typeProblems } from '../packages/server/src/report-problems.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { localSite, serveSite } from './support/local-site.ts'
import { cliLive, commandBesideLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const each = (components: readonly ReportComponent[]): ReportComponent[] =>
  components.flatMap((one) => [one, ...each(one.children)])
/** The component a number is of. */
const nameOf = (components: readonly ReportComponent[], id: number | null) =>
  each(components).find(({ drawings }) => drawings.some((one) => one.id === id))?.name

const PAGE = `import { Blocks, Gap, usePage } from '@crombolo/crombolo'
import { Footer } from '../shared/footer.tsx'

const hours = {
  contentKey: 'h1',
  settings: null,
  content: { key: 'h1', contentType: { alias: 'openingHours', key: 'o1' }, properties: [] },
}
const Row = () => <li>{usePage().dictionary('row.more')}</li>

export default () => (
  <main>
    <Blocks items={[hours] as never} />
    <ul>{[1, 2, 3].map(() => <Row />)}</ul>
    <Gap reason="The shop has not moved yet" was="Basket()" />
    <Footer />
  </main>
)
`
const FOOTER = `import { usePage } from '@crombolo/crombolo'
export const Footer = () => {
  const { dictionary } = usePage()
  return <footer>{dictionary('footer.legal')}{dictionary('FOOTER.legal')}{dictionary('footer.home')}</footer>
}
`

describe('a render', () => {
  let root: string
  let renderer: Renderer
  const page = new PublishedContent({
    key: '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0806',
    id: 1,
    name: 'Home',
    contentTypeAlias: 'home',
    urlSegment: '',
    url: '/',
    level: 1,
    path: '-1,1',
    sortOrder: 0,
    createDate: new Date(0),
    updateDate: new Date(0),
    properties: [],
  } as never)

  beforeAll(async () => {
    root = mkdtempSync(join(process.cwd(), 'output', 'developer-problems-render-'))
    writeFiles(root, {
      'components/content-types/home.tsx': PAGE,
      'components/shared/footer.tsx': FOOTER,
    })
    const snapshots = new ViewSnapshots({
      sourceDir: join(root, 'components'),
      cacheDir: join(root, '.crombolo'),
    })
    await snapshots.prepare()
    const words = new Map([['footer.home', new Map([['en', 'Home']])]])
    const cache = {
      navigation: async () => ({ ancestors: () => [] }),
      snapshot: async () => ({
        dictionary: words,
        languages: [
          { isoCode: 'es', fallbackIsoCode: 'en' },
          { isoCode: 'en', fallbackIsoCode: null },
        ],
        defaultCulture: 'en',
      }),
      menus: async () => new Map(),
      settings: async () => null,
    }
    renderer = new Renderer({
      cache: cache as never,
      componentsDir: join(root, 'components'),
      snapshots,
    })
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test('says each gap and each item with no words, by the component that has it', async () => {
    const { drawn } = await renderer.renderModel(page, 'es', { preview: true, developer: true })
    if (!drawn) throw new Error('no report')
    const said = drawn.missed?.map(({ by, ...one }) => [one, nameOf(drawn.components, by)])
    expect(said).toContainEqual([
      { kind: 'gap', reason: 'The shop has not moved yet', was: 'Basket()' },
      'home',
    ])
    expect(said).toContainEqual([
      { kind: 'dictionary', key: 'footer.legal', culture: 'es' },
      'Footer',
    ])
    expect(said).toContainEqual([{ kind: 'dictionary', key: 'row.more', culture: 'es' }, 'Row'])
    // English stands in for it, as the language is set up to have.
    expect(JSON.stringify(said)).not.toContain('footer.home')
  })

  test('that nobody asked to look into keeps none, and is the same page', async () => {
    const plain = await renderer.renderModel(page, 'es', { preview: true })
    expect(plain.drawn).toBeUndefined()
    const asked = await renderer.renderModel(page, 'es', { preview: true, developer: true })
    if (plain.status !== 'ok' || asked.status !== 'ok') throw new Error('not drawn')
    expect(asked.html.replace(/<!--\/?[cf]:\d+-->/g, '')).toBe(plain.html)
  })
})

describe('the type check', () => {
  const at = (file: string, code = 2322) => `${file}(3,5): error TS${code}: Type 'a' is wrong.`
  const found = (...problems: string[]) => typeFindings({ checked: true, problems })

  test('counts as checked only where the compiler got as far as types', () => {
    expect(found()).toEqual({ state: 'checked', problems: [] })
    expect(found(at('components/a.tsx'), 'More of it.')).toEqual({
      state: 'checked',
      problems: [{ file: 'components/a.tsx', line: 3, message: "Type 'a' is wrong." }],
    })
    // A file that does not parse stops every other one being checked.
    const unread = found(at('components/a.tsx', 1005))
    expect(unread).toMatchObject({ state: 'unchecked', problems: [{ line: 3 }] })
    expect(unread.note).toBe('types were not checked: components/a.tsx does not parse')
    expect(found(at('components/a.tsx', 1005), at('components/b.tsx')).state).toBe('checked')
    expect(found("error TS18003: No inputs were found in 'x'.").state).toBe('unchecked')
    expect(found(at('tsconfig.json', 5023)).state).toBe('unchecked')
    expect(found('Segmentation fault').state).toBe('unchecked')
    expect(
      typeFindings({ checked: false, problems: [], note: 'types were not checked: x' }),
    ).toEqual({ state: 'unchecked', problems: [], note: 'types were not checked: x' })
  })

  test('is still being made until the latest change’s is done', async () => {
    let round = 0
    const watch = createTypeWatch({
      check: async () => {
        const own = ++round
        await Bun.sleep(20)
        if (own === 3) throw new Error('no compiler')
        return { checked: true, problems: [at(`components/${own}.tsx`)] }
      },
      onFindings: () => {},
    })
    expect(watch.latest().state).toBe('checking')
    void watch.schedule()
    void watch.schedule()
    expect(watch.latest().state).toBe('checking')
    expect((await watch.settled()).problems[0]?.file).toBe('components/2.tsx')
    expect(watch.latest().state).toBe('checked')
    watch.schedule().catch(() => {})
    expect(await watch.settled()).toMatchObject({ state: 'unchecked', problems: [] })
  })

  test('is the page’s for the files it drew from and what they import', () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'developer-problems-files-'))
    try {
      writeFiles(root, {
        'components/page.tsx': "import { a } from './lib/a'\nexport default () => a()\n",
        'components/card.tsx': "import { b } from './lib/b.ts'\nexport const Card = () => b\n",
        'components/lib/a.ts': "import { b } from './b.ts'\nexport const a = () => b\n",
        'components/lib/b.ts': 'export const b = 1\n',
        'components/other.tsx': 'export const Other = () => null\n',
      })
      const drawing = (id: number) => ({ id }) as ReportDrawing
      const components = [
        {
          name: 'page',
          file: 'components/page.tsx',
          drawings: [drawing(1)],
          children: [
            {
              name: 'Card',
              file: 'components/card.tsx',
              drawings: [drawing(2), drawing(3)],
              children: [],
            },
          ],
        },
      ] as unknown as ReportComponent[]
      const errors = ['page.tsx', 'card.tsx', 'lib/a.ts', 'lib/b.ts', 'other.tsx'].map((name) => ({
        file: `components/${name}`,
        line: 1,
        message: 'wrong',
      }))
      const folders = { siteDir: root, componentsDir: join(root, 'components') }
      expect(typeProblems(errors, components, folders)).toEqual(
        [
          ['page.tsx', 1],
          ['card.tsx', 2],
          ['lib/a.ts', 1],
          ['lib/b.ts', 2],
        ].map(([name, by]) => ({
          kind: 'type',
          file: `components/${name}`,
          line: 1,
          message: 'wrong',
          by,
        })) as ReportProblem[],
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

const SITE = {
  'schema/schema.ts': SCHEMA_TS,
  'package.json': '{ "name": "site", "type": "module" }\n',
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: 'react-jsx',
      jsxImportSource: '@crombolo/crombolo',
      strict: true,
      skipLibCheck: true,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: ['bun'],
    },
    include: ['components'],
  }),
  'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  'components/content-types/plainPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const plainPage = pageType({ name: 'Plain page', allowAtRoot: true })
`,
  'components/content-types/plainPage.tsx': 'export default () => <main>Plain</main>\n',
  'components/content-types/barePage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const barePage = pageType({ name: 'Bare page', allowAtRoot: true })
`,
  'components/content-types/contentPage.tsx': PAGE,
  'components/shared/footer.tsx': FOOTER.replace(
    'const { dictionary }',
    'const year: string = 2026\n  const { dictionary }',
  ),
  'components/shared/unused.tsx': 'export const unused: string = 1\n',
}
const TYPE_ERROR = {
  kind: 'type' as const,
  file: 'components/shared/footer.tsx',
  line: 3,
  message: "Type 'number' is not assignable to type 'string'.",
}

describe('on a site', () => {
  let root: string
  let h: Harness
  let workspace: string
  let listening: ReturnType<typeof Bun.serve>
  let token: string
  const keys = new Map<string, string>()

  const inspect = async (page: string, headers: Record<string, string> = {}, waits = true) => {
    const response = await h.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/inspect/${encodeURIComponent(page)}${waits ? '?types=settled' : ''}`,
        { method: 'POST', headers: { authorization: `Bearer ${await h.bearer()}`, ...headers } },
      ),
    )
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json()) as DeveloperReport
  }
  const kinds = (report: DeveloperReport) => report.problems?.list.map(({ kind }) => kind)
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

  beforeAll(async () => {
    root = mkdtempSync(join(process.cwd(), 'output', 'developer-problems-'))
    writeFiles(root, SITE)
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
        development: true,
        liveReload: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          oidcIssuers: [],
        },
      },
    })
    h.server.jobs.stop()
    for (const [name, alias] of [
      ['Home', 'contentPage'],
      ['Plain', 'plainPage'],
      ['Bare', 'barePage'],
    ] as const) {
      const type = (await new ContentTypeRepository(h.server.db).byAlias(alias))?.key
      const made = await send('POST', `${V1}/document`, {
        documentType: { id: type },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      keys.set(name, made.headers.get('umb-generated-resource') as string)
    }
    const opened = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    workspace = ((await opened.json()) as { key: string }).key
    listening = Bun.serve({
      port: 0,
      idleTimeout: 120,
      fetch: (request) => h.server.fetch(request),
    })
    writeFileSync(join(root, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    token = (
      (await (
        await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'problems' })
      ).json()) as { token: string }
    ).token
  }, 120_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.server.close()
    await h?.db.close().catch(() => {})
    rmSync(root, { recursive: true, force: true })
  })

  const command = (...args: string[]) =>
    commandBesideLive(['content', 'inspect', ...args, '--profile', 'prod'], {
      cwd: root,
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
        CROMBOLO_TOKEN: token,
      },
    })

  test('each problem is listed by its component, once, and only the page’s own', async () => {
    const { problems, components } = await inspect('/Home')
    expect(problems?.types).toEqual({ state: 'checked' })
    const said = problems?.list.map(({ by, ...one }) => [one, nameOf(components, by)])
    expect(said).toEqual([
      [TYPE_ERROR, 'Footer'],
      [{ kind: 'missing', of: 'block', type: 'openingHours' }, 'openingHours'],
      [{ kind: 'dictionary', key: 'row.more', culture: 'en-US', name: expect.any(String) }, 'Row'],
      [{ kind: 'gap', reason: 'The shop has not moved yet', was: 'Basket()' }, 'contentPage'],
      [
        { kind: 'dictionary', key: 'footer.legal', culture: 'en-US', name: expect.any(String) },
        'Footer',
      ],
      [
        { kind: 'dictionary', key: 'footer.home', culture: 'en-US', name: expect.any(String) },
        'Footer',
      ],
    ])
  }, 60_000)

  test('a page with none has none, and one whose type has no component says so', async () => {
    expect((await inspect('/Plain')).problems).toEqual({ types: { state: 'checked' }, list: [] })
    const bare = await inspect('/Bare')
    expect(bare.status).toBe('noTemplate')
    expect(bare.problems?.list).toEqual([
      { kind: 'missing', of: 'page', type: 'barePage', typeName: 'Bare page', by: null },
    ])
  }, 60_000)

  test('a report made during the check says so, and is put right once it is done', async () => {
    const file = join(root, 'components', 'shared', 'unused.tsx')
    writeFileSync(file, 'export const unused: string = 2\n')
    await h.server.snapshots?.refresh?.()
    const deadline = Date.now() + 20_000
    let report = await inspect('/Home', {}, false)
    while (report.problems?.types.state !== 'checking' && Date.now() < deadline) {
      await Bun.sleep(20)
      report = await inspect('/Home', {}, false)
    }
    expect(report.problems?.types).toEqual({ state: 'checking' })
    expect(kinds(report)).not.toContain('type')
    const read = async () =>
      (await (
        await h.call(`${BACKOFFICE}/crombolo/api/preview/report/${report.id}`)
      ).json()) as DeveloperReport
    let kept = await read()
    while (kept.problems?.types.state === 'checking' && Date.now() < deadline + 20_000) {
      await Bun.sleep(100)
      kept = await read()
    }
    expect(kept.problems?.types).toEqual({ state: 'checked' })
    expect(kept.problems?.list[0]).toMatchObject(TYPE_ERROR)
    // The posts' own part is added to an answer, never kept.
    const rest = { problems: undefined, activity: undefined }
    expect({ ...kept, ...rest }).toEqual({ ...report, ...rest })
  }, 60_000)

  test('the command lists them and exits with what it found', async () => {
    const run = await command('/Home', '--problems')
    expect(run.code, run.err).toBe(OUTCOMES.problems_found.code)
    expect(run.out).toMatch(
      /\n {2}Type errors\n {4}components\/shared\/footer\.tsx:3 {2}Type 'number' .* {2}Footer\n/,
    )
    expect(run.out).toMatch(
      /\n {2}Missing components\n {4}openingHours has no component {2}a block on Home {2}contentPage\n {4}The shop has not moved yet {2}was Basket\(\) {2}contentPage\n/,
    )
    expect(run.out).toMatch(
      /\n {2}No words in .+\n {4}row\.more {2}Row\n {4}footer\.legal {2}Footer\n {4}footer\.home {2}Footer\n/,
    )
    expect(run.out).not.toContain('not checked')

    const json = await command('/Home', '--problems', '-o', 'json')
    expect(json.code, json.err).toBe(OUTCOMES.problems_found.code)
    expect(JSON.parse(json.out).problems.list).toHaveLength(6)

    const plain = await command('/Plain', '--problems')
    expect(plain.code, plain.err).toBe(0)
    expect(plain.out).toMatch(/\n {2}No problems\.\n$/)
    // Asked for something else, it is no check.
    expect((await command('/Home')).code).toBe(0)
    expect((await command('/Nowhere', '--problems')).code).toBe(ERROR_KINDS.not_found.exitCode)
  }, 90_000)

  test('a workspace that changed the code has no type checked, and says so', async () => {
    const inside = { 'crombolo-workspace': workspace }
    expect((await inspect('/Home', inside)).problems?.types.state).toBe('checked')
    await send(
      'PUT',
      `${V1}/partial-view/${encodeURIComponent('shared/footer.tsx')}`,
      { content: 'export const Footer = () => <footer>Spring</footer>\n' },
      workspace,
    )
    const report = await inspect('/Home', inside)
    expect(report.problems?.types).toEqual({
      state: 'unchecked',
      note: 'types were not checked: this workspace changed the code',
    })
    expect(kinds(report)).toEqual(['missing', 'dictionary', 'gap'])
    const run = await command('/Plain', '--problems', '--workspace', 'Spring')
    expect(run.code, run.err).toBe(0)
    expect(run.out).toMatch(
      /\n {2}No problems\.\n {2}Types were not checked: this workspace changed the code\n$/,
    )
  }, 90_000)
})

describe('outside development', () => {
  test('what the render missed is listed, and types were not checked', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'developer-problems-off-'))
    let h: Harness | undefined
    try {
      writeFiles(root, SITE)
      h = await signedInServer({
        eachPublished: true,
        config: {
          siteDir: root,
          schemaDir: join(root, 'schema'),
          componentsDir: join(root, 'components'),
          componentsCacheDir: join(root, '.cache', 'components'),
          developerTools: true,
          development: false,
          liveReload: false,
          remote: {
            enabled: true,
            environment: 'production',
            protected: false,
            approvals: false,
            maxUploadBytes: 1024 ** 2,
            oidcIssuers: [],
          },
        },
      })
      const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
      await h.post(`${V1}/document`, {
        documentType: { id: type },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      })
      const response = await h.server.fetch(
        new Request(
          `${ORIGIN}${REMOTE_API_PATH}/environments/production/inspect/%2FHome?types=settled`,
          { method: 'POST', headers: { authorization: `Bearer ${await h.bearer()}` } },
        ),
      )
      expect(response.status, await response.clone().text()).toBe(200)
      const { problems } = (await response.json()) as DeveloperReport
      expect(problems?.types).toEqual({
        state: 'off',
        note: 'types were not checked: this site is not in development',
      })
      expect(problems?.list.map(({ kind }) => kind)).toEqual([
        'missing',
        'dictionary',
        'gap',
        'dictionary',
        'dictionary',
      ])
    } finally {
      await h?.db.close()
      rmSync(root, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('in a site folder', () => {
  test('the command waits for the site’s own type check', async () => {
    const here = localSite('problems-cli')
    try {
      writeFiles(here.dir, SITE)
      const run = (args: string[]) =>
        cliLive(here, args, { NODE_ENV: 'development', CROMBOLO_DEVELOPER_TOOLS: 'true' })
      expect(run(['types', 'sync']).code).toBe(0)
      await (await serveSite(here, {}, {}, { eachPublished: true })).db.close()
      const made = run(['content', 'new', '/Home', '--type', 'contentPage'])
      expect(made.code, made.err).toBe(0)
      const found = run(['content', 'inspect', '/Home', '--problems'])
      expect(found.code, found.err).toBe(OUTCOMES.problems_found.code)
      expect(found.out).toContain('components/shared/footer.tsx:3')
      expect(found.out).not.toContain('not checked')
    } finally {
      rmSync(here.dir, { recursive: true, force: true })
    }
  }, 120_000)
})

describe('the panel', async () => {
  const PLUGIN = '../packages/backoffice-host/plugin'
  // biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
  type Loose = any
  const { treeOf } = (await import(`${PLUGIN}/developer-tools-model.js`)) as Loose
  const { problemCount, problemsOf } = (await import(
    `${PLUGIN}/developer-tools-problems-model.js`
  )) as Loose
  const { DeveloperToolsState } = (await import(`${PLUGIN}/developer-tools-state.js`)) as Loose

  const drawn = (id: number, more: Partial<ReportDrawing> = {}): ReportDrawing => ({
    id,
    placed: true,
    within: id === 1 ? null : 1,
    by: id === 1 ? null : 1,
    props: {},
    ms: 1,
    empty: false,
    ...more,
  })
  const one = (name: string, drawings: ReportDrawing[], more = {}): ReportComponent => ({
    name,
    kind: 'component',
    file: `components/${name}.tsx`,
    drawings,
    children: [],
    ...more,
  })
  const report = (list: ReportProblem[], state = 'checked') =>
    ({
      page: { name: 'Home' },
      components: [
        one('homePage', [drawn(1)], {
          children: [
            one('ProductCard', [drawn(2), drawn(3)]),
            one('openingHours', [drawn(4)], { file: null, missing: true }),
            one('Footer', [drawn(5)]),
          ],
        }),
      ],
      problems: { types: { state }, list },
    }) as unknown as DeveloperReport
  const ALL: ReportProblem[] = [
    {
      kind: 'type',
      file: 'components/ProductCard.tsx',
      line: 14,
      message: "Property 'price' is missing",
      by: 2,
    },
    { kind: 'missing', of: 'block', type: 'openingHours', typeName: 'Opening hours', by: 4 },
    { kind: 'gap', reason: 'Not moved yet', was: 'Basket()', by: 5 },
    { kind: 'dictionary', key: 'footer.legal', culture: 'es', name: 'Spanish', by: 5 },
  ]
  const shown = (of: DeveloperReport) => problemsOf(of, treeOf(of))

  test('lists them as drawn, each with its component and its place', () => {
    const of = report(ALL)
    expect(problemCount(of)).toBe(4)
    const { parts, none, note } = shown(of)
    expect([none, note]).toEqual([false, undefined])
    expect(parts.map(({ title }: Loose) => title)).toEqual([
      'Type errors',
      'Missing components',
      'No words in Spanish',
    ])
    const [[type], [missing, gap], [words]] = parts.map(({ rows }: Loose) => rows)
    expect(type).toMatchObject({
      said: [
        { text: 'Property ', code: false },
        { text: 'price', code: true },
        { text: ' is missing', code: false },
      ],
      at: 'components/ProductCard.tsx:14',
      by: { name: 'ProductCard' },
    })
    expect(missing).toMatchObject({
      said: [{ text: 'Opening hours has no component' }],
      of: 'A block on Home',
      by: { name: 'homePage' },
    })
    expect(gap).toMatchObject({ said: [{ text: 'Not moved yet' }], of: 'Was: Basket()' })
    expect(words).toMatchObject({
      said: [{ text: 'footer.legal', code: true }],
      by: { name: 'Footer', href: expect.stringContaining('partial-view/edit/') },
    })
  })

  test('selecting one outlines its place: every one of a list, and the missing block itself', async () => {
    const of = report(ALL)
    const outlined: string[][] = []
    const state = new DeveloperToolsState({
      page: {
        mode: () => {},
        outline: (all: { label: string }[]) => outlined.push(all.map(({ label }) => label)),
      },
      read: async () => of,
      changed: () => {},
    })
    await state.ready('r1')
    const [[type], [missing]] = shown(of).parts.map(({ rows }: Loose) => rows)
    state.select(type.key)
    expect(outlined.at(-1)).toEqual(['ProductCard 1', 'ProductCard 2'])
    state.select(missing.key)
    expect(outlined.at(-1)).toEqual(['openingHours'])
  })

  test('says there are none, and never without saying that types were not checked', () => {
    const [missing] = ALL.slice(1)
    const says = (list: ReportProblem[], state: string) => {
      const { none, note } = shown(report(list, state))
      return [none, note]
    }
    expect(says([], 'checked')).toEqual([true, undefined])
    for (const state of ['unchecked', 'off'])
      expect(says([], state)).toEqual([true, 'Types were not checked.'])
    expect(says([], 'checking')).toEqual([true, 'Checking types…'])
    expect(says([missing as ReportProblem], 'unchecked')[1]).toBe('Types were not checked.')
    // As drawn, for a site that is not in development.
    expect(says([missing as ReportProblem], 'off')).toEqual([false, undefined])
    const threw = report([])
    ;(threw.components[0] as ReportComponent).drawings = [drawn(1, { threw: 'No url' })]
    expect(shown(threw)).toMatchObject({ none: false, threw: ['homePage threw: No url'] })
    expect(problemCount(threw)).toBe(1)
  })

  test('reads the report again while types are checked, and keeps what is selected', async () => {
    const answers = [report([], 'checking'), report([], 'checking'), report(ALL.slice(0, 1))]
    let reads = 0
    let draws = 0
    const state = new DeveloperToolsState({
      page: { mode: () => {}, outline: () => {} },
      read: async () => answers[Math.min(reads++, 2)],
      // Read as the report is read again: neither loses the other.
      readPosts: async () => {
        await Bun.sleep(2)
        return [{ id: 'p1' }]
      },
      changed: () => draws++,
      wait: async () => {},
    })
    await state.ready('r1')
    state.select(treeOf(answers[0])[0].key)
    await Bun.sleep(10)
    expect(reads).toBe(3)
    expect(draws).toBe(4)
    expect(state.posts).toEqual([{ id: 'p1' }])
    expect(problemCount(state.report)).toBe(1)
    expect(state.selected.name).toBe('homePage')

    let closedReads = 0
    const closed = new DeveloperToolsState({
      page: { mode: () => {}, outline: () => {} },
      read: async () => {
        closedReads++
        return report([], 'checking')
      },
      changed: () => {},
      wait: () => Bun.sleep(10),
    })
    await closed.ready('r2')
    closed.stop()
    await Bun.sleep(30)
    expect(closedReads).toBe(1)
  })
})
