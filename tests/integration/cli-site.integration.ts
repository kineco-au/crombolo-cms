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
import { join, relative, resolve } from 'node:path'
import { docsSections } from '../../scripts/docs-site.ts'
import { words } from '../support/doc-commands.ts'
import { BackOffice, WORKSPACES } from './support/back-office.ts'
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
    for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
      banner += decoder.decode(chunk)
      if (banner.includes('└─')) break
    }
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
    by: Record<string, (site: string) => Promise<void>> = {},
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
    const option = onPostgres ? 'Postgres' : 'SQLite'
    const steps = walk.stages.flatMap((stage) => stage.steps)
    const left = new Set(Object.keys(by))
    for (const step of steps.filter((step) => !step.only || step.only === option)) {
      let out = ''
      if (left.delete(step.title)) await by[step.title]?.(at)
      for (const code of step.code) {
        if (code.file) {
          writeFileSync(join(siteDir(at), code.file), code.text)
          continue
        }
        if (code.lang !== 'sh') continue
        for (const line of code.text.replaceAll(/\\\n\s*/g, ' ').split('\n'))
          for (const segment of line.split('&&')) {
            const [first, ...rest] = words(segment)
            // Checks of the reader's own machine change nothing here
            if (first === 'uname' || (first === 'bun' && rest[0] === '--version')) continue
            if (first === 'docker' && rest[0] === 'info') continue
            // The run has a Postgres server already: the site gets a database on it.
            if (first === 'docker' && rest[0] === 'run')
              databases.set(join(at, SITE), await siteDatabase(dir, SITE))
            else if (first === 'mkdir') mkdirSync(join(dir, at, rest[0] as string))
            else if (first === 'cd') at = relative(dir, join(dir, at, rest[0] as string))
            else if (first === 'bun' && rest[0] === 'start') out += await start()
            else if (first === 'bunx') {
              const args = rest.slice(1)
              if (args[0] === 'start') out += await start(...args.slice(1))
              else out += (await ok(at, ...args)).out
            } else if (!(first === 'bun' && rest[0] === 'install') && first !== undefined)
              throw new Error(`${slug}, ${step.title}: no way to run "${segment.trim()}"`)
          }
      }
      if (out && step.see) await expectSeen(slug, step.title, step.see, at, out)
    }
    expect(starts, slug).toBe(served.length)
    expect([...left], `${slug}: steps it no longer has`).toEqual([])
  }

  /** A copy of the first site, its database with it, in a folder of the topic's own. */
  async function bakery(topic: string): Promise<string> {
    mkdirSync(join(dir, topic))
    cpSync(join(dir, SITE), join(dir, topic, SITE), { recursive: true })
    const site = join(topic, SITE)
    const database = databases.get(SITE)
    if (database) databases.set(site, await copySiteDatabase(database, topic))
    return site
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
    await follow('work-in-a-workspace', site, [], {
      'Change something in it': async () => {
        const server = await serve(site)
        // Signed in to with the password the site printed, as a reader does
        const password = /password\s+(\S+)/.exec(server.banner)?.[1] as string
        const office = new BackOffice(new URL(server.url).origin)
        await office.signIn(password)
        const { items } = (await (await office.send(WORKSPACES)).json()) as {
          items: Array<{ key: string; name: string }>
        }
        const opened = items.find((w) => w.name === 'Visit us')
        await office.title('Fresh every morning', opened?.key as string)
        expect(await office.live()).toContain('<h1>Home</h1>')
        await server.stop()
      },
    })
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

  test('every walkthrough is followed here', () => {
    expect(docsSections().walkthroughs.children.map((p) => p.slug)).toEqual([
      FIRST,
      'pages-and-blocks',
      'a-contact-form',
      'work-in-a-workspace',
      'editors-and-approvals',
      'webhooks',
      'ship-the-site',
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
