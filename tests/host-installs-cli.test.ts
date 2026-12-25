/**
 * Story 824 from the command line: `extension install`, `upgrade` and `uninstall` with --profile
 * wait for the site's host and say how it ended; `extension jobs` and `extension give-up`, there
 * and in a site's own folder.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ExtensionJobRepository } from '@crombolo/data'
import { bootstrapDatabase, type ExtensionJobView, REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { type FakeHost, fakeHost } from './support/extension-host.ts'
import { BACKOFFICE, giveAdminsInstallCode, signedInServer } from './support/harness.ts'
import { hostConfig, hostSite, movesFiles, registryStub, shopPackage } from './support/host-site.ts'
import { cli, localSite, withSiteDb } from './support/local-site.ts'

const registry = registryStub()
beforeAll(() => {
  registry.publish(shopPackage({ version: '1.0.0' }))
  registry.publish(shopPackage({ version: '2.0.0' }))
})
afterAll(() => registry.stop())

const cleanup: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** A folder with a profile for an address, and the commands run in it. */
function commandsFor(url: string, token: string) {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'host-cli-'))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "${url}"\n`)
  return (...args: string[]) =>
    commandBeside(['extension', ...args, '--profile', 'prod'], {
      cwd: dir,
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
        CROMBOLO_TOKEN: token,
        CROMBOLO_NPM_REGISTRY: registry.url,
      },
    })
}

async function hosted(host: FakeHost) {
  const dir = hostSite()
  movesFiles(host, registry.url, dir)
  const h = await signedInServer({
    config: {
      ...hostConfig(dir, registry.url, host),
      cliTokens: true,
      remote: {
        enabled: true,
        access: 'all',
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    },
    server: { hostTimes: { pollMs: 20, idleMs: 40, callMs: 200, silentMs: 150 } },
  })
  await giveAdminsInstallCode(h)
  /** Answers a proxy gives in the site's place, while it restarts. */
  const away = { answers: 0 }
  const listening = Bun.serve({
    port: 0,
    fetch: (request) => {
      if (away.answers > 0 && request.url.includes('/extension-jobs')) {
        away.answers--
        return new Response('Bad gateway', { status: 502 })
      }
      return h.server.fetch(request)
    },
  })
  cleanup.push(async () => {
    await listening.stop(true)
    await h.server.close().catch(() => {})
    await h.db.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  })
  const made = (await (
    await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'host' })
  ).json()) as { token: string }
  return { h, away, run: commandsFor(`http://localhost:${listening.port}`, made.token) }
}

const GRANT = ['--grant', 'content.read']

