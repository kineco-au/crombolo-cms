/**
 * Story 241: `crombolo start` supervises its server, and `crombolo restart`
 * swaps in a new one with no outage; a new server that fails to boot leaves the
 * old one serving. Story 699: a site short of memory leaves by itself, once what it has in
 * hand is answered. Real processes, so an integration test.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  dropSiteDatabases,
  postgresEnv,
  type SiteDatabase,
  siteDatabase,
} from './support/database.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')

interface Run {
  code: number
  out: string
}

describe('restarting a supervised site, end to end', () => {
  let dir: string
  let proc: Bun.Subprocess<'ignore', 'pipe', 'pipe'> | undefined
  let url = ''
  const site = () => join(dir, 'site')
  const read = (path: string) => JSON.parse(readFileSync(join(site(), path), 'utf8'))

  let database: SiteDatabase | undefined
  function environment(): Record<string, string> {
    const inherited = { ...(process.env as Record<string, string>) }
    for (const name of [
      'CROMBOLO_SQLITE_FILE',
      'CROMBOLO_COMPONENTS_DIR',
      'CROMBOLO_SCHEMA_DIR',
      'CROMBOLO_MEDIA_DIR',
      'CROMBOLO_CSS_DIR',
      'CROMBOLO_SITE_NAME',
    ])
      delete inherited[name]
    return {
      ...inherited,
      CROMBOLO_DB: 'sqlite',
      ...postgresEnv(database),
      CROMBOLO_LOGS_DIR: join(dir, 'logs'),
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_ADMIN_PASSWORD: 'integration-password',
    }
  }

  async function cli(...args: string[]): Promise<Run> {
    const run = Bun.spawn(['bun', CLI, ...args], {
      cwd: site(),
      env: environment(),
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => run.kill(), 180_000)
    const [out, err] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
    ])
    clearTimeout(timer)
    return { code: await run.exited, out: `${out}${err}` }
  }

  /** Starts the site and waits until it says where it answers. */
  async function start(more: Record<string, string> = {}) {
    const started = Bun.spawn(['bun', CLI, 'start', '--keep-admin'], {
      cwd: site(),
      env: { ...environment(), NODE_ENV: 'production', PORT: '0', ...more },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    proc = started
    const timer = setTimeout(() => started.kill(), 90_000)
    const decoder = new TextDecoder()
    let banner = ''
    for await (const chunk of started.stdout) {
      banner += decoder.decode(chunk)
      if (banner.includes('└─')) break
    }
    clearTimeout(timer)
    url = /(?:site|backoffice)\s+(http:\/\/[^/\s]+\/)/.exec(banner)?.[1] ?? ''
    expect(url, banner).not.toBe('')
  }

  const healthy = async () => (await fetch(new URL('health', url))).status

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'output'), { recursive: true })
    dir = mkdtempSync(join(ROOT, 'output', 'restart-'))
    database = await siteDatabase(dir, 'restart')
    mkdirSync(site(), { recursive: true })
    const init = await cli('init', '--name', 'Restarts', '--template', 'basic')
    expect(init.code, init.out).toBe(0)
  })
  afterAll(async () => {
    if (proc) {
      proc.kill()
      await proc.exited
    }
    rmSync(dir, { recursive: true, force: true })
    await dropSiteDatabases()
  })

  test('start supervises: the server is its child, and says where it answers', async () => {
    await start()
    expect(await healthy()).toBe(200)
    // Written once the server is up, which a moment after the banner it is.
    for (let i = 0; i < 40; i++) {
      try {
        read('.crombolo/supervisor.json')
        break
      } catch {
        await Bun.sleep(250)
      }
    }
    const supervisor = read('.crombolo/supervisor.json')
    expect(supervisor.pid).toBe(proc?.pid)
    expect(supervisor.child).not.toBe(proc?.pid)
    expect(String(supervisor.port)).toBe(new URL(url).port)
  }, 120_000)

  test('restart: a new server takes over on the same port, and nothing waits for one', async () => {
    const before = read('.crombolo/supervisor.json')
    mkdirSync(join(site(), '.crombolo'), { recursive: true })
    writeFileSync(
      join(site(), '.crombolo', 'restart-pending.json'),
      JSON.stringify({ since: new Date().toISOString(), reasons: ['a bundle'] }),
    )
    // Story 1220: packages a stopped server had still to install are, before the new one reads the code.
    const words = join(site(), 'extensions', 'words')
    const needs = '"name": "words", "dependencies": { "one": "file:one" }'
    for (const [path, text] of Object.entries({
      'package.json': `{ ${needs} }`,
      'one/package.json': '{ "name": "one", "version": "1.0.0" }',
      'bun.lock': `{ "lockfileVersion": 1, "workspaces": { "": { ${needs} } }, "packages": { "one": ["one@file:one", {}] } }`,
    })) {
      mkdirSync(dirname(join(words, path)), { recursive: true })
      writeFileSync(join(words, path), text)
    }
    const waits = join(site(), '.crombolo', 'packages-wait.json')
    writeFileSync(waits, JSON.stringify({ folders: ['extensions/words'] }))
    const run = await cli('restart', '-o', 'json')
    expect(run.code, run.out).toBe(0)
    const after = read('.crombolo/supervisor.json')
    expect(after.child).not.toBe(before.child)
    expect(after.port).toBe(before.port)
    expect(await healthy()).toBe(200)
    expect(read('.crombolo/restart.json').ok).toBe(true)
    expect(() => read('.crombolo/restart-pending.json')).toThrow()
    expect(read('extensions/words/node_modules/one/package.json').name).toBe('one')
  }, 200_000)

  test('a new server that fails to boot leaves the old one serving, and says why', async () => {
    const config = join(site(), 'crombolo.config.ts')
    const kept = readFileSync(config, 'utf8')
    const before = read('.crombolo/supervisor.json')
    appendFileSync(config, "\nthrow new Error('broken on purpose')\n")
    try {
      const run = await cli('restart')
      expect(run.code).not.toBe(0)
      expect(run.out).toContain('broken on purpose')
      const last = read('.crombolo/restart.json')
      expect(last.ok).toBe(false)
      expect(last.reason).toContain('broken on purpose')
      expect(read('.crombolo/supervisor.json').child).toBe(before.child)
      expect(await healthy()).toBe(200)
    } finally {
      writeFileSync(config, kept)
    }
  }, 200_000)

  test('a stop takes the supervisor and its server down together', async () => {
    const supervisor = read('.crombolo/supervisor.json')
    proc?.kill()
    expect(await proc?.exited).toBe(0)
    proc = undefined
    expect(() => process.kill(supervisor.child, 0)).toThrow()
    expect(() => read('.crombolo/supervisor.json')).toThrow()
  }, 60_000)

  test('packages that can’t be installed: the site starts without them, unless a route needs them (story 1328)', async () => {
    const words = join(site(), 'extensions', 'words')
    const waits = join(site(), '.crombolo', 'packages-wait.json')
    const route = join(site(), 'components', 'routes', 'needs.ts')
    const page = join(site(), 'components', 'content-types', 'contentPage.tsx')
    const kept = readFileSync(page, 'utf8')
    const needs = '"name": "words", "dependencies": { "not-there": "file:not-there" }'
    mkdirSync(words, { recursive: true })
    mkdirSync(dirname(route), { recursive: true })
    writeFileSync(join(words, 'package.json'), `{ ${needs} }`)
    writeFileSync(
      join(words, 'bun.lock'),
      `{ "lockfileVersion": 1, "workspaces": { "": { ${needs} } }, "packages": { "not-there": ["not-there@file:not-there", {}] } }`,
    )
    writeFileSync(waits, JSON.stringify({ folders: ['extensions/words'] }))
    const stop = async () => {
      proc?.kill()
      await proc?.exited
      proc = undefined
    }
    /** Written a moment after the banner. */
    const supervised = async () => {
      for (let i = 0; i < 40; i++) {
        try {
          return read('.crombolo/supervisor.json')
        } catch {
          await Bun.sleep(250)
        }
      }
      throw new Error('No supervisor.json')
    }
    /** The home page's status once it is `status`, or as it is after `ms`. */
    const answers = async (status: number, ms: number) => {
      const until = Date.now() + ms
      let got = 0
      while (got !== status && Date.now() < until) {
        got = (await fetch(url)).status
        if (got !== status) await Bun.sleep(500)
      }
      return got
    }
    try {
      await start()
      expect(await healthy()).toBe(200)
      expect((await fetch(url)).status).toBe(200)
      expect(JSON.parse(readFileSync(waits, 'utf8')).installed).toBeUndefined()
      await stop()

      // A page's own code is read as it is first drawn, by the server that was running too.
      await start()
      writeFileSync(page, `import 'not-there'\n${kept}`)
      expect(await answers(500, 40_000)).toBe(500)
      await stop()
      await start()
      expect(await healthy()).toBe(200)
      expect((await fetch(url)).status).toBe(500)
      await stop()
      writeFileSync(page, kept)

      // The server that was running keeps the code it had; one that starts has none to keep.
      await start()
      expect((await fetch(url)).status).toBe(200)
      const needing = `import 'not-there'\nimport { ok, route } from '@crombolo/crombolo/routes'\n\nexport const needs = route('/needs', { GET: () => ok('needs') })\n`
      writeFileSync(route, needing)
      expect(await answers(500, 20_000)).toBe(200)

      // Asked to restart: with room for both, the old server goes on; with none, it has gone.
      const serving = await supervised()
      const beside = await cli('restart')
      expect(beside.code).not.toBe(0)
      expect(beside.out).toContain('components/routes/needs.ts')
      expect(beside.out).toContain('not-there')
      expect((await supervised()).child).toBe(serving.child)
      expect((await fetch(url)).status).toBe(200)
      await stop()
      rmSync(route)
      await start({ CROMBOLO_MEMORY_LIMIT_MB: '1024' })
      await supervised()
      writeFileSync(route, needing)
      const alone = await cli('restart')
      expect(alone.code).not.toBe(0)
      expect(alone.out).toContain('components/routes/needs.ts')
      expect(alone.out).toContain('The site is stopped')
      expect(await proc?.exited).not.toBe(0)
      proc = undefined
      const refused = Bun.spawn(['bun', CLI, 'start', '--keep-admin'], {
        cwd: site(),
        env: { ...environment(), NODE_ENV: 'production', PORT: '0' },
        stdout: 'ignore',
        stderr: 'pipe',
      })
      const timer = setTimeout(() => refused.kill(), 60_000)
      const decoder = new TextDecoder()
      let said = ''
      for await (const chunk of refused.stderr) {
        said += decoder.decode(chunk, { stream: true })
        if (said.includes('Trying again in')) break
      }
      clearTimeout(timer)
      const at = /(http:\S+) explains this while it retries/.exec(said)?.[1] ?? ''
      const answered = at ? (await fetch(at)).status : said
      refused.kill()
      await refused.exited
      expect(said).toContain('These views cannot serve')
      expect(said).toContain('not-there')
      expect(answered).toBe(503)
    } finally {
      await stop()
      writeFileSync(page, kept)
      for (const path of [words, route, waits]) rmSync(path, { recursive: true, force: true })
    }
  }, 300_000)

  test('on a small instance the old server stops first, having answered what it had', async () => {
    const config = join(site(), 'crombolo.config.ts')
    const kept = readFileSync(config, 'utf8')
    const slow = `${kept.replace('request: [', 'request: [slow, ')}
async function slow(request: Request, next: () => Promise<Response>) {
  if (new URL(request.url).pathname !== '/slow') return next()
  await Bun.sleep(1_500)
  return new Response('done')
}
`
    writeFileSync(config, slow)
    try {
      await start({ CROMBOLO_MEMORY_LIMIT_MB: '1024' })
      const running = proc as NonNullable<typeof proc>
      for (let i = 0; i < 40; i++) {
        try {
          read('.crombolo/supervisor.json')
          break
        } catch {
          await Bun.sleep(250)
        }
      }
      const before = read('.crombolo/supervisor.json')
      const inHand = fetch(new URL('slow', url)).then((answer) => answer.text())
      await Bun.sleep(300)
      // Never two at once: the old one has gone before a new one is started.
      let most = 0
      let watching = true
      const counted = (async () => {
        while (watching) {
          const children = readFileSync(`/proc/${running.pid}/task/${running.pid}/children`, 'utf8')
          most = Math.max(most, children.split(' ').filter(Boolean).length)
          await Bun.sleep(50)
        }
      })()
      const run = await cli('restart')
      watching = false
      await counted
      expect(run.code, run.out).toBe(0)
      expect(most).toBe(1)
      expect(await inHand).toBe('done')
      const after = read('.crombolo/supervisor.json')
      expect(after.child).not.toBe(before.child)
      expect(after.port).toBe(before.port)
      expect(await healthy()).toBe(200)

      appendFileSync(config, "\nthrow new Error('broken on purpose')\n")
      const failed = await cli('restart')
      expect(failed.code).not.toBe(0)
      expect(failed.out).toContain('broken on purpose')
      expect(failed.out).toContain('The site is stopped.')
      expect(await running.exited).not.toBe(0)
      proc = undefined
      expect(read('.crombolo/restart.json')).toMatchObject({ ok: false, stopped: true })
      expect(() => read('.crombolo/supervisor.json')).toThrow()
    } finally {
      proc?.kill()
      await proc?.exited
      proc = undefined
      writeFileSync(config, kept)
    }
  }, 200_000)

  test('short of memory, it finishes what is in hand, then leaves to be started again', async () => {
    const config = join(site(), 'crombolo.config.ts')
    const kept = readFileSync(config, 'utf8')
    writeFileSync(
      config,
      `${kept.replace('request: [', 'request: [memory, ')}
let filled: Buffer | undefined
async function memory(request: Request, next: () => Promise<Response>) {
  const { pathname } = new URL(request.url)
  if (pathname === '/fill') filled = Buffer.alloc(900 * 1024 * 1024, 1)
  else if (pathname === '/slow') await Bun.sleep(1_500)
  else return next()
  return new Response(\`done \${filled?.length ?? 0}\`)
}
`,
    )
    try {
      await start({
        CROMBOLO_MEMORY_LIMIT_MB: '1000',
        CROMBOLO_SUPERVISED: 'true',
        CROMBOLO_MEMORY_RESTART_MINUTES: '0.1',
      })
      const running = proc as NonNullable<typeof proc>
      let left = false
      void running.exited.then(() => {
        left = true
      })
      // Past the time in which being short would be from the start.
      await Bun.sleep(7_000)
      expect(await (await fetch(new URL('fill', url))).text()).toContain('done')
      const answers: string[] = []
      const lost: string[] = []
      while (!left && answers.length < 60) {
        // One in hand at every moment, each overlapping the next.
        void fetch(new URL('slow', url), { keepalive: false })
          .then(async (answer) => answers.push(`${answer.status} ${await answer.text()}`))
          .catch((error: { code?: string }) => {
            // Refused is not taken: whoever asks tries again.
            if (!/refused/i.test(String(error.code))) lost.push(String(error.code ?? error))
          })
        await Bun.sleep(500)
      }
      expect(await running.exited).toBe(75)
      proc = undefined
      await Bun.sleep(100)
      expect(lost).toEqual([])
      expect(answers.length).toBeGreaterThan(5)
      expect(new Set(answers.map((answer) => answer.slice(0, 8)))).toEqual(new Set(['200 done']))

      // Started again at once, it is well, and has its hour's turn behind it.
      await start({ CROMBOLO_MEMORY_LIMIT_MB: '100000' })
      expect(await (await fetch(new URL('health', url))).json()).toMatchObject({
        ok: true,
        degraded: false,
        memory: { state: 'ok' },
      })
    } finally {
      writeFileSync(config, kept)
    }
  }, 200_000)
})
