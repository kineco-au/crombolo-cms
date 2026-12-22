/**
 * Where `crombolo workspace address` says a workspace of this folder's own site is: at the
 * address the running site answers at, which the link opens; the address it will have, and a
 * warning, while it is not running; and the application address where the site has one.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SUPERVISOR_FILE } from '../packages/cli/src/support/supervise.ts'
import { ROOT } from '../scripts/packages.ts'
import { type LocalSite, localSite, serveSite } from './support/local-site.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')

describe('crombolo workspace address, on this folder’s site', () => {
  let here: LocalSite
  /** A port nothing listens on, let go as soon as it is known. */
  let free: number
  // Not waited for in step, since this process may be the running site it asks.
  const run = async (extra: Record<string, string>, ...args: string[]) => {
    const proc = Bun.spawn(['bun', BIN, ...args], {
      cwd: here.dir,
      env: here.env({
        CROMBOLO_WORKSPACES: 'true',
        CROMBOLO_APPLICATION_URL: '',
        PORT: String(free),
        ...extra,
      }),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return { out, err, code }
  }
  const addressed = async (extra: Record<string, string> = {}, ...more: string[]) => {
    const done = await run(extra, 'workspace', 'address', 'Spring', ...more, '-o', 'json')
    expect(done.code, done.out + done.err).toBe(0)
    return { url: new URL(JSON.parse(done.out).url as string), err: done.err }
  }

  beforeAll(async () => {
    const probe = Bun.serve({ port: 0, fetch: () => new Response() })
    free = probe.port as number
    probe.stop(true)
    here = localSite('workspace-address')
    for (const args of [
      ['types', 'sync'],
      ['workspace', 'open', 'Spring'],
    ]) {
      const done = await run({}, ...args)
      expect(done.code, done.err).toBe(0)
    }
  }, 60_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('the running site’s, on whatever port it has, and the link lets them in', async () => {
    const h = await serveSite(here, { workspaces: true })
    const served = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    const record = join(here.dir, SUPERVISOR_FILE)
    mkdirSync(dirname(record), { recursive: true })
    writeFileSync(
      record,
      JSON.stringify({ pid: process.pid, child: process.pid, port: served.port }),
    )
    try {
      const { url, err } = await addressed({}, '--path', '/about')
      expect(url.origin).toBe(`http://localhost:${served.port}`)
      expect(url.pathname).toBe('/about')
      expect(err).not.toContain('running')
      const followed = await fetch(url, { redirect: 'manual' })
      expect(followed.status).toBeGreaterThanOrEqual(300)
      expect(followed.status).toBeLessThan(400)
      expect(followed.headers.get('set-cookie')).toContain('workspace')
    } finally {
      rmSync(record, { force: true })
      await served.stop(true)
      await h.db.close()
    }
  }, 60_000)

  test('while it is not running, the one it will have, saying so', async () => {
    const { url, err } = await addressed()
    expect(url.origin).toBe(`http://localhost:${free}`)
    expect(err).toContain('The site is not running')
    expect(err).toContain('crombolo start')
  }, 60_000)

  test('the application address, where the site has one', async () => {
    const { url, err } = await addressed({ CROMBOLO_APPLICATION_URL: 'https://www.example.test' })
    expect(url.origin).toBe('https://www.example.test')
    expect(err).not.toContain('running')
  }, 60_000)
})