describe('on a hosted site, with --profile', () => {
  test('waits for the host through a restart, and says how each ended', async () => {
    const host = fakeHost()
    const { away, run } = await hosted(host)
    away.answers = 1
    const installed = await run('install', '@acme/shop@1.0.0', ...GRANT, '-o', 'json')
    expect(installed.code, installed.err).toBe(0)
    expect(JSON.parse(installed.out)).toMatchObject({
      name: '@acme/shop',
      version: '1.0.0',
      restartPending: false,
      remote: 'prod',
    })
    expect(away.answers).toBe(0)

    const upgraded = await run('upgrade', '@acme/shop', '--yes')
    expect(upgraded.code, upgraded.err).toBe(0)
    expect(upgraded.out).toContain('Shop 2.0.0 is upgraded.')
    expect(host.told()).toEqual(['install', 'upgrade', 'restart'])

    host.stands = () => ({ state: 'failed', reasons: ['Server 2 is not reachable.'] })
    const kept = await run('uninstall', '@acme/shop', '--yes', '-o', 'json')
    expect(kept.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(kept.err).toContain('Shop: not removed.')
    expect(kept.err).toContain('Server 2 is not reachable.')

    // The files went before it failed, and asking again takes the rest out.
    host.stands = () => ({ state: 'done' })
    const gone = await run('uninstall', '@acme/shop', '--yes', '--drop-data')
    expect(gone.code, gone.err).toBe(0)
    expect(gone.out).toContain('Shop was removed. Its data was deleted.')
  }, 180_000)

  test('a refusal exits as one, and past --timeout the job goes on', async () => {
    const host = fakeHost()
    const { run } = await hosted(host)
    host.answers = () => ({ ok: false, reasons: ['Not on a Friday.'] })
    const refused = await run('install', '@acme/shop@1.0.0', ...GRANT, '-o', 'json')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain('The host refused Shop')
    expect(refused.err).toContain('Not on a Friday.')

    host.answers = () => ({ ok: true })
    host.stands = () => ({ state: 'working', message: 'Copying files' })
    const waited = await run('install', '@acme/shop@1.0.0', ...GRANT, '--timeout', '1')
    expect(waited.code).toBe(ERROR_KINDS.timeout.exitCode)
    expect(waited.err).toContain('Installing Shop has not ended yet.')
    expect(waited.err).toContain('crombolo extension jobs --profile prod')

    const listed = await run('jobs')
    expect(listed.out).toContain('@acme/shop@1.0.0  installing: Copying files')
    const second = await run('install', '@acme/shop@1.0.0', ...GRANT)
    expect(second.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(second.err).toContain('Shop is already being installed.')
    const answering = await run('give-up', 'shop')
    expect(answering.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(answering.err).toContain('The host is still working on Shop.')

    host.stands = () => {
      throw new Error('down')
    }
    await Bun.sleep(400)
    expect((await run('jobs')).out).toContain('no answer since')
    const gaveUp = await run('give-up', '@acme/shop', '-o', 'json')
    expect(gaveUp.code, gaveUp.err).toBe(0)
    const { items } = JSON.parse((await run('jobs', '-o', 'json')).out) as {
      items: ExtensionJobView[]
    }
    expect(items).toEqual([
      expect.objectContaining({ id: 'shop', state: 'given-up', job: JSON.parse(gaveUp.out).job }),
    ])
    expect((await run('give-up', 'shop')).code).toBe(ERROR_KINDS.not_found.exitCode)
  }, 180_000)

  test('a site from before says it needs a newer crombolo', async () => {
    const older: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request): Response =>
        new URL(request.url).pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Older site',
              api: `http://localhost:${older.port}${REMOTE_API_PATH}`,
              auth: {},
              capabilities: ['bundle-manage'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : request.method === 'POST'
            ? Response.json({ ok: true, message: 'Installed @acme/shop@1.0.0.' })
            : new Response('Not Found', { status: 404 }),
    })
    cleanup.push(() => older.stop(true))
    const run = commandsFor(`http://localhost:${older.port}`, 'crombolo_pat_unused')
    for (const args of [['jobs'], ['give-up', 'shop']]) {
      const refused = await run(...args)
      expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err).toContain('This site needs a newer crombolo to')
    }
    // Its answer is the end of it, with nothing to wait for.
    const installed = await run('install', '@acme/shop@1.0.0', ...GRANT)
    expect(installed.code, installed.err).toBe(0)
    expect(installed.out).toContain('Installed @acme/shop@1.0.0.')
  }, 60_000)
})

test("in a site's own folder: what its host is doing, and giving up on it", async () => {
  const here = localSite('host-jobs')
  cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
  await (await bootstrapDatabase(here.config)).db.close()
  expect(cli(here, ['extension', 'jobs']).out).toContain('Nothing is under way.')
  expect(cli(here, ['extension', 'give-up', 'shop']).code).toBe(ERROR_KINDS.not_found.exitCode)
  await withSiteDb(here, (db) =>
    new ExtensionJobRepository(db).start({
      key: crypto.randomUUID(),
      kind: 'install',
      extensionId: 'shop',
      packageName: '@acme/shop',
      title: 'Shop',
      version: '1.0.0',
      fromVersion: null,
      agreed: {},
      askedByKey: null,
      askedByName: 'Maya Lind',
      askedByEmail: null,
      askedAt: new Date(Date.now() - 10 * 60_000),
    }),
  )
  expect(cli(here, ['extension', 'jobs']).out).toContain('@acme/shop@1.0.0  installing')
  const gaveUp = cli(here, ['extension', 'give-up', 'shop'])
  expect(gaveUp.code, gaveUp.err).toBe(0)
  expect(gaveUp.out).toContain('Gave up on installing Shop.')
  const [job] = (
    JSON.parse(cli(here, ['extension', 'jobs', '-o', 'json']).out) as { items: ExtensionJobView[] }
  ).items
  expect(job?.state).toBe('given-up')
}, 90_000)
