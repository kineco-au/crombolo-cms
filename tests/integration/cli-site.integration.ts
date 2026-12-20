/**
 * Stories 252 and 613: the walkthroughs, run as a reader follows them. "Your first
 * site" goes from `crombolo init` to a page served, and each of the others starts
 * from a copy of the site it made, so none can come to need another. No command's
 * text output names a definition file: only `init`'s one line about what to commit,
 * and the commands whose job is files.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: it spawns
 * processes and boots servers. `bun run test:integration` runs it, and CI does.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import type { ServerHandle } from '@crombolo/server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { docsSections } from '../../scripts/docs-site.ts'
import { listSites, stageTemplates } from '../../scripts/sites.ts'
import { words } from '../support/doc-commands.ts'
import { ORIGIN, signIn, V1 } from '../support/harness.ts'
import {
  copySiteDatabase,
  dropSiteDatabases,
  onPostgres,
  type SiteDatabase,
  siteDatabase,
} from './support/database.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')

/** The commands whose job is files, which name them. */
const FILE_COMMANDS = ['generate', 'content export', 'site export', 'site build']

const FIRST = 'your-first-site'
const SITE = 'riverside-bakery'

const unescapeHtml = (html: string) =>
  html
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')

interface Run {
  args: string[]
  code: number
  out: string
}

/** How a test follows a walkthrough beyond running its commands. */
interface Following {
  /** Done by hand before the step of that title: what it asks for outside the terminal. */
  by?: Record<string, (site: string) => Promise<void>>
  /** Done in place of the step's commands, where one waits on the reader: what it printed. */
  instead?: Record<string, (site: string) => Promise<string>>
  /** Steps a reader takes that the run takes for them, or that need what the run has not. */
  skip?: string[]
  /** The step where an outside service comes in: followed up to it, and no further. */
  until?: string
  /** A placeholder in the steps, filled from the first output that matches. */
  vars?: Record<string, RegExp>
  /** The reader's choice, where it is not the run's database. */
  option?: 'SQLite' | 'Postgres'
}

interface Serving {
  url: string
  banner: string
  stop(): Promise<void>
}

