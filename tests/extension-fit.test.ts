/**
 * Story 871: an extension is installed at the newest version this CMS can run, whichever way it
 * is installed, and what is shown before agreeing is what is then installed. A registry stub
 * serves packed fixtures, and `bun add` installs them for real.
 */
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { createExtensionRegistry, readRecord } from '@crombolo/backoffice-host'
import { installExtension } from '@crombolo/crombolo/host'
import { bootstrapDatabase, createMarketplace, localBundleAdmin, VERSION } from '@crombolo/server'
import { fakeHost } from './support/extension-host.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import {
  hostConfig,
  hostSite,
  movesFiles,
  registryStub,
  type ShopVersion,
  shopPackage,
} from './support/host-site.ts'
import { localSite } from './support/local-site.ts'

/** One name a test: bun keeps what it read of a package for a while. */
let NAME = ''
let names = 0
beforeEach(() => {
  NAME = `@acme/shop-${++names}`
})
const [major, minor] = VERSION.split('.').map(Number) as [number, number]
const NEXT = `${major}.${minor + 1}.0`
const LATER = `>=${NEXT}`
const GRANT = ['content.read']
const API = `${BACKOFFICE}/crombolo/api/extensions`

const registry = registryStub()
const publish = (...versions: ShopVersion[]) => {
  for (const version of versions) registry.publish(shopPackage({ name: NAME, ...version }))
}
afterAll(() => registry.stop())

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
  registry.clear()
})

