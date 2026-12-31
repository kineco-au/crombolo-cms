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
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import type { ServerHandle } from '@crombolo/server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { docsSections } from '../../scripts/docs-site.ts'
import { packAll, packedRegistry } from '../../scripts/packed-registry.ts'
import { listSites, stageTemplates } from '../../scripts/sites.ts'
import { words } from '../support/doc-commands.ts'
import { serveGoogle, serviceAccount } from '../support/google-analytics.ts'
import { BACKOFFICE, ORIGIN, signIn, V1 } from '../support/harness.ts'
import { publishedBeside } from '../support/published.ts'
import { typesenseStandIn } from '../support/typesense.ts'
import {
  copySiteDatabase,
  dropSiteDatabases,
  onPostgres,
  type SiteDatabase,
  siteDatabase,
} from './support/database.ts'
import { until } from './support/visitor.ts'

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

/** What a command says of a value it was given and does not use. */
const LEFT_OUT = /"[^"]+" is left out:.*/

/** What a walkthrough says a command prints, whose new words the maintainer has still to approve (story 1120). */
const TO_REWORD = 'Everything is written to Main without approval.'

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
  /**
   * A placeholder filled from the start: what the reader knows from an earlier walkthrough, or
   * the address of a server the run started where the reader's own would be.
   */
  given?: Record<string, string>
  /** Commands a step runs that say what is wrong and exit so, by their words after `crombolo`. */
  fails?: string[]
  /** Code the reader wrote that a "You'll see" line names, by the file it must be in: nothing prints it. */
  names?: Record<string, string>
  /** A flag a "You'll see" line suggests for another command than the step's last: that command. */
  flags?: Record<string, string[]>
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
  /** Settings a site's commands are given beyond the reader's own, by its folder. */
  const settings = new Map<string, Record<string, string>>()
  const siteDir = (name: string) => join(dir, name)
  /** The templates `init` offers, staged when a walkthrough starts from one of the sites. */
  let templates: string | undefined

  /** A reader's own environment: nothing of this run's set, and on Postgres their database. */
  function environment(site: string): Record<string, string> {
    const reader = Object.fromEntries(
      Object.entries(process.env as Record<string, string>).filter(
        ([name]) => !/^(CROMBOLO|GOOGLE|DEEPL|PLAUSIBLE|SHOPIFY|AWS)_|^(NODE_ENV|PORT)$/.test(name),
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
      ...settings.get(site),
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

  /** What a command changes, made and published as the back office would. */
  const live = async (site: string, ...args: string[]) => {
    const run = await publishedBeside(args, async (each) => {
      const ran = await cli(site, ...each)
      return { ...ran, err: ran.out }
    })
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

  /** What `curl` prints: the body, and with `-i` the status before it. */
  async function curl(args: string[]): Promise<string> {
    const headers = new Headers()
    let status = false
    let url = ''
    for (let n = 0; n < args.length; n++) {
      const arg = args[n] as string
      if (arg === '-i') status = true
      else if (arg === '-H') {
        const [name = '', ...value] = (args[++n] as string).split(':')
        headers.set(name, value.join(':').trim())
      } else url = arg
    }
    const answer = await fetch(url, { headers })
    return `${status ? `HTTP/1.1 ${answer.status}\n` : ''}${await answer.text()}\n`
  }

  /** A message as it reads, whatever spacing, boxes or line breaks it is printed with. */
  const plain = (text: string) => text.replace(/[\s│]+/g, ' ')

  /** Every quoted thing in what a step says to expect is printed, or is a file or setting it made. */
  async function expectSeen(
    slug: string,
    title: string,
    see: string,
    at: string,
    out: string,
    ran: string[][] = [],
    names: Record<string, string> = {},
    flags: Record<string, string[]> = {},
  ) {
    for (const [, html] of see.matchAll(/<code>(.*?)<\/code>/gs)) {
      const quoted = unescapeHtml(html as string)
      // A command the step ran, named by what follows `crombolo`: its output is the step's
      if (ran.some((args) => args.join(' ') === quoted || args[1] === quoted)) continue
      if (quoted === TO_REWORD) continue
      const file = names[quoted]
      if (file) {
        expect(readFileSync(join(siteDir(at), file), 'utf8'), `${slug}, ${title}`).toContain(quoted)
        continue
      }
      if (quoted.startsWith('bunx crombolo ')) {
        // What it prints is what the step goes on to say
        out += (await ok(at, ...words(quoted).slice(2))).out
        continue
      }
      // A flag: one the step gave, or one it suggests for its last command, which takes it
      if (quoted.startsWith('--')) {
        if (!ran.some((args) => args.includes(quoted)))
          await ok(at, ...(flags[quoted] ?? (ran.at(-1) as string[])), ...words(quoted))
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
      given = {},
      fails = [],
      names = {},
      flags = {},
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
    const filled = new Map<string, string>(Object.entries(given))
    const fill = (text: string) =>
      [...filled].reduce((done, [name, value]) => done.replaceAll(name, value), text)
    const learn = (out: string) => {
      for (const [name, pattern] of Object.entries(vars)) {
        const found = filled.has(name) ? undefined : pattern.exec(out)?.[1]
        if (found) filled.set(name, found)
      }
    }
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
      const ran: string[][] = []
      await by[step.title]?.(at)
      const done = instead[step.title]
      if (done) {
        out += await done(at)
        for (const line of step.code.flatMap((code) => code.text.split('\n'))) {
          const [first, , ...args] = words(line)
          if (first === 'bunx') ran.push(args)
        }
      }
      for (const code of done ? [] : step.code) {
        if (code.file) {
          mkdirSync(dirname(join(siteDir(at), code.file)), { recursive: true })
          const file = join(siteDir(at), code.file)
          // Its lines are added to the reader's own settings.
          if (code.file === '.env') appendFileSync(file, `\n${fill(code.text)}\n`)
          else writeFileSync(file, fill(code.text))
          continue
        }
        if (code.lang !== 'sh') continue
        for (const line of code.text.replaceAll(/\\\n\s*/g, ' ').split('\n'))
          for (const segment of fill(line).split('&&')) {
            const [first, ...rest] = words(segment)
            // Checks of the reader's own machine change nothing here
            if (first === 'uname' || (first === 'bun' && rest[0] === '--version')) continue
            if (first === 'docker' && rest[0] === 'info') continue
            // Claude Code is the reader's own: what it does is done by the test, as it does it
            if (first === 'claude') continue
            // The run has these already: this commit's packages, and a stand-in for Typesense.
            if (first === 'bun' && rest[0] === 'add') {
              for (const name of rest.slice(1))
                expect(existsSync(join(ROOT, 'node_modules', name)), name).toBe(true)
              continue
            }
            if (first === 'docker' && rest.some((arg) => arg.startsWith('typesense/'))) continue
            if (first === 'curl') {
              out += await curl(rest)
              continue
            }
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
              ran.push(args)
              if (args[0] === 'start') out += await start(...args.slice(1))
              else if (fails.includes(args.join(' '))) {
                const run = await cli(at, ...args)
                expect(run.code, `crombolo ${args.join(' ')}\n${run.out}`).not.toBe(0)
                out += run.out
              } else out += (await ok(at, ...args)).out
              learn(out)
            } else if (!(first === 'bun' && rest[0] === 'install') && first !== undefined)
              throw new Error(`${slug}, ${step.title}: no way to run "${segment.trim()}"`)
          }
      }
      learn(out)
      // Story 876: a step that gives a command something it leaves out is out of date.
      expect(LEFT_OUT.exec(out)?.[0], `${slug}, ${step.title}`).toBeUndefined()
      if (out && step.see)
        await expectSeen(slug, step.title, fill(step.see), at, out, ran, names, flags)
    }
    expect([...filled.keys()].sort(), `${slug}: placeholders filled`).toEqual(
      [...Object.keys(vars), ...Object.keys(given)].sort(),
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

  /** The back office of a running site, signed in to over HTTP. */
  async function officeOf(server: Serving, username: string, password: string) {
    const origin = server.url.replace(/\/$/, '')
    const handle = {
      fetch: (request: Request) => fetch(new Request(request.url.replace(ORIGIN, origin), request)),
    } as unknown as ServerHandle
    return await signIn(handle, { username, password })
  }

  /** The administrator the site printed the password of. */
  function adminOf(server: Serving): [username: string, password: string] {
    const [, username = '', password = ''] =
      /username (\S+) password (\S+)/.exec(plain(server.banner)) ?? []
    return [username, password]
  }

  /** `crombolo login` in a site's folder, allowed in the back office of the site running there. */
  async function loginAs(at: string, server: Serving, username: string, password: string) {
    const office = await officeOf(server, username, password)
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
    while (!/check it shows\s+(\S+)/.test(printed) && login.exitCode === null) await Bun.sleep(100)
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
  }

  /** The same, as the administrator the site printed the password of. */
  async function loginAsAdmin(at: string, server: Serving) {
    return await loginAs(at, server, ...adminOf(server))
  }

  /** Someone invited, their password set by the link, as they would in a browser. */
  async function acceptInvite(at: string, invited: string, password: string) {
    const link = /(http:\/\/\S*inviteCode=\S+)/.exec(invited)?.[1]
    expect(link, invited).toBeDefined()
    const url = new URL(link as string)
    const server = await serve(at)
    try {
      const accepted = await fetch(new URL(`${V1}/user/invite/create-password`, server.url), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          user: { id: url.searchParams.get('userId') },
          token: url.searchParams.get('inviteCode'),
          password,
        }),
      })
      expect(accepted.status, await accepted.clone().text()).toBe(200)
    } finally {
      await server.stop()
    }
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
    const site = await bakery('blocks')
    await follow('pages-and-blocks', site, [home], {
      by: {
        // What the back office does: a block added to the page, and a page beneath it.
        'Add a block and a page': async (at) => {
          await live(
            at,
            ...['content', 'block', 'add', '/Home', 'blocks', '--type', 'highlight'],
            ...['--set', 'heading=Sourdough, baked daily'],
          )
          await live(
            at,
            ...['content', 'new', '/Home/Visit us', '--type', 'contentPage'],
            ...['--set', 'title=Visit us'],
          )
        },
      },
    })
    const server = await serve(site)
    expect(await page(server, '/')).toContain('<h2 class="highlight">Sourdough, baked daily</h2>')
    expect(await page(server, '/visit-us')).toContain('<h1>Visit us</h1>')
    await server.stop()
  }, 300_000)

  test('A contact form: sent from the page, and its entry listed', async () => {
    const site = await bakery('form')
    let server: Serving | undefined
    await follow(
      'a-contact-form',
      site,
      [{ '/': ['<h1>Home</h1>', '>Send</button>', 'Message'] }],
      {
        instead: {
          // The form is sent as a visitor would, then the sign-in allowed in the back office.
          'List the entries': async (at) => {
            server = await serve(at)
            expect(await page(server, '/')).toContain('>Send to the bakery</button>')
            const sent = await windowOn(server).send('/', '/crombolo/actions/keep-entries', {
              name: 'Sam',
              email: 'sam@example.com',
              message: 'Rye?',
            })
            expect(sent).toContain("We'll write back once the bread is out.")
            return (
              (await loginAsAdmin(at, server)) + (await ok(at, 'entries', 'list', 'contact')).out
            )
          },
        },
      },
    )
    await server?.stop()
    expect((await ok(site, 'forms', 'list')).out).toContain('keeps its entries, used by 1 page(s)')
  }, 300_000)

  test('Work in a workspace: visitors see the change once it is merged, and not before', async () => {
    const site = await bakery('workspace')
    await follow('work-in-a-workspace', site, [], {
      vars: { '<the item it named>': /(\S+#title\|\|)/ },
      fails: ['workspace conflicts Visit us'],
    })
    const merged = await serve(site)
    expect(await page(merged, '/')).toContain('<h1>Fresh every morning</h1>')
    await merged.stop()
  }, 300_000)

  test('Release workspaces together: both live at once, with the title picked (story 790)', async () => {
    const site = await bakery('release')
    await follow('release-workspaces-together', site, [])
    const published = await serve(site)
    expect(await page(published, '/')).toContain('<h1>Our spring menu is here</h1>')
    expect(await page(published, '/opening-hours')).toContain('Opening hours')
    await published.stop()
  }, 300_000)

  test('Work on pages from the command line: moved, put back, and up again (story 873)', async () => {
    const site = await bakery('pages')
    await follow('work-on-pages-from-the-command-line', site, [], {
      vars: { "<the version's number>": /\(the draft, live[\s\S]*?\n\s+(\d+)\s+Published/ },
    })
    const server = await serve(site)
    expect(await page(server, '/visit-us')).toContain('<h1>Open again</h1>')
    expect(await page(server, '/visit-us/parking')).toContain('<h1>Where to park</h1>')
    const old = await fetch(new URL('/parking', server.url), { redirect: 'manual' })
    expect(old.headers.get('location')).toContain('/visit-us/parking')
    await server.stop()
  }, 300_000)

  test('Move media in and out: imported, replaced and put back, and a copy written (story 873)', async () => {
    const site = await bakery('media')
    const photos = join(ROOT, 'sites/crombolo-demo/content/media')
    const picture = (name: string, from: string) =>
      cpSync(join(photos, from), join(siteDir(site), 'photos', name))
    await follow('move-media-in-and-out', site, [], {
      by: {
        'Import your pictures': async () => {
          picture('shopfront.jpg', 'shop-cart.jpg')
          picture('bread/rye.jpg', 'cli-events.jpg')
        },
        'Replace the file': async () => picture('new-shopfront.jpg', 'cli-events.jpg'),
      },
    })
    const copy = join(siteDir(site), 'copy', 'bakery')
    const old = readFileSync(join(photos, 'shop-cart.jpg'))
    expect(readFileSync(join(copy, 'shopfront.jpg')).equals(old)).toBe(true)
    expect(existsSync(join(copy, 'bread', 'rye.jpg'))).toBe(true)
  }, 300_000)

  test('Undo a published workspace: the page reads as it did before (story 873)', async () => {
    const site = await bakery('undo')
    await follow('undo-a-published-workspace', site, [], {
      vars: { '<the id>': /published-workspace\s+Winter hours\s+([0-9a-f-]{36})/ },
    })
    const server = await serve(site)
    expect(await page(server, '/')).toContain('<h1>Home</h1>')
    await server.stop()
  }, 300_000)

  /** Story 688: the approvals walkthroughs, each from a copy of the site the one before left. */
  const MAYA = { username: 'maya@example.com', password: 'Maya-walkthrough-1!' }
  const ADMIN_LOGIN = 'admin@crombolo.local'
  let approvals: Promise<string> | undefined
  const approvalsSite = () => {
    approvals ??= (async () => {
      const site = await bakery('approvals')
      await follow('set-up-approvals', site, [], {
        given: { '<your username>': ADMIN_LOGIN },
        fails: ['workflows check'],
        instead: {
          'Invite an approver': async (at) => {
            const invited = await ok(
              at,
              ...['users', 'invite', MAYA.username, '--name', 'Maya Ortiz'],
              ...['--group', 'editors', '--group', 'legal'],
            )
            await acceptInvite(at, invited.out, MAYA.password)
            return invited.out
          },
        },
      })
      return site
    })()
    return approvals
  }
  let sent: Promise<string> | undefined
  const sentSite = () => {
    sent ??= (async () => {
      const site = await copyOf(await approvalsSite(), 'send')
      await follow('send-for-approval', site, [])
      return site
    })()
    return sent
  }
  /** The workspaces waiting for approval, read as anyone in the folder can. */
  const waiting = async (site: string) =>
    (
      JSON.parse((await ok(site, 'workspace', 'list', '-o', 'json')).out) as {
        items: Array<{ name: string; state: string; sent: boolean }>
      }
    ).items
      .filter((w) => w.state === 'open' && w.sent)
      .map((w) => w.name)

  test('Set up approvals: the groups, the workflow of two stages, and someone to approve', async () => {
    const site = await approvalsSite()
    const shown = await shows(site)
    expect(shown.workflows.map((w: { alias: string }) => w.alias)).toEqual(['signOff'])
    expect(shown.userGroups).toContainEqual({ alias: 'editors', name: 'Editors', source: 'site' })
    expect(shown.userGroups).toContainEqual({ alias: 'legal', name: 'Legal', source: 'site' })
    expect((await ok(site, 'workflows', 'show', 'signOff')).out).toContain('legal')
    expect((await ok(site, 'users', 'show', ADMIN_LOGIN)).out).toContain('editors')
  }, 300_000)

  test('Send a workspace for approval: sent, withdrawn, and waiting once sent again', async () => {
    const site = await sentSite()
    expect(await waiting(site)).toEqual(['Spring update'])
  }, 300_000)

  test('Review and approve: approved by the second person, the change is live', async () => {
    const site = await copyOf(await sentSite(), 'review')
    await live(site, 'types', 'property', 'add', 'contentPage', 'subtitle', '--type', 'textstring')
    const shorter = ['--workspace', 'Shorter pages', '--new']
    await ok(site, 'content', 'update', '/Home', ...shorter, '--set', 'title=Shorter')
    await ok(site, 'types', 'property', 'remove', 'contentPage', 'subtitle', ...shorter)
    await ok(site, 'workspace', 'send', 'Shorter pages')
    let server: Serving | undefined
    await follow('review-and-approve', site, [], {
      instead: {
        // Signed in as the approver, the back office allowing it.
        'Sign in as Maya': async (at) => {
          server = await serve(at)
          return await loginAs(at, server, MAYA.username, MAYA.password)
        },
        // "Spring update" takes nothing away: the same command on a workspace that does.
        'Accept what it takes away': async (at) =>
          (
            await ok(
              at,
              ...['approvals', 'mark', 'Shorter pages', 'Subtitle removed from Page'],
              '--accept',
            )
          ).out,
      },
      flags: { '--accept': ['approvals', 'mark', 'Spring update', 'Home'] },
    })
    const serving = server
    if (!serving) throw new Error('the site was not started')
    await until('the approved change is live', async () =>
      (await page(serving, '/')).includes('<h1>Spring at the bakery</h1>'),
    )
    await serving.stop()
    expect(await waiting(site)).toEqual(['Shorter pages'])
  }, 300_000)

  test('When the usual way won’t do: merged and skipped without approval, an import, a hand-over, a workflow off', async () => {
    const site = await copyOf(await sentSite(), 'usual')
    await follow('when-the-usual-way-wont-do', site, [], {
      by: {
        'Import a site': async (at) => {
          // Another site, with a page this one has not.
          const other = await copyOf(at, 'usual-elsewhere')
          await ok(
            other,
            ...['content', 'new', '/Easter', '--type', 'contentPage', '--set', 'title=Easter'],
            ...['--workspace', 'Easter', '--new'],
          )
          await ok(
            other,
            ...['workspace', 'publish', 'Easter', '--without-approval', '--yes'],
            ...['--reason', 'The page to import'],
          )
          await ok(
            other,
            ...['site', 'export', '--include-content', '--allow-content-unencrypted'],
            ...['--out', 'site.tgz'],
          )
          cpSync(join(siteDir(other), 'site.tgz'), join(siteDir(at), 'site.tgz'))
        },
        // The people the example names: Ada in two groups, so one can be taken away.
        'Hand work over': async (at) => {
          await ok(
            at,
            'users',
            'invite',
            'ada@example.com',
            '--group',
            'editors',
            '--group',
            'writer',
          )
          await ok(at, 'users', 'invite', 'jonas@example.com', '--group', 'writer')
        },
      },
    })
    expect((await ok(site, 'workflows', 'list')).out).toMatch(/signOff.*off/)
    expect((await ok(site, 'users', 'show', 'ada@example.com')).out).not.toContain('editors')
    expect(await waiting(site)).toEqual([])
    const server = await serve(site)
    expect(await page(server, '/')).toContain('<h1>Open from seven</h1>')
    await server.stop()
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

  /** Members-only pages, and story 736's three after it, each on a copy of the site before it. */
  const ANA = 'ana@example.com'
  let members: Promise<{ site: string; password: string }> | undefined
  const membersSite = () => {
    members ??= (async () => {
      const site = await bakery('members')
      await follow('members-only-pages', site, [
        {
          '/': ['<h1>Home</h1>'],
          '/members': ['<h1>Sign in</h1>', 'action="/umbraco/members/login"', 'value="/members"'],
        },
      ])
      const made = runs.find((run) => run.args[1] === 'new' && run.args[2] === ANA)
      const [, password = ''] = /password\s+(\S+)/.exec(made?.out ?? '') ?? []
      return { site, password }
    })()
    return members
  }

  /** A browser window on a running site: it keeps cookies, and sends the forms its pages draw. */
  function windowOn(server: Serving) {
    const cookies = new Map<string, string>()
    const { origin } = new URL(server.url)
    async function go(address: URL, init: RequestInit = {}): Promise<string> {
      const response = await fetch(address, {
        ...init,
        redirect: 'manual',
        headers: { origin, cookie: [...cookies].map((pair) => pair.join('=')).join('; ') },
      })
      for (const cookie of response.headers.getSetCookie()) {
        const [, name = '', value = ''] = /^([^=]*)=([^;]*)/.exec(cookie) ?? []
        if (value === '' || /max-age=0\b/i.test(cookie)) cookies.delete(name)
        else cookies.set(name, value)
      }
      const next = response.headers.get('location')
      if (next) return await go(new URL(next, address))
      const html = await response.text()
      expect(response.status, `${address}\n${html}`).toBe(200)
      return html
    }
    const open = (path: string) => go(new URL(path, origin))
    /** Opens a page, fills in its form that posts to `action`, and sends it. */
    const send = async (path: string, action: string, answers: Record<string, string>) => {
      const html = await open(path)
      const form = [...html.matchAll(/<form [^>]*action="([^"]*)"[\s\S]*?<\/form>/g)].find(
        ([, to]) => to === action,
      )
      expect(form, `no form for ${action} in\n${html}`).toBeDefined()
      const body = new URLSearchParams()
      for (const [input] of (form?.[0] ?? '').matchAll(/<input [^>]*type="hidden"[^>]*>/g)) {
        const [, name = ''] = /name="([^"]*)"/.exec(input) ?? []
        const [, value = ''] = /value="([^"]*)"/.exec(input) ?? []
        body.set(name, unescapeHtml(value))
      }
      for (const [name, value] of Object.entries(answers)) body.set(name, value)
      return unescapeHtml(await go(new URL(action, origin), { method: 'POST', body }))
    }
    return {
      open,
      send,
      signIn: (path: string, username: string, password: string) =>
        send(path, '/umbraco/members/login', { username, password }),
      saveNote: (note: string) => send('/members', '/crombolo/actions/notes.save', { note }),
    }
  }

  /** Where the address `workspace address` printed leads on a running site, whose port is its own. */
  const pathOf = (printed: string) => {
    const [address = ''] = /http:\/\/\S+crombolo-workspace=\S+/.exec(printed) ?? []
    const { pathname, search } = new URL(address)
    return `${pathname}${search}`
  }

  /** A step that changes part of a file: its first code, and its words. */
  const stepOf = (slug: string, title: string) => {
    const { children } = docsSections().walkthroughs
    const steps = children.find((p) => p.slug === slug)?.walkthrough?.stages.flatMap((s) => s.steps)
    const step = steps?.find((s) => s.title === title)
    if (!step?.code[0]) throw new Error(`${slug} has no code in a step "${title}"`)
    return { code: step.code[0].text, see: unescapeHtml(step.see ?? '') }
  }
  const changed = (text: string, from: string, to: string) => {
    expect(text.split(from), from).toHaveLength(2)
    return text.replace(from, () => to)
  }

  /** Saves a component with the workspace of that name chosen, as the back office does. */
  async function saveIn(
    server: Serving,
    at: string,
    workspace: string,
    path: string,
    content: string,
  ) {
    const { items } = JSON.parse((await ok(at, 'workspace', 'list', '-o', 'json')).out) as {
      items: Array<{ name: string; key: string }>
    }
    const key = items.find((w) => w.name === workspace)?.key ?? ''
    const office = await officeOf(server, ...adminOf(server))
    const saved = await office.call(`${V1}/partial-view/${encodeURIComponent(path)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ content }),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }

  const SAVED = "Saved. We'll read it before we bake."
  const MORE = 'Tell us a little more: ten letters at least.'
  let noted: Promise<string> | undefined
  const notedSite = () => {
    noted ??= (async () => {
      const { site: before, password } = await membersSite()
      const site = await copyOf(before, 'action')
      const starts = [{ '/': ['<h1>Home</h1>'], '/members': ['<h1>Sign in</h1>'] }]
      await follow('your-first-server-action', site, starts, {
        by: {
          // The form sent as Ana, empty and then written.
          'See it saved': async (at) => {
            const server = await serve(at)
            const ana = windowOn(server)
            expect(await ana.signIn('/members', ANA, password)).toContain('A note for the baker')
            expect(await ana.saveNote('')).toContain('Write a note first.')
            expect(await ana.saveNote('Seeded rye')).toContain(SAVED)
            await server.stop()
          },
        },
      })
      return site
    })()
    return noted
  }

  let merged: Promise<string> | undefined
  const mergedSite = () => {
    merged ??= (async () => {
      const slug = 'change-an-action-in-a-workspace'
      const { password } = await membersSite()
      const site = await copyOf(await notedSite(), 'workspace-action')
      const server = await serve(site)
      const live = windowOn(server)
      await live.signIn('/members', ANA, password)
      const file = join(siteDir(site), 'components/actions/notes.ts')
      await follow(slug, site, [], {
        instead: {
          // Saved with the workspace chosen, as the back office does.
          'Change the action there': async (at) => {
            const before = readFileSync(file, 'utf8')
            const line = "message: 'Write a note first.' }])\n"
            const { code } = stepOf(slug, 'Change the action there')
            const content = changed(before, line, `${line}${code}\n`)
            await saveIn(server, at, 'Longer notes', '/actions/notes.ts', content)
            expect(readFileSync(file, 'utf8')).toBe(before)
            return ''
          },
          "On the workspace's site": async (at) => {
            const { out } = await ok(
              at,
              ...['workspace', 'address', 'Longer notes', '--path', '/members'],
            )
            const inWorkspace = windowOn(server)
            await inWorkspace.signIn(pathOf(out), ANA, password)
            expect(await inWorkspace.saveNote('Rye')).toContain(MORE)
            return out
          },
        },
        by: {
          'On the live site': async () => {
            expect(await live.saveNote('Rye')).toContain(SAVED)
          },
        },
      })
      // Merged by a process of its own: the running site takes the action a moment later.
      let answer = await live.saveNote('Rye')
      for (let i = 0; i < 40 && !answer.includes(MORE); i++) {
        await Bun.sleep(250)
        answer = await live.saveNote('Rye')
      }
      expect(answer).toContain(MORE)
      await server.stop()
      return site
    })()
    return merged
  }

  test('Members-only pages: someone not signed in gets the sign-in form at the page', async () => {
    expect((await membersSite()).password).not.toBe('')
  }, 300_000)

  test('Your first server action: a member’s note is refused empty, and saved with their account', async () => {
    const shown = await ok(await notedSite(), 'members', 'show', ANA)
    expect(shown.out).toContain('"Seeded rye"')
  }, 300_000)

  test('An endpoint of your own: answers as it is changed, and an address tried in a workspace is live once merged', async () => {
    const slug = 'an-endpoint-of-your-own'
    const site = await bakery('endpoint')
    const file = join(siteDir(site), 'components/routes/bread.ts')
    const server = await serve(site)
    const ask = async (day: string) => {
      const answer = await fetch(new URL(`/api/bread/${day}`, server.url))
      return { status: answer.status, text: await answer.text() }
    }
    const answers = async (day: string, wanted: string) => {
      await until(`${day} answers ${wanted}`, async () => (await ask(day)).text === wanted)
      return wanted
    }
    await follow(slug, site, [], {
      instead: {
        'Call it': async () => {
          const said = await answers('friday', '{"loaves":["Rye","White"]}')
          const monday = await ask('monday')
          expect([monday.status, monday.text]).toEqual([
            404,
            expect.stringContaining('We are closed that day.'),
          ])
          return said
        },
        'Change it': async () => {
          const saturday = "  saturday: ['Rye', 'White', 'Seeded'],\n"
          const { code } = stepOf(slug, 'Change it')
          const before = readFileSync(file, 'utf8')
          writeFileSync(file, changed(before, saturday, `${saturday}${code}\n`))
          return await answers('sunday', '{"loaves":["Buns"]}')
        },
        'Add to the route there': async (at) => {
          const before = readFileSync(file, 'utf8')
          const { code } = stepOf(slug, 'Add to the route there')
          await saveIn(server, at, 'Bread today', '/routes/bread.ts', `${before}\n${code}\n`)
          expect(readFileSync(file, 'utf8')).toBe(before)
          return ''
        },
        'Call it there': async (at) => {
          const { out } = await ok(
            at,
            ...['workspace', 'address', 'Bread today', '--path', '/api/bread/today'],
          )
          const there = JSON.parse(await windowOn(server).open(pathOf(out)))
          expect(there).toEqual({ day: expect.any(String), loaves: expect.any(Array) })
          expect((await ask('today')).status).toBe(404)
          return out
        },
      },
    })
    await until('the merged address answers', async () => (await ask('today')).status === 200)
    await server.stop()
  }, 300_000)

  test('Send an old address on: tried in a workspace, live once merged, turned off and on', async () => {
    const slug = 'send-an-old-address-on'
    const site = await copyOf((await membersSite()).site, 'old-address')
    const file = join(siteDir(site), 'components/middleware/oldShop.ts')
    const server = await serve(site)
    const old = () => fetch(new URL('/shop/sign-in', server.url), { redirect: 'manual' })
    const liveIs = (status: number) =>
      until(`the old address answers ${status}`, async () => (await old()).status === status)
    await follow(slug, site, [], {
      instead: {
        'Say what it does': async (at) => {
          expect(existsSync(file)).toBe(false)
          const { code } = stepOf(slug, 'Say what it does')
          await saveIn(server, at, 'Old addresses', '/middleware/oldShop.ts', `${code}\n`)
          return ''
        },
        'Try it there': async (at) => {
          const { out } = await ok(
            at,
            ...['workspace', 'address', 'Old addresses', '--path', '/shop/sign-in'],
          )
          expect(await windowOn(server).open(pathOf(out))).toContain('<h1>Sign in</h1>')
          expect((await old()).status).toBe(404)
          return out
        },
      },
      by: {
        'Turn it off': async () => {
          await liveIs(307)
          expect(new URL((await old()).headers.get('location') ?? '').pathname).toBe('/sign-in')
        },
        'See what runs': () => liveIs(404),
      },
    })
    await liveIs(307)
    await server.stop()
  }, 300_000)

  test('Change an action in a workspace: tried there, then live once it is merged', async () => {
    const file = join(siteDir(await mergedSite()), 'components/actions/notes.ts')
    expect(readFileSync(file, 'utf8')).toContain(MORE)
  }, 300_000)

  test('Try it without sending anything: a sign-up makes nobody, and what it made is cleared', async () => {
    const slug = 'try-it-without-sending-anything'
    const site = await copyOf(await mergedSite(), 'intercepted')
    const server = await serve(site)
    const visit = windowOn(server)
    const ben = { name: 'Ben Ito', email: 'ben@example.com', password: 'a-long-password' }
    await follow(slug, site, [], {
      names: { 'site().email': 'components/actions/account.ts' },
      instead: {
        'Put it on the sign-in page': async (at) => {
          const { code, see } = stepOf(slug, 'Put it on the sign-in page')
          const [, imported = ''] = /<code>(import .*?)<\/code>/.exec(see) ?? []
          const file = join(siteDir(at), 'components/content-types/signInPage.tsx')
          const view = changed(readFileSync(file, 'utf8'), '        <SignInForm />', code)
          writeFileSync(file, `${imported}\n${view}`)
          return ''
        },
        'Sign up as somebody new': async (at) => {
          const opened = await ok(at, 'workspace', 'open', 'Sign-up')
          const { out } = await ok(at, 'workspace', 'address', 'Sign-up', '--path', '/sign-in')
          await visit.open(pathOf(out))
          const answer = await visit.send('/sign-in', '/crombolo/actions/account.register', ben)
          for (const words of [
            ...['Intercepted, not performed', 'Register a member', 'Send an email'],
            'See the email',
          ])
            expect(answer).toContain(words)
          return `${opened.out}${out}`
        },
      },
      by: {
        // `follow` checks a listing against the `code` in its words; these are what else they say.
        'Hold back the whole action': async (at) => {
          const { out } = await ok(at, 'components', 'list', '--actions')
          expect(out).toMatch(/^account\.register +Send an email +Default$/m)
        },
        'Run it once': async (at) => {
          const { out } = await ok(at, 'components', 'list', '--actions')
          expect(out).toMatch(/^account\.register +Site and cart, Send an email +Default$/m)
        },
        'Carry on as Ben': async () => {
          await visit.signIn('/sign-in', ben.email, ben.password)
          expect(await visit.open('/')).toContain('A note for the baker')
        },
      },
    })
    const listed = runs.findLast((run) => run.args.join(' ') === 'workspace records Sign-up')
    expect(plain(listed?.out ?? '')).toContain('member Ben Ito ben@example.com')
    expect((await ok(site, 'members', 'list')).out).not.toContain(ben.email)
    await server.stop()
  }, 300_000)

  const BEN = { name: 'Ben Ito', email: 'ben@example.com' }

  test('A sign-up form: a visitor makes an account, and an address in use is refused', async () => {
    const { site: before } = await membersSite()
    const site = await copyOf(before, 'sign-up')
    const password = 'a-long-password'
    let server: Serving | undefined
    const signUp = (visitor: ReturnType<typeof windowOn>, answers: Record<string, string>) =>
      visitor.send('/sign-in', '/crombolo/actions/account.signUp', { ...answers, password })
    await follow('a-sign-up-form', site, [{ '/sign-in': ['New here?', '>Sign up</button>'] }], {
      by: {
        'Try an address that has an account': async (at) => {
          server = await serve(at)
          const ben = windowOn(server)
          expect(await signUp(ben, BEN)).toContain('Your account is ready.')
          expect(await ben.signIn('/sign-in', BEN.email, password)).toContain(
            'You are signed in as Ben Ito.',
          )
          const refused = await signUp(windowOn(server), { name: 'Ana', email: ANA })
          expect(refused).toContain('Another member has that e-mail address.')
          expect(refused).toContain(`value="${ANA}"`)
        },
      },
    })
    if (!server) throw new Error('the site was not started')
    const ben = windowOn(server)
    await ben.signIn('/sign-in', BEN.email, password)
    expect(await ben.open('/members')).toContain('<h1>Members</h1>')
    await server.stop()
  }, 300_000)

  test('An application form: approved in the Inbox, the applicant is a member and sets a password', async () => {
    const { site: before } = await membersSite()
    const site = await copyOf(before, 'application')
    const API = `${BACKOFFICE}/crombolo/api`
    let server: Serving | undefined
    let office: Awaited<ReturnType<typeof officeOf>> | undefined
    const running = () => {
      if (!server || !office) throw new Error('the site was not started')
      return { server, office }
    }
    const logged = () =>
      readdirSync(join(dir, 'logs', site))
        .map((file) => readFileSync(join(dir, 'logs', site, file), 'utf8'))
        .join('\n')
    const soon = async (what: string) => {
      for (let i = 0; i < 80 && !logged().includes(what); i++) await Bun.sleep(250)
      expect(logged()).toContain(what)
    }
    await follow(
      'an-application-form',
      site,
      [{ '/trade-account': ['<h1>Trade account</h1>', 'Loaves a week', '/crombolo/forms.js'] }],
      {
        vars: { '<your client id>': /client id (\S+)/ },
        instead: {
          // Made in the back office, over HTTP.
          'Give the site an account of its own': async (at) => {
            const { out } = await ok(
              at,
              ...['users', 'groups', 'new', 'siteCode', '--name', 'Site code'],
              ...['--section', 'members'],
            )
            const first = await serve(at)
            const admin = await officeOf(first, ...adminOf(first))
            const { groups } = (await (await admin.call(`${API}/service-accounts`)).json()) as {
              groups: Array<{ key: string; name: string }>
            }
            const group = groups.find((g) => g.name === 'Site code')
            const made = await admin.post(`${API}/service-accounts`, {
              name: 'Site code',
              groupKeys: [group?.key],
            })
            const { key } = (await made.json()) as { key: string }
            const added = await admin.post(`${API}/service-accounts/${key}/clients`, {})
            const { clientId } = (await added.json()) as { clientId: string }
            await first.stop()
            return `${out}\nclient id ${clientId}`
          },
        },
        by: {
          Apply: async (at) => {
            server = await serve(at)
            office = await officeOf(server, ...adminOf(server))
            const visitor = windowOn(server)
            const apply = (answers: Record<string, string>) =>
              visitor.send('/trade-account', '/crombolo/actions/trade.apply', {
                ...BEN,
                ...answers,
              })
            const refused = await apply({ applyingAs: 'A business', loaves: '40' })
            expect(refused).toContain('Company name is required')
            const sent = await apply({ applyingAs: 'A sole trader', loaves: '40' })
            expect(sent).toContain("We'll e-mail you once we have read it.")
            await soon('Ben Ito would like a trade account')
          },
          'Approve it': async () => {
            const { office } = running()
            const { items } = (await (
              await office.call(`${API}/inbox?show=you&kind=entry&skip=0&take=25`)
            ).json()) as { items: Array<{ key: string }> }
            expect(items).toHaveLength(1)
            const decided = await office.post(
              `${API}/form-entries/entries/${items[0]?.key}/state`,
              { state: 'approved' },
            )
            expect(decided.status, await decided.clone().text()).toBeLessThan(300)
            await soon('Your trade account is open')
          },
          'Set a password and sign in': async () => {
            const visitor = windowOn(running().server)
            const password = 'a-long-password'
            expect(
              await visitor.send('/password', '/umbraco/members/forgot-password', {
                email: BEN.email,
              }),
            ).toContain('We have e-mailed you a link.')
            await soon('/password?token=')
            const [, token = ''] = /\/password\?token=([\w-]+)/.exec(logged()) ?? []
            const set = await visitor.send(
              `/password?token=${token}`,
              '/umbraco/members/reset-password',
              { password },
            )
            expect(set).toContain('<h1>Sign in</h1>')
            expect(await visitor.signIn('/members', BEN.email, password)).toContain(
              '<h1>Members</h1>',
            )
          },
        },
      },
    )
    expect((await ok(site, 'members', 'show', BEN.email)).out).toContain('Customers')
    await server?.stop()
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

  test('Make a page with Claude: the page an agent made as the person signed in, who publishes it', async () => {
    const site = await bakery('claude')
    let server: Serving | undefined
    await follow('connect-claude', site, [], {
      instead: {
        // The approval is given in the back office over HTTP, signed in as the site printed.
        'Sign in as yourself': async (at) => {
          server = await serve(at)
          return await loginAsAdmin(at, server)
        },
      },
      by: {
        // What Claude Code does with the prompt: Crombolo's tools, through `crombolo mcp`. It makes
        // the page in a workspace, which the reader publishes: the tools it has by default do not.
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
            expect(tool('workspace_publish')).toBeUndefined()
            for (const [name, args] of [
              [
                'content_new',
                {
                  path: '/Home/Opening hours',
                  type: 'contentPage',
                  set: ['title=Opening'],
                  workspace: 'Opening hours',
                  new: true,
                },
              ],
              [
                'content_update',
                {
                  page: '/Home/Opening hours',
                  set: ['title=Opening hours'],
                  workspace: 'Opening hours',
                },
              ],
            ] as const) {
              const result = await claude.callTool({ name, arguments: args })
              expect(result.isError, `${name}: ${JSON.stringify(result.content)}`).toBeFalsy()
            }
          } finally {
            await claude.close()
          }
          await ok(at, 'workspace', 'publish', 'Opening hours', '--yes')
        },
      },
    })
    // As the reader sees it, with the site still running: a start makes a new password,
    // which ends the sign-in.
    if (!server) throw new Error('the site was not started')
    // It was published from a process of its own: the running site hears of it at its
    // next look at the cache instructions, a moment later, longer on a loaded runner.
    const running = server
    const served = async () => (await fetch(new URL('/opening-hours', running.url))).status
    for (let i = 0; i < 40 && (await served()) !== 200; i++) await Bun.sleep(250)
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

  /** Story 737: those done in the back office that begin with a stage of code. */
  const OFFICE_CODE = [
    'a-contact-form-in-the-back-office',
    'a-site-in-several-languages-in-the-back-office',
    'members-only-pages-in-the-back-office',
  ]
  for (const slug of OFFICE_CODE)
    test(`${slug}: its code runs, and the site starts`, async () => {
      await follow(slug, await bakery(slug), [home], {
        by: slug.startsWith('a-site-in-several-languages')
          ? {
              // Added in the back office, the step before.
              'Let pages vary by language': async (at) => {
                await ok(at, 'languages', 'add', 'fr-FR', '--fallback', 'en-US')
                await ok(at, 'languages', 'add', 'de-DE', '--fallback', 'en-US')
              },
            }
          : {},
      })
    }, 300_000)

  /** The address a walkthrough gives the reader's own site. */
  const HERE = 'http://localhost:8080'

  test('Connect Google Analytics: counted, and its figures read (story 874)', async () => {
    const account = serviceAccount()
    const google = serveGoogle(account.publicKey, 0, '123456789')
    const site = await bakery('analytics')
    const server = await serve(site)
    try {
      await follow('connect-google-analytics', site, [], {
        given: { 'googleAnalytics({': `googleAnalytics({ address: '${google.address}',` },
        instead: {
          'Give the site a key': async (at) => {
            const without = await ok(at, 'analytics', 'check')
            appendFileSync(join(siteDir(at), '.env'), `\nGOOGLE_ANALYTICS_KEY=${account.json}\n`)
            await ok(at, 'restart')
            const { out } = await ok(at, 'analytics', 'check')
            expect(out).toContain('Google Analytics: Connected.')
            expect(out).not.toContain('Figures need')
            return `${without.out}${out}`
          },
        },
      })
      const top = runs.findLast((run) => run.args.join(' ') === 'analytics top --days 7')
      expect(top?.out).toMatch(/120\s+Home/)
    } finally {
      await server.stop()
      await google.stop()
    }
  }, 300_000)

  test('Add an extension: refused, installed, turned off and on, and removed (story 874)', async () => {
    packAll()
    const registry = packedRegistry()
    const site = await bakery('extension')
    settings.set(site, {
      CROMBOLO_NPM_REGISTRY: registry.url,
      BUN_CONFIG_REGISTRY: registry.url,
      NPM_CONFIG_REGISTRY: registry.url,
    })
    const server = await serve(site)
    const REDIRECTS = '@crombolo/simple-redirects'
    const installed = async (at: string) => (await ok(at, 'extension', 'list')).out
    try {
      await follow('add-an-extension', site, [], {
        fails: [`extension install ${REDIRECTS}`],
        flags: { '--drop-data': ['extension', 'uninstall', REDIRECTS, '--yes'] },
        by: {
          'Agree, and install': async (at) => {
            expect(await installed(at)).not.toContain(REDIRECTS)
          },
          'Turn it off for now': async (at) => {
            expect(await installed(at)).toContain(REDIRECTS)
          },
        },
      })
      expect(await installed(site)).not.toContain(REDIRECTS)
    } finally {
      await server.stop()
      registry.stop()
    }
  }, 600_000)

  test('Help visitors find things: a search for nothing, then a synonym finds the page (story 874)', async () => {
    const standIn = typesenseStandIn('riverside')
    const typesense = Bun.serve({ port: 0, fetch: (request) => standIn.fetch(request) })
    const site = await bakery('search')
    const server = await serve(site)
    const saying = (what: string, wanted: string, ...args: string[]) =>
      until(what, async () => (await cli(site, ...args)).out.includes(wanted))
    try {
      await follow('help-visitors-find-things', site, [], {
        given: {
          [HERE]: server.url.replace(/\/$/, ''),
          'http://localhost:8108': `http://localhost:${typesense.port}`,
        },
        by: {
          'Read the list': () =>
            saying('the searches are counted', 'rolls', 'site-searches', 'list'),
        },
        instead: {
          'Add the words': async (at) => {
            await saying('the new search is filled', 'Home', 'search', 'home')
            const added = await live(at, 'synonyms', 'add', 'rolls', 'home')
            const first = await cli(at, 'synonyms', 'check')
            // Straight after, the running site may not have sent them yet: the step says so.
            if (first.code !== 0) expect(first.out).toContain('missing  rolls, home')
            await saying('Typesense has them', 'holds the same synonyms.', 'synonyms', 'check')
            return `${added.out}missing\n${runs.at(-1)?.out}`
          },
        },
      })
      const found = runs.findLast((run) => run.args.join(' ') === 'search rolls')
      expect(found?.out).toContain('Home')
    } finally {
      await server.stop()
      await typesense.stop(true)
    }
  }, 300_000)

  test('Use your content in an app: read by anyone, then only with the key (story 874)', async () => {
    const site = await bakery('app')
    const server = await serve(site)
    const item = new URL('/crombolo/delivery/api/v2/content/item/', server.url)
    const status = async (key?: string) =>
      (await fetch(item, { headers: key ? { 'Api-Key': key } : {} })).status
    const KEY = 'riverside-screens-read-with-this-key'
    try {
      await follow('use-your-content-in-an-app', site, [], {
        given: {
          [HERE]: server.url.replace(/\/$/, ''),
          '<a long key of your own>': KEY,
          '<your key>': KEY,
        },
        by: {
          'Take the key away': async (at) => {
            const env = join(siteDir(at), '.env')
            const lines = readFileSync(env, 'utf8')
            expect([await status(), await status(KEY)]).toEqual([401, 200])
            writeFileSync(env, lines.replace(KEY, `${KEY}-changed`))
            await ok(at, 'restart')
            expect([await status(KEY), await status(`${KEY}-changed`)]).toEqual([401, 200])
            writeFileSync(env, lines.replace(/^CROMBOLO_DELIVERY_API_.*$/gm, ''))
            await ok(at, 'restart')
            expect(await status()).toBe(200)
          },
        },
      })
    } finally {
      await server.stop()
    }
  }, 300_000)

  test('every walkthrough with a command in it is followed here', () => {
    const { children } = docsSections().walkthroughs
    const office = children.filter((p) => p.way === 'back-office')
    expect(
      office
        .filter((p) => p.walkthrough?.stages.some((s) => s.steps.some((step) => step.code.length)))
        .map((p) => p.slug),
    ).toEqual(OFFICE_CODE)
    expect(children.filter((p) => p.way === 'command-line').map((p) => p.slug)).toEqual([
      FIRST,
      'pages-and-blocks',
      'a-contact-form',
      'work-in-a-workspace',
      'set-up-approvals',
      'send-for-approval',
      'review-and-approve',
      'when-the-usual-way-wont-do',
      'release-workspaces-together',
      'webhooks',
      'ship-the-site',
      'a-site-in-several-languages',
      'members-only-pages',
      'run-on-postgres',
      'back-up-and-restore',
      'deploy-from-ci',
      'a-sign-up-form',
      'harbourstone',
      'harbourstone-with-nextjs',
      'connect-shopify',
      'connect-claude',
      'your-first-server-action',
      'an-endpoint-of-your-own',
      'send-an-old-address-on',
      'change-an-action-in-a-workspace',
      'try-it-without-sending-anything',
      'an-application-form',
      'work-on-pages-from-the-command-line',
      'move-media-in-and-out',
      'undo-a-published-workspace',
      'connect-google-analytics',
      'add-an-extension',
      'help-visitors-find-things',
      'use-your-content-in-an-app',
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