describe('a site built from the command line, and shipped as a bundle', () => {
  let dir: string
  const runs: Run[] = []
  const running: Serving[] = []
  /** Each Postgres site's database, by its folder. */
  const databases = new Map<string, SiteDatabase>()
  const siteDir = (name: string) => join(dir, name)
  /** The templates `init` offers, staged when a walkthrough starts from one of the sites. */
  let templates: string | undefined

  /** A reader's own environment: nothing of this run's set, and on Postgres their database. */
  function environment(site: string): Record<string, string> {
    const reader = Object.fromEntries(
      Object.entries(process.env as Record<string, string>).filter(
        ([name]) => !name.startsWith('CROMBOLO_') && name !== 'NODE_ENV' && name !== 'PORT',
      ),
    )
    return {
      ...reader,
      CROMBOLO_LOGS_DIR: join(dir, 'logs', site),
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      // A sign-in is kept with the run, not in the machine's keychain.
      CROMBOLO_CREDENTIALS: 'file',
      CROMBOLO_CREDENTIALS_FILE: join(dir, 'credentials', site),
      ...(templates ? { CROMBOLO_TEMPLATES_DIR: templates } : {}),
      ...(databases.has(site)
        ? { CROMBOLO_POSTGRES_URL: databases.get(site)?.where as string }
        : {}),
    }
  }

  async function cli(site: string, ...args: string[]): Promise<Run> {
    const proc = Bun.spawn(['bun', CLI, ...args], {
      cwd: siteDir(site),
      env: environment(site),
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => proc.kill(), 60_000)
    try {
      const [out, err] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ])
      const run = { args, code: await proc.exited, out: `${out}${err}` }
      runs.push(run)
      return run
    } finally {
      clearTimeout(timer)
    }
  }

  const ok = async (site: string, ...args: string[]) => {
    const run = await cli(site, ...args)
    expect(run.code, `crombolo ${args.join(' ')}\n${run.out}`).toBe(0)
    return run
  }

  async function serve(site: string, ...args: string[]): Promise<Serving> {
    const proc = Bun.spawn(['bun', CLI, 'start', ...args], {
      cwd: siteDir(site),
      env: { ...environment(site), PORT: '0' },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => proc.kill(), 60_000)
    const decoder = new TextDecoder()
    let banner = ''
    const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader()
    while (!banner.includes('└─')) {
      const { value, done } = await reader.read()
      if (done) break
      banner += decoder.decode(value)
    }
    // What the start says after its banner can arrive in a chunk of its own on a slow machine.
    const idle = () => new Promise<undefined>((resolve) => setTimeout(resolve, 1_000))
    while (banner.includes('└─')) {
      const next = await Promise.race([reader.read(), idle()])
      if (!next || next.done) break
      banner += decoder.decode(next.value)
    }
    await reader.cancel()
    clearTimeout(timer)
    const url = /site\s+(http:\/\/\S+)/.exec(banner)?.[1] ?? ''
    if (!url) {
      const error = await new Response(proc.stderr).text()
      await proc.exited
      throw new Error(`${site} did not start:\n${banner}${error}`)
    }
    const server: Serving = {
      url,
      banner,
      async stop() {
        proc.kill()
        await proc.exited
        running.splice(running.indexOf(server), 1)
      },
    }
    running.push(server)
    return server
  }

  const page = async (server: Serving, path: string) => {
    const response = await fetch(new URL(path, server.url))
    expect(response.status, `${path} on ${server.url}`).toBe(200)
    return await response.text()
  }

  beforeAll(() => {
    mkdirSync(join(ROOT, 'output'), { recursive: true })
    dir = mkdtempSync(join(ROOT, 'output', 'cli-site-'))
  })

  afterAll(async () => {
    for (const server of [...running]) await server.stop()
    await dropSiteDatabases()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  /** A message as it reads, whatever spacing, boxes or line breaks it is printed with. */
  const plain = (text: string) => text.replace(/[\s│]+/g, ' ')

  /** Every quoted thing in what a step says to expect is printed, or is a file or setting it made. */
  async function expectSeen(slug: string, title: string, see: string, at: string, out: string) {
    for (const [, html] of see.matchAll(/<code>(.*?)<\/code>/gs)) {
      const quoted = unescapeHtml(html as string)
      if (quoted.startsWith('bunx crombolo ')) {
        await ok(at, ...words(quoted).slice(2))
        continue
      }
      const env = join(siteDir(at), '.env')
      const there =
        plain(out).includes(plain(quoted)) ||
        existsSync(join(siteDir(at), quoted)) ||
        (existsSync(env) && readFileSync(env, 'utf8').includes(quoted))
      expect(there, `${slug}, ${title}: "${quoted}" is not in\n${out}`).toBe(true)
    }
  }

  /**
   * Follows a walkthrough from a folder, as a reader who picks SQLite, or Postgres when
   * the run is on it. `served` is what each start shows, in order; `by` does by hand
   * what a step asks for in the back office.
   */
  async function follow(
    slug: string,
    from: string,
    served: Array<Record<string, string[]>>,
    {
      by = {},
      instead = {},
      skip = [],
      until,
      vars = {},
      option = onPostgres ? 'Postgres' : 'SQLite',
    }: Following = {},
  ) {
    const walk = docsSections().walkthroughs.children.find((p) => p.slug === slug)?.walkthrough
    if (!walk) throw new Error(`no walkthrough ${slug}`)
    let at = from
    let starts = 0
    const start = async (...args: string[]) => {
      const server = await serve(at, ...args)
      for (const [path, wanted] of Object.entries(served[starts++] ?? {})) {
        const html = await page(server, path)
        for (const text of wanted) expect(html, `${slug}: ${path}, start ${starts}`).toContain(text)
      }
      await server.stop()
      return server.banner
    }
    const steps = walk.stages.flatMap((stage) => stage.steps)
    const left = new Set([
      ...Object.keys(by),
      ...Object.keys(instead),
      ...skip,
      ...(until ? [until] : []),
    ])
    const filled = new Map<string, string>()
    const fill = (text: string) =>
      [...filled].reduce((done, [name, value]) => done.replaceAll(name, value), text)
    // A database the reader starts is for the folder they make next, or the one a command
    // names by its address: that address is the run's own database instead.
    let database: SiteDatabase | undefined
    for (const step of steps.filter((step) => !step.only || step.only === option)) {
      if (step.title === until) {
        left.delete(step.title)
        break
      }
      if (left.delete(step.title) && skip.includes(step.title)) continue
      let out = ''
      await by[step.title]?.(at)
      const done = instead[step.title]
      if (done) out += await done(at)
      for (const code of done ? [] : step.code) {
        if (code.file) {
          mkdirSync(dirname(join(siteDir(at), code.file)), { recursive: true })
          writeFileSync(join(siteDir(at), code.file), fill(code.text))
          continue
        }
        if (code.lang !== 'sh') continue
        for (const line of fill(code.text)
          .replaceAll(/\\\n\s*/g, ' ')
          .split('\n'))
          for (const segment of line.split('&&')) {
            const [first, ...rest] = words(segment)
            // Checks of the reader's own machine change nothing here
            if (first === 'uname' || (first === 'bun' && rest[0] === '--version')) continue
            if (first === 'docker' && rest[0] === 'info') continue
            // Claude Code is the reader's own: what it does is done by the test, as it does it
            if (first === 'claude') continue
            // The run has a Postgres server already: the site gets a database on it.
            if (first === 'docker' && rest[0] === 'run') database = await siteDatabase(dir, slug)
            else if (first === 'mkdir') {
              const made = relative(dir, join(dir, at, rest[0] as string))
              mkdirSync(join(dir, made))
              if (database) databases.set(made, database)
              database = undefined
            } else if (first === 'cd') at = relative(dir, join(dir, at, rest[0] as string))
            else if (first === 'bun' && rest[0] === 'start') out += await start()
            else if (first === 'bunx') {
              const named = database
              const args = rest
                .slice(1)
                .map((arg) => (named && /^postgres:\/\//.test(arg) ? named.where : arg))
              if (named && args.includes(named.where)) {
                databases.set(at, named)
                database = undefined
              }
              if (args[0] === 'start') out += await start(...args.slice(1))
              else out += (await ok(at, ...args)).out
            } else if (!(first === 'bun' && rest[0] === 'install') && first !== undefined)
              throw new Error(`${slug}, ${step.title}: no way to run "${segment.trim()}"`)
          }
      }
      for (const [name, pattern] of Object.entries(vars))
        if (!filled.has(name)) {
          const found = pattern.exec(out)?.[1]
          if (found) filled.set(name, found)
        }
      if (out && step.see) await expectSeen(slug, step.title, fill(step.see), at, out)
    }
    expect([...filled.keys()].sort(), `${slug}: placeholders filled`).toEqual(
      Object.keys(vars).sort(),
    )
    expect(starts, slug).toBe(served.length)
    expect([...left], `${slug}: steps it no longer has`).toEqual([])
  }

  /** A copy of a site, its database with it, in a folder of the topic's own. */
  async function copyOf(made: string, topic: string): Promise<string> {
    mkdirSync(join(dir, topic))
    const name = made.split('/').pop() as string
    cpSync(join(dir, made), join(dir, topic, name), { recursive: true })
    const site = join(topic, name)
    const database = databases.get(made)
    if (database) databases.set(site, await copySiteDatabase(database, topic))
    return site
  }

  /** A copy of the first site. */
  const bakery = (topic: string) => copyOf(SITE, topic)

  /** Harbourstone, made once by its own walkthrough, for those that build on it. */
  let harbourstone: Promise<string> | undefined
  const HARBOURSTONE_PAGES = {
    '/': ['Harbourstone</h1>'],
    '/shop': ['Shop</h1>', '$34.00'],
    '/bottlings/haar': ['Haar</h1>', 'Add to cart'],
    '/contact': ['Write to the cove.</h1>'],
  }
  /** Before a release is on npm its packages cannot be installed: `crombolo install` is skipped. */
  const UNPUBLISHED = ['Install its extension']
  function fromTemplates(): void {
    if (templates) return
    templates = join(dir, 'templates')
    stageTemplates(templates, listSites())
  }
  const harbourstoneSite = () => {
    harbourstone ??= (async () => {
      fromTemplates()
      await follow('harbourstone', '', [HARBOURSTONE_PAGES], { skip: UNPUBLISHED })
      return 'harbourstone'
    })()
    return harbourstone
  }

  const shows = async (site: string) =>
    JSON.parse((await ok(site, 'site', 'show', '-o', 'json')).out)

  const home = { '/': ['<h1>Home</h1>'] }

  beforeAll(async () => {
    await follow(FIRST, '', [home])
    expect((await shows(SITE)).name).toBe('Riverside Bakery')
    expect(existsSync(join(dir, SITE, 'crombolo.sqlite'))).toBe(!onPostgres)
  }, 300_000)

  test('Pages and blocks: the page shows its block, and the one beneath it', async () => {
    await follow('pages-and-blocks', await bakery('blocks'), [
      {
        '/': ['<h1>Home</h1>', '<h2 class="highlight">Sourdough, baked daily</h2>'],
        '/visit-us': ['<h1>Visit us</h1>'],
      },
    ])
  }, 300_000)

  test('A contact form: the page draws the form', async () => {
    const site = await bakery('form')
    await follow('a-contact-form', site, [{ '/': ['<h1>Home</h1>', '<form', 'Message'] }])
    expect((await shows(site)).forms).toEqual([{ alias: 'contact', name: 'Contact us' }])
  }, 300_000)

  test('Work in a workspace: visitors see the change once it is merged, and not before', async () => {
    const site = await bakery('workspace')
    await follow('work-in-a-workspace', site, [])
    const merged = await serve(site)
    expect(await page(merged, '/')).toContain('<h1>Fresh every morning</h1>')
    await merged.stop()
  }, 300_000)

  test('Editors and approvals: the group, and the workflow that asks it', async () => {
    const site = await bakery('approvals')
    await follow('editors-and-approvals', site, [])
    const shown = await shows(site)
    expect(shown.workflows.map((w: { alias: string }) => w.alias)).toEqual(['signOff'])
    expect(shown.userGroups).toContainEqual({ alias: 'editors', name: 'Editors', source: 'site' })
  }, 300_000)

  test('Webhooks: the webhook is there', async () => {
    const site = await bakery('webhooks')
    await follow('webhooks', site, [])
    expect((await shows(site)).webhooks.map((w: { alias: string }) => w.alias)).toEqual([
      'published',
    ])
  }, 300_000)

  test('Ship the site: a second site serves the same page', async () => {
    await follow('ship-the-site', await bakery('ship'), [home])
  }, 300_000)

  test('Members-only pages: someone not signed in gets the sign-in form at the page', async () => {
    await follow('members-only-pages', await bakery('members'), [
      {
        '/': ['<h1>Home</h1>'],
        '/members': ['<h1>Sign in</h1>', 'action="/umbraco/members/login"', 'value="/members"'],
      },
    ])
  }, 300_000)

  // From SQLite onto Postgres: the run on Postgres has the server to move it to, and its
  // bakery is on Postgres already, so the reader's SQLite one is made for it.
  test.skipIf(!onPostgres)(
    'Run on Postgres: the site moved in place serves the same page',
    async () => {
      mkdirSync(join(dir, 'postgres'))
      await follow(FIRST, 'postgres', [home], { option: 'SQLite' })
      const site = join('postgres', SITE)
      await follow('run-on-postgres', site, [home])
      expect(existsSync(join(siteDir(site), 'crombolo.sqlite'))).toBe(false)
      expect(readFileSync(join(siteDir(site), '.env'), 'utf8')).toContain('CROMBOLO_DB=postgres\n')
    },
    300_000,
  )

  test('Back up and restore: the change shows, is gone, then is back', async () => {
    await follow('back-up-and-restore', await bakery('backup'), [
      { '/': ['<h1>Closed for the holidays</h1>'] },
      home,
      { '/': ['<h1>Closed for the holidays</h1>'] },
    ])
  }, 300_000)

  test('Deploy from CI: the pages are written, up to the hosted site', async () => {
    const site = await bakery('ci')
    await follow('deploy-from-ci', site, [], { until: 'Name the hosted site' })
    expect(existsSync(join(dir, site, 'content/pages/home.ts'))).toBe(true)
  }, 300_000)

  test('A site in several languages: French written here, German from a translator', async () => {
    const lang = (culture: string, title: string) => [
      `<html lang="${culture}">`,
      `<h1>${title}</h1>`,
      '<a href="/fr/" hreflang="fr-FR" lang="fr-FR">Français</a>',
      '<a href="/de/" hreflang="de-DE" lang="de-DE">Deutsch</a>',
    ]
    await follow(
      'a-site-in-several-languages',
      await bakery('languages'),
      [
        {
          '/': lang('en-US', 'Home'),
          '/fr/': lang('fr-FR', 'Accueil'),
          '/de/': lang('de-DE', 'Willkommen'),
        },
      ],
      { vars: { 'JOB-ID': /^\s*([0-9a-f]{8}-[0-9a-f-]{27})\s/m } },
    )
  }, 300_000)

  test('Harbourstone: from its template to its pages and shop', async () => {
    expect(await harbourstoneSite()).toBe('harbourstone')
  }, 300_000)

  test('Harbourstone with Next.js: its pages are added, as the app reads them', async () => {
    fromTemplates()
    mkdirSync(join(dir, 'next'))
    // The app and the site start together with `bun run dev`: scripts/next-smoke.ts runs the app.
    await follow('harbourstone-with-nextjs', 'next', [], { skip: [...UNPUBLISHED, 'Start both'] })
    const started = await serve('next/harbourstone')
    expect(await page(started, '/')).toContain('Harbourstone</h1>')
    await started.stop()
  }, 300_000)

  test('Connect Shopify: the catalogue against the sample shop, and the store set, up to its answer', async () => {
    const site = await copyOf(await harbourstoneSite(), 'shopify')
    await follow('connect-shopify', site, [], { until: 'See what it sells from' })
    const env = readFileSync(join(siteDir(site), '.env'), 'utf8')
    expect(env).toMatch(/^CROMBOLO_SECRET_KEY=\S+$/m)
    for (const line of [
      'SHOPIFY_STORE=your-store',
      'SHOPIFY_STOREFRONT_TOKEN=your-storefront-private-token',
      'SHOPIFY_CLIENT_ID=your-reading-app-client-id',
      'SHOPIFY_CLIENT_SECRET=your-reading-app-client-secret',
    ])
      expect(env).toContain(`${line}\n`)
  }, 300_000)

  test('Make a page with Claude: the page an agent made and published, as the person signed in', async () => {
    const site = await bakery('claude')
    let server: Serving | undefined
    await follow('connect-claude', site, [], {
      instead: {
        // The approval is given in the back office over HTTP, signed in as the site printed.
        'Sign in as yourself': async (at) => {
          server = await serve(at)
          const [, username = '', password = ''] =
            /username (\S+) password (\S+)/.exec(plain(server.banner)) ?? []
          const origin = server.url.replace(/\/$/, '')
          const handle = {
            fetch: (request: Request) =>
              fetch(new Request(request.url.replace(ORIGIN, origin), request)),
          } as unknown as ServerHandle
          const office = await signIn(handle, { username, password })
          const login = Bun.spawn(['bun', CLI, 'login'], {
            cwd: siteDir(at),
            env: environment(at),
            stdout: 'pipe',
            stderr: 'pipe',
          })
          const timer = setTimeout(() => login.kill(), 60_000)
          let printed = ''
          const decoder = new TextDecoder()
          const read = async (stream: ReadableStream<Uint8Array>) => {
            for await (const chunk of stream) printed += decoder.decode(chunk)
          }
          const reading = Promise.all([read(login.stdout), read(login.stderr)])
          while (!/check it shows\s+(\S+)/.test(printed) && login.exitCode === null)
            await Bun.sleep(100)
          const userCode = /check it shows\s+(\S+)/.exec(printed)?.[1]
          expect(userCode, printed).toBeDefined()
          const decided = await office.post(`${V1}/security/back-office/device/decide`, {
            userCode,
            approve: true,
          })
          expect(decided.status).toBe(204)
          await reading
          clearTimeout(timer)
          expect(await login.exited, printed).toBe(0)
          return printed
        },
      },
      by: {
        // What Claude Code does with the prompt: Crombolo's tools, through `crombolo mcp`.
        'Ask for it': async (at) => {
          const claude = new Client({ name: 'claude-code', version: '2.0.0' })
          await claude.connect(
            new StdioClientTransport({
              command: 'bun',
              args: [CLI, 'mcp'],
              cwd: siteDir(at),
              env: environment(at),
              stderr: 'ignore',
            }),
          )
          try {
            const { tools } = await claude.listTools()
            const tool = (name: string) => tools.find((t) => t.name === name)
            expect(tool('content_new')?.annotations?.readOnlyHint).toBe(false)
            expect(tool('content_publish')).toBeDefined()
            for (const [name, args] of [
              [
                'content_new',
                { path: '/Home/Opening hours', type: 'contentPage', set: ['title=Opening hours'] },
              ],
              ['content_publish', { page: '/Home/Opening hours' }],
            ] as const) {
              const result = await claude.callTool({ name, arguments: args })
              expect(result.isError, `${name}: ${JSON.stringify(result.content)}`).toBeFalsy()
            }
          } finally {
            await claude.close()
          }
        },
      },
    })
    // As the reader sees it, with the site still running: a start makes a new password,
    // which ends the sign-in.
    if (!server) throw new Error('the site was not started')
    expect(await page(server, '/opening-hours')).toContain('<h1>Opening hours</h1>')
    const shown = await ok(site, 'content', 'show', '/Home/Opening hours')
    expect(shown.out).toContain('published')
    const audit = JSON.parse((await ok(site, 'audit', 'list', '-o', 'json')).out) as {
      items: Array<{
        action: string
        source: string
        user: { name: string } | null
        detail: string | null
      }>
    }
    const made = audit.items.filter((entry) =>
      /through claude-code, over MCP/i.test(entry.detail ?? ''),
    )
    expect(made.length, JSON.stringify(audit.items.slice(0, 5))).toBeGreaterThanOrEqual(2)
    for (const entry of made) expect(entry.user?.name).toBe('Administrator')
    await server.stop()
  }, 300_000)

  test('every walkthrough is followed here', () => {
    expect(docsSections().walkthroughs.children.map((p) => p.slug)).toEqual([
      FIRST,
      'pages-and-blocks',
      'a-contact-form',
      'work-in-a-workspace',
      'editors-and-approvals',
      'webhooks',
      'ship-the-site',
      'a-site-in-several-languages',
      'members-only-pages',
      'run-on-postgres',
      'back-up-and-restore',
      'deploy-from-ci',
      'harbourstone',
      'harbourstone-with-nextjs',
      'connect-shopify',
      'connect-claude',
    ])
  })

  test('no command named a definition file, but init’s one line and those whose job is files', () => {
    for (const run of runs) {
      const command = run.args.join(' ')
      if (FILE_COMMANDS.some((c) => command.startsWith(c))) continue
      const out = run.args[0] === 'init' ? run.out.replace(/^.*kept in schema\/.*$/m, '') : run.out
      expect(out, `crombolo ${command}`).not.toMatch(/\.type\.ts|schema\//i)
    }
  })
})
