/**
 * Story 818: a restart leaves no finished process behind. A process whose parent has gone passes
 * to its nearest ancestor that takes orphans in: a container's first process, which clears away
 * only what it started. Here this test takes that part (`PR_SET_CHILD_SUBREAPER`), so what a
 * server leaves is seen whatever the first process is. Linux only.
 */
import { dlopen, FFIType } from 'bun:ffi'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseCookies } from '@crombolo/auth'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'
import { publishedBeside } from '../support/published.ts'
import {
  dropSiteDatabases,
  postgresEnv,
  type SiteDatabase,
  siteDatabase,
} from './support/database.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
const PASSWORD = 'integration-password'
const API = managementApiPath(DEFAULT_BACKOFFICE_PATH)
const WORKSPACES = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/workspaces`
const RESTARTS = 4

const PAGE = `import Banner from '../parts/banner.tsx'

export default () => <main><Banner /></main>
`
const BANNER = 'export default () => <p>Welcome</p>\n'
const PID_BANNER = 'export default () => <p>pid {String(process.pid)}</p>\n'
const STUBBORN_BANNER = `process.on('SIGTERM', () => {})\n${PID_BANNER}`

const PR_SET_CHILD_SUBREAPER = 36
const WNOHANG = 1

/** Has this process take in the orphans of what it starts, and clear away those that ended. */
function orphanage() {
  const musl = readdirSync('/lib').find((name) => name.startsWith('libc.musl-'))
  const { symbols } = dlopen(musl ? join('/lib', musl) : 'libc.so.6', {
    prctl: {
      args: [FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64],
      returns: FFIType.i32,
    },
    waitpid: { args: [FFIType.i32, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  })
  return {
    take: (on: boolean) => symbols.prctl(PR_SET_CHILD_SUBREAPER, on ? 1 : 0, 0, 0, 0),
    clear: (pid: number) => symbols.waitpid(pid, null, WNOHANG),
  }
}

interface Listed {
  pid: number
  parent: number
  state: string
}

/** Every process below this one. */
function below(): Listed[] {
  const all = readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name): Listed[] => {
      try {
        const stat = readFileSync(`/proc/${name}/stat`, 'utf8')
        const [state, parent] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
        return [{ pid: Number(name), parent: Number(parent), state: state as string }]
      } catch {
        return []
      }
    })
  const found: Listed[] = []
  const from = (pid: number) => {
    for (const one of all.filter(({ parent }) => parent === pid)) {
      found.push(one)
      from(one.pid)
    }
  }
  from(process.pid)
  return found
}

const finished = () => below().filter(({ state }) => state === 'Z')
const runs = (pid: number) => below().some((one) => one.pid === pid && one.state !== 'Z')

async function until(what: string, holds: () => boolean, withinMs = 20_000) {
  const end = Date.now() + withinMs
  while (!holds()) {
    if (Date.now() > end) throw new Error(`Not in time: ${what}`)
    await Bun.sleep(50)
  }
}

describe.skipIf(process.platform !== 'linux')('the processes a restart leaves', () => {
  let dir: string
  let origin = ''
  let proc: Bun.Subprocess<'ignore', 'pipe', 'pipe'> | undefined
  let database: SiteDatabase | undefined
  let orphans: ReturnType<typeof orphanage>
  let workspace = ''
  const cookies = new Map<string, string>()
  const site = () => join(dir, 'site')

  function environment(): Record<string, string> {
    const inherited = { ...(process.env as Record<string, string>) }
    for (const name of [
      'CROMBOLO_SQLITE_FILE',
      'CROMBOLO_COMPONENTS_DIR',
      'CROMBOLO_SCHEMA_DIR',
      'CROMBOLO_MEDIA_DIR',
      'CROMBOLO_CSS_DIR',
      'CROMBOLO_SCRIPTS_DIR',
      'CROMBOLO_SITE_NAME',
    ])
      delete inherited[name]
    return {
      ...inherited,
      CROMBOLO_DB: 'sqlite',
      ...postgresEnv(database),
      CROMBOLO_LOGS_DIR: join(dir, 'logs'),
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_ADMIN_PASSWORD: PASSWORD,
    }
  }

  async function ran(args: string[]) {
    const run = Bun.spawn(['bun', CLI, ...args], {
      cwd: site(),
      env: environment(),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
    ])
    return { code: await run.exited, out, err }
  }

  async function ok(...args: string[]) {
    const { code, out, err } = await publishedBeside(args, (each) => ran(each))
    expect(code, `crombolo ${args.join(' ')}\n${out}${err}`).toBe(0)
  }

  async function start(more: Record<string, string> = {}) {
    const started = Bun.spawn(['bun', CLI, 'start', '--keep-admin'], {
      cwd: site(),
      env: {
        ...environment(),
        NODE_ENV: 'production',
        PORT: '0',
        CROMBOLO_WORKSPACES: 'true',
        CROMBOLO_SCHEMA_WRITABLE: 'true',
        ...more,
      },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    proc = started
    const decoder = new TextDecoder()
    let banner = ''
    for await (const chunk of started.stdout) {
      banner += decoder.decode(chunk)
      if (banner.includes('└─')) break
    }
    const url = /(?:site|backoffice)\s+(http:\/\/[^/\s]+)/.exec(banner)?.[1]
    if (!url) throw new Error(`the site did not start:\n${banner}`)
    origin = url
    await until('the supervisor to say who it is', () => server() !== undefined)
  }

  /** The process id of the server serving now. */
  const server = (): number | undefined => {
    try {
      const file = join(site(), '.crombolo', 'supervisor.json')
      const record = JSON.parse(readFileSync(file, 'utf8')) as { pid: number; child: number }
      return record.pid === proc?.pid ? record.child : undefined
    } catch {
      return undefined
    }
  }

  async function stop() {
    proc?.kill()
    const code = await proc?.exited
    proc = undefined
    return code
  }

  async function call(method: string, path: string, body?: unknown, inside?: string) {
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        cookie: [...cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
        ...(inside ? { 'crombolo-workspace': inside } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    for (const header of response.headers.getSetCookie())
      for (const [name, value] of parseCookies(header.split(';')[0] ?? ''))
        if (value === '') cookies.delete(name)
        else cookies.set(name, value)
    const text = await response.text()
    expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300)
    return text ? JSON.parse(text) : undefined
  }

  const banner = (content: string) =>
    call(
      'PUT',
      `${API}/partial-view/${encodeURIComponent('/parts/banner.tsx')}`,
      { content },
      workspace,
    )

  /** Looks at the workspace, and answers the process that drew it. */
  async function look(): Promise<number> {
    const drawn = (await call('GET', `${WORKSPACES}/${workspace}/render?path=/`)) as {
      status: string
      html: string
    }
    expect(drawn).toMatchObject({ status: 'ok', views: 'workspace' })
    const pid = Number(/pid (\d+)/.exec(drawn.html)?.[1])
    expect(runs(pid)).toBe(true)
    return pid
  }

  async function restart() {
    const old = server() as number
    await ok('restart')
    expect(server()).not.toBe(old)
    await until('the old server to leave', () => !below().some(({ pid }) => pid === old))
  }

  /** Restarts it several times with the workspace open; as many processes run after each. */
  async function restartsLeaveNothing() {
    await look()
    const counts: number[] = []
    for (let n = 0; n < RESTARTS; n++) {
      await restart()
      await look()
      counts.push(below().length)
    }
    expect(finished()).toEqual([])
    expect(counts).toEqual(counts.map(() => counts[0] as number))
  }

  beforeAll(async () => {
    orphans = orphanage()
    expect(orphans.take(true)).toBe(0)
    mkdirSync(join(ROOT, 'output'), { recursive: true })
    dir = mkdtempSync(join(ROOT, 'output', 'restart-processes-'))
    database = await siteDatabase(dir, 'restart-processes')
    mkdirSync(site())
    await ok('init', '--name', 'Restarts', '--empty')
    await ok('types', 'new', 'content-type', 'textPage', '--name', 'Text page', '--at-root')
    mkdirSync(join(site(), 'components', 'parts'), { recursive: true })
    writeFileSync(join(site(), 'components', 'content-types', 'textPage.tsx'), PAGE)
    writeFileSync(join(site(), 'components', 'parts', 'banner.tsx'), BANNER)
    await ok('content', 'new', '/Home', '--type', 'textPage', '--set', 'title=Home')
    await start()
    await call('POST', `${API}/security/back-office/login`, {
      username: 'admin@crombolo.local',
      password: PASSWORD,
    })
    workspace = (await call('POST', WORKSPACES, { name: 'Spring sale' })).key
    await banner(PID_BANNER)
  }, 180_000)

  afterAll(async () => {
    await stop()
    for (const { pid } of finished()) orphans.clear(pid)
    orphans.take(false)
    if (dir) rmSync(dir, { recursive: true, force: true })
    await dropSiteDatabases()
  })

  test('restarted several times with a workspace open, it runs as many as after the first', async () => {
    await restartsLeaveNothing()
  }, 180_000)

  test('a workspace’s process that ignores being asked to end holds up neither a restart nor a stop', async () => {
    await banner(STUBBORN_BANNER)
    const first = await look()
    await restart()
    expect(runs(first)).toBe(false)
    const second = await look()
    const asked = Date.now()
    expect(await stop()).toBe(0)
    expect(Date.now() - asked).toBeLessThan(10_000)
    expect(runs(second)).toBe(false)
    expect(finished()).toEqual([])
  }, 120_000)

  test('the same where the old server stops before the new one starts', async () => {
    await start({ CROMBOLO_MEMORY_LIMIT_MB: '1024' })
    await banner(PID_BANNER)
    await restartsLeaveNothing()
    expect(await stop()).toBe(0)
    expect(finished()).toEqual([])
  }, 180_000)

  test('a server killed outright leaves no workspace’s process running', async () => {
    await start()
    const pid = await look()
    process.kill(server() as number, 'SIGKILL')
    await proc?.exited
    proc = undefined
    await until('the workspace’s process to end', () => !runs(pid))
  }, 60_000)
})