const site = () => {
  const dir = hostSite()
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const marketFor = (dir: string) =>
  createMarketplace({
    registry: registry.url,
    keyword: 'crombolo-extension',
    marketplaceUrl: 'https://example.com',
    extensions: createExtensionRegistry(dir, { cache: false }),
    siteDir: dir,
  })
const AGREED = { grant: GRANT, isAdmin: true }
const landed = (dir: string) => readRecord(dir).shop?.version
const tarballs = () => registry.asked.filter((path) => path.endsWith('.tgz'))

describe('the version chosen', () => {
  test('is the newest this CMS can run, and what is shown is that version', async () => {
    publish(
      { version: '1.0.0', screens: true, permissions: {} },
      { version: '1.1.0' },
      {
        version: '2.0.0',
        needs: LATER,
        permissions: { 'content.read': 'Shows pages', 'members.read': 'Names buyers' },
      },
    )
    const dir = site()
    const market = marketFor(dir)
    const newer = { version: '2.0.0', needs: `${NEXT} or later` }
    expect(await market.search(undefined)).toEqual([
      expect.objectContaining({
        name: NAME,
        version: '1.1.0',
        carries: { extensions: false, content: false, server: true },
        installable: true,
        newer,
      }),
    ])
    expect(await market.inspect(NAME)).toMatchObject({
      ok: true,
      version: '1.1.0',
      permissions: GRANT,
      newer,
    })
    expect(await market.install(NAME, undefined)).toMatchObject({
      needsGrant: true,
      version: '1.1.0',
    })
    const outcome = await market.install(NAME, undefined, AGREED)
    expect(outcome.ok, outcome.message).toBe(true)
    expect(outcome.dependency?.version).toBe('1.1.0')
    expect(landed(dir)).toBe('1.1.0')
  }, 60_000)

  test('of a range is the newest in it that fits, and an exact one is held to', async () => {
    publish(
      { version: '1.0.0' },
      { version: '1.1.0', needs: LATER },
      { version: '2.0.0' },
      { version: '3.0.0', needs: LATER },
    )
    const market = marketFor(site())
    expect(await market.inspect(NAME, '^1.0.0')).toMatchObject({
      ok: true,
      version: '1.0.0',
      newer: { version: '1.1.0' },
    })
    expect(await market.inspect(NAME, '*')).toMatchObject({ ok: true, version: '2.0.0' })
    expect(await market.inspect(NAME, 'latest')).toMatchObject({ ok: true, version: '2.0.0' })
    const exact = await market.inspect(NAME, '1.0.0')
    expect(exact).toMatchObject({ ok: true, version: '1.0.0' })
    expect(exact).not.toHaveProperty('newer')
    for (const version of ['1.1.0', '3.0.0'])
      expect(await market.install(NAME, version, AGREED)).toEqual({
        ok: false,
        message: `${NAME} was not installed: ${version} needs Crombolo ${NEXT} or later, and this site runs ${VERSION}.`,
      })
  })

  test('is never one the publisher holds back, nor a trial one while a stable one fits', async () => {
    publish({ version: '1.0.0' }, { version: '1.1.0' }, { version: '1.2.0-beta.1' })
    registry.markLatest('1.0.0')
    const market = marketFor(site())
    expect(await market.inspect(NAME)).toMatchObject({ version: '1.0.0' })
    registry.markLatest('1.2.0-beta.1')
    expect(await market.inspect(NAME)).toMatchObject({ version: '1.1.0' })
    expect(await market.inspect(NAME, '>=1.0.0')).toMatchObject({ version: '1.1.0' })
    expect(await market.inspect(NAME, '1.2.0-beta.1')).toMatchObject({ version: '1.2.0-beta.1' })
    registry.clear()
    publish({ version: '0.1.0-beta.1' })
    expect(await market.inspect(NAME)).toMatchObject({ version: '0.1.0-beta.1' })
  })

  test('where none fits, is refused before a download, naming what the newest needs', async () => {
    publish(
      { version: '1.0.0', needs: LATER },
      { version: '2.0.0', needs: `^${major}.${minor + 2}.0` },
    )
    const dir = site()
    const market = marketFor(dir)
    const why = `2.0.0 needs Crombolo ${major}.${minor + 2}.0, and this site runs ${VERSION}.`
    const message = `${NAME} was not installed: ${why}`
    expect(await market.install(NAME, undefined, AGREED)).toEqual({ ok: false, message })
    expect(await market.inspect(NAME)).toEqual({ ok: false, message: `${NAME} ${why}` })
    expect(await installExtension(dir, { name: NAME, registry: registry.url })).toEqual({
      ok: false,
      problems: [message],
    })
    expect(await market.search(undefined)).toEqual([
      expect.objectContaining({
        version: '2.0.0',
        installable: false,
        newer: { version: '2.0.0', needs: `${major}.${minor + 2}.0` },
      }),
    ])
    expect(tarballs()).toEqual([])
  })

  test('that names no CMS is refused as it was, saying so', async () => {
    publish({ version: '1.0.0' }, { version: '1.1.0', needs: null })
    const outcome = await marketFor(site()).install(NAME, undefined, AGREED)
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('declares no peerDependencies["@crombolo/crombolo"]')
  })
})

describe('what is shown is what is installed', () => {
  test('though another version is published once this one was read', async () => {
    publish({ version: '1.0.0' })
    const dir = site()
    registry.onceRead(() => publish({ version: '1.1.0' }))
    const outcome = await marketFor(dir).install(NAME, undefined, AGREED)
    expect(outcome.ok, outcome.message).toBe(true)
    expect(landed(dir)).toBe('1.0.0')
  }, 60_000)

  test('and on a site that follows another, it is that site’s version', async () => {
    publish({ version: '1.0.0' }, { version: '1.1.0' })
    const here = localSite('extension-fit')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    const { db } = await bootstrapDatabase(here.config)
    cleanup.push(() => db.close())
    const lock = {
      install: async ({ version }: { version?: string }) =>
        version === undefined || version === '1.0.0'
          ? { ok: true as const, version: '1.0.0' }
          : { ok: false as const, message: 'Another version is there.' },
      uninstall: async () => ({ ok: true as const }),
    }
    const admin = await localBundleAdmin(
      db,
      { ...here.config, npmRegistry: registry.url },
      { extensionLock: lock },
    )
    expect(await admin.inspect(NAME)).toMatchObject({ ok: true, version: '1.0.0' })
    expect(await admin.inspect(NAME, '1.1.0')).toEqual({
      ok: false,
      message: 'Another version is there.',
    })
  })
})

describe('the other ways in', () => {
  test('a host’s own install takes the newest that fits', async () => {
    publish({ version: '1.0.0' }, { version: '2.0.0', needs: LATER })
    const dir = site()
    const outcome = await installExtension(dir, { name: NAME, registry: registry.url })
    if (!outcome.ok) throw new Error(outcome.problems.join('\n'))
    expect(outcome.line.version).toBe('1.0.0')
  }, 60_000)

  test('the back office offers an update only to a version that fits', async () => {
    publish({ version: '1.0.0' }, { version: '3.0.0', needs: LATER })
    const dir = site()
    const h = await serverFor(dir)
    let searches = 0
    // Each a search of its own, as one is kept for a while.
    const listed = async () =>
      (
        await h.json<{ items: Record<string, unknown>[] }>(
          `${API}/marketplace?q=${'shop '.repeat(++searches)}x`,
        )
      ).items[0]
    expect(await listed()).toMatchObject({ version: '1.0.0', installedVersion: null })
    const signature = await h.json<object>(
      `${API}/signature?name=${encodeURIComponent(NAME)}&version=1.0.0`,
    )
    expect(signature).toMatchObject({ ok: true, version: '1.0.0' })
    const done = await h.post(`${API}/install`, { name: NAME, version: '1.0.0', grant: GRANT })
    expect(done.status, await done.clone().text()).toBe(200)
    expect(await listed()).toMatchObject({
      version: '1.0.0',
      installedVersion: '1.0.0',
      updates: false,
      newer: { version: '3.0.0', needs: `${NEXT} or later` },
    })
    publish({ version: '2.0.0' })
    registry.markLatest('3.0.0')
    expect(await listed()).toMatchObject({ version: '2.0.0', updates: true })
  }, 60_000)

  test('the site’s host is asked for the newest that fits', async () => {
    publish({ version: '1.0.0' }, { version: '2.0.0', needs: LATER })
    const dir = site()
    const host = fakeHost()
    movesFiles(host, registry.url, dir)
    const h = await serverFor(dir, hostConfig(dir, registry.url, host))
    const done = await h.post(`${API}/install`, { name: NAME, grant: GRANT })
    expect(done.status, await done.clone().text()).toBe(200)
    expect(host.asked[0]).toMatchObject({ what: 'install', package: NAME, version: '1.0.0' })
  }, 60_000)
})

async function serverFor(dir: string, config: object = {}): Promise<Harness> {
  const h = await signedInServer({
    config: {
      siteDir: dir,
      componentsDir: join(dir, 'components'),
      npmRegistry: registry.url,
      ...config,
    },
    server: { hostTimes: { pollMs: 20, idleMs: 40, callMs: 200, silentMs: 150 } },
  })
  cleanup.push(async () => {
    await h.server.close().catch(() => {})
    await h.db.close().catch(() => {})
  })
  return h
}
