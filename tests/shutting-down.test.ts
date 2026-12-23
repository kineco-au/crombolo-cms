/**
 * A server started as `crombolo start` starts it, in a process of its own, and stopped by a signal
 * (story 775). It is not PID 1 here, where a signal nothing handles is fatal; as PID 1 of a
 * container it is dropped, which docs/testing.md says is not tested.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(90_000)

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const running: Array<{ kill(signal: 'SIGKILL'): void }> = []
const sites: LocalSite[] = []
afterEach(() => {
  for (const proc of running.splice(0)) proc.kill('SIGKILL')
  for (const site of sites.splice(0)) rmSync(site.dir, { recursive: true, force: true })
})

/** Told as the server closes, after its connections and before its database. */
const closing = (dispose: string) => ({
  'components/actions/closing.ts': `import { writeFileSync } from 'node:fs'
import { ok } from '@crombolo/crombolo/routes'

export const send = () => ok({})
export const dispose = ${dispose}
`,
})
const STUCK = closing("() => new Promise(() => console.log('Closing for ever'))")

/** `crombolo start` in a site's folder, once it says `up`. */
async function start(files: Record<string, string>, up: RegExp, env: Record<string, string> = {}) {
  const site = localSite('shutting-down')
  sites.push(site)
  writeFiles(site.dir, files)
  const proc = Bun.spawn(['bun', BIN, 'start'], {
    cwd: site.dir,
    env: site.env({ PORT: '0', ...env }),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  running.push(proc)
  let said = ''
  const read = async (from: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder()
    for await (const chunk of from) said += decoder.decode(chunk)
  }
  const drained = Promise.all([read(proc.stdout), read(proc.stderr)])
  const until = async (words: RegExp) => {
    for (const end = Date.now() + 60_000; Date.now() < end; await Bun.sleep(20)) {
      if (words.test(said)) return said
      if (proc.exitCode !== null) break
    }
    throw new Error(`The server never said ${words}:\n${said}`)
  }
  await until(up)
  /** How it left, how long after the signal, and all it said. */
  const left = async (since: number) => {
    const code = await proc.exited
    const took = Date.now() - since
    await drained
    return { code, took, said }
  }
  return { site, proc, until, left }
}

/** A site that serves, the server's own process, and a connection left open to it. */
async function serving(files: Record<string, string>) {
  const run = await start(files, /\u2514\u2500/)
  const file = join(run.site.dir, '.crombolo', 'supervisor.json')
  while (!existsSync(file)) await Bun.sleep(20)
  const { port, child } = JSON.parse(readFileSync(file, 'utf8')) as { port: number; child: number }
  return { ...run, port, child, ...(await connection(port)) }
}

/** A connection a client keeps open between requests; `ended` once the server closes it. */
async function connection(port: number) {
  const answer = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<'closed'>()
  const socket = await Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: {
      data: () => answer.resolve(),
      end: () => closed.resolve('closed'),
      close: () => closed.resolve('closed'),
    },
  })
  socket.write('GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n')
  await answer.promise
  return { ended: closed.promise }
}

describe('a server sent a signal (story 775)', () => {
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    test(`${signal}: it closes its connections and its database, and exits as asked`, async () => {
      const s = await serving(closing("() => writeFileSync('closed', 'yes')"))
      const wal = `${s.site.config.sqliteFile}-wal`
      expect(existsSync(wal)).toBe(true)
      const sent = Date.now()
      s.proc.kill(signal)
      expect(await s.ended).toBe('closed')
      const { code, took, said } = await s.left(sent)
      expect(said).toContain('Stopping (SIGTERM)')
      expect(code).toBe(0)
      expect(took).toBeLessThan(8_000)
      // The server's own close ran to its end: SQLite takes this file away as the last connection closes.
      expect(existsSync(join(s.site.dir, 'closed'))).toBe(true)
      expect(existsSync(wal)).toBe(false)
      await expect(fetch(`http://127.0.0.1:${s.port}/health`)).rejects.toThrow()
    })

  test('one that will not close has closed its connections, and a second signal ends it', async () => {
    const s = await serving(STUCK)
    s.proc.kill('SIGTERM')
    await s.until(/Closing for ever/)
    expect(await Promise.race([s.ended, Bun.sleep(3_000)])).toBe('closed')
    await expect(fetch(`http://127.0.0.1:${s.port}/health`)).rejects.toThrow()
    expect(s.proc.exitCode).toBeNull()
    const sent = Date.now()
    s.proc.kill('SIGTERM')
    const { code, took } = await s.left(sent)
    expect(code).toBe(130)
    expect(took).toBeLessThan(3_000)
  })

  test('so does a second one sent to the server itself, where nothing supervises it', async () => {
    const s = await serving(STUCK)
    process.kill(s.child, 'SIGTERM')
    await s.until(/Closing for ever/)
    const sent = Date.now()
    process.kill(s.child, 'SIGTERM')
    const { code, took } = await s.left(sent)
    expect(code).toBe(130)
    expect(took).toBeLessThan(3_000)
  })

  test('and the time limit ends it, before its supervisor would kill it', async () => {
    const s = await serving(STUCK)
    const sent = Date.now()
    s.proc.kill('SIGTERM')
    const { code, took } = await s.left(sent)
    expect(code).toBe(130)
    expect(took).toBeGreaterThan(8_000)
    expect(took).toBeLessThan(11_700)
  })

  test('one still waiting for its database stops as well', async () => {
    const s = await start({}, /attempt|again|Can't reach/i, {
      CROMBOLO_DB: 'postgres',
      CROMBOLO_POSTGRES_URL: 'postgres://nobody:none@127.0.0.1:1/none',
    })
    const sent = Date.now()
    s.proc.kill('SIGTERM')
    const { code, took, said } = await s.left(sent)
    expect(said).toContain('Stopping (SIGTERM)')
    expect(code).toBe(0)
    expect(took).toBeLessThan(5_000)
  })
})
