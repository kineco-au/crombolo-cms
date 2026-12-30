/**
 * The Marketplace through a site's host (story 824): the checks made before the host is asked, the
 * grant once it is done and what arrived is what was agreed, and a removal that loses nothing
 * until the files are gone. Real servers, with a host that installs as one does, by
 * `installExtension`, from a registry stub.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordExtension } from '@crombolo/backoffice-host'
import { removeExtension, rootOf } from '@crombolo/crombolo/host'
import {
  AuditLog,
  BundleGrantRepository,
  ContentTypeRepository,
  currentSchemaState,
  DocumentRepository,
  ExtensionSettingRepository,
  NodeRepository,
  pauseWrites,
} from '@crombolo/data'
import {
  type CromboloConfig,
  type ExtensionJobView,
  REMOTE_API_PATH,
  type ServerHandle,
  VERSION,
} from '@crombolo/server'
import { type ContentSet, exportBundle, writeBundle, writeBundlePackage } from '@crombolo/transfer'
import { packDirectory } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { type FakeHost, fakeHost } from './support/extension-host.ts'
import {
  BACKOFFICE,
  bootServer,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import {
  changeLanded,
  hostConfig,
  hostSite,
  movesFiles,
  registryStub,
  shopPackage,
} from './support/host-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const registry = registryStub()
let integrity = ''
beforeAll(() => {
  integrity = registry.publish(shopPackage({ version: '1.0.0' }))
  registry.publish(shopPackage({ version: '2.0.0' }))
})
afterAll(() => registry.stop())

const open: Harness[] = []
const servers: ServerHandle[] = []
const dirs: string[] = []
afterEach(async () => {
  while (servers.length > 0)
    await servers
      .pop()
      ?.close()
      .catch(() => {})
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const TIMES = { pollMs: 20, idleMs: 40, callMs: 200, silentMs: 150 }
const API = `${BACKOFFICE}/crombolo/api/extensions`
const GRANT = ['content.read']

async function site(host: FakeHost, config: Partial<CromboloConfig> = {}, moves = true) {
  const dir = hostSite()
  dirs.push(dir)
  if (moves) movesFiles(host, registry.url, dir)
  const h = await signedInServer({
    eachPublished: true,
    config: { ...hostConfig(dir, registry.url, host), ...config },
    server: { hostTimes: TIMES },
  })
  open.push(h)
  return { h, dir, db: h.server.db }
}

type Outcome = {
  ok: boolean
  message: string
  job?: ExtensionJobView
  needsGrant?: boolean
  restartPending?: boolean
}
const send = async (h: Harness, action: string, body: object) => {
  const response = await h.post(`${API}/${action}`, body)
  return { status: response.status, ...((await response.json()) as Outcome) }
}
const install = (h: Harness, body: object = {}) =>
  send(h, 'install', { name: '@acme/shop', version: '1.0.0', grant: GRANT, ...body })
const jobs = async (h: Harness) =>
  (await h.json<{ items: ExtensionJobView[] }>(`${API}/jobs`)).items

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read()
  for (let i = 0; i < 400 && !done(value); i++) {
    await Bun.sleep(25)
    value = await read()
  }
  return value
}
/** The shop's job once it is no longer under way. */
const ended = async (h: Harness) => {
  const [job] = await eventually(
    () => jobs(h),
    ([one]) => one !== undefined && one.state !== 'working',
  )
  return job as ExtensionJobView
}
const about = (h: Harness) => h.call(`${BACKOFFICE}/crombolo/api/bundle/shop/about`)
const grantOf = (h: Harness) => new BundleGrantRepository(h.server.db).get('shop')
const audited = async (h: Harness) =>
  (await new AuditLog(h.server.db).page({}, { limit: 50 })).items
    .filter((entry) => entry.entityType === 'Bundle')
    .map((entry) => [entry.action, entry.entityName, entry.userName, entry.detail])

describe(`installing through a host (${dialectUnderTest})`, () => {
  test('grants what was agreed once the host is done, and starts it', async () => {
    const host = fakeHost()
    let finish = false
    host.stands = () =>
      finish ? { state: 'done' } : { state: 'working', message: 'Copying files to 3 servers' }
    const { h, dir } = await site(host, { secretKey: 'k'.repeat(40) })
    const market = await h.json<{ installs: boolean; installsElsewhere: unknown }>(
      `${API}/marketplace`,
    )
    expect(market).toMatchObject({ installs: true, installsElsewhere: null, jobs: [] })

    // Without the consent the host hears nothing.
    expect(await install(h, { grant: [] })).toMatchObject({ status: 400, needsGrant: true })
    expect(await install(h, { grant: [...GRANT, 'media.read'] })).toMatchObject({ status: 400 })
    expect(host.asked).toEqual([])

    const started = await install(h, { settings: { greeting: 'good day', key: 'hunter2' } })
    expect(started).toMatchObject({
      status: 200,
      ok: true,
      message: 'The host is installing Shop 1.0.0.',
      job: { kind: 'install', id: 'shop', name: 'Shop', version: '1.0.0', state: 'working' },
    })
    expect(host.asked[0]).toMatchObject({
      what: 'install',
      job: started.job?.job,
      id: 'shop',
      package: '@acme/shop',
      version: '1.0.0',
      integrity,
      requestedBy: { name: started.job?.askedBy as string },
    })
    // The files are there already, and nothing is granted for that.
    const [job] = await eventually(
      () => jobs(h),
      ([one]) => one?.message !== null,
    )
    expect(job?.message).toBe('Copying files to 3 servers')
    expect(existsSync(rootOf(dir, 'shop'))).toBe(true)
    expect(await grantOf(h)).toBeUndefined()
    expect((await about(h)).status).toBe(404)
    // Nor can anyone grant it past the job, or start another.
    expect(await send(h, 'grant', { id: 'shop', grant: GRANT })).toMatchObject({
      status: 409,
      message: 'Shop is already being installed.',
    })
    expect(await install(h)).toMatchObject({
      status: 400,
      ok: false,
      message: 'Shop is already being installed.',
    })
    // The secret waits sealed.
    const held = await h.server.db.query<{ agreed: string }>('SELECT agreed FROM extension_job')
    expect(JSON.stringify(held)).not.toContain('hunter2')

    // From here on every file of the site's stays as the host left it; .crombolo/ is Crombolo's own.
    const files = () =>
      [...new Bun.Glob('**/*').scanSync({ cwd: dir, dot: true, onlyFiles: true })]
        .filter((file) => !file.startsWith('.crombolo/') && !file.startsWith('site.sqlite'))
        .sort()
        .map((file) => [file, Bun.hash(readFileSync(join(dir, file))).toString()])
    const left = files()

    finish = true
    expect(await ended(h)).toMatchObject({ state: 'done', message: null })
    expect(files()).toEqual(left)
    expect(await grantOf(h)).toMatchObject({ version: '1.0.0', permissions: GRANT })
    expect(await (await about(h)).json()).toEqual({
      version: '1.0.0',
      settings: { greeting: 'good day', key: 'hunter2' },
    })
    const installed = await h.json<{
      restartPending: unknown
      items: { id: string; on: boolean }[]
    }>(`${API}/installed`)
    expect(installed.items).toEqual([expect.objectContaining({ id: 'shop', on: true })])
    // Nothing of the CMS's own is written in the site for it.
    expect(installed.restartPending).toBeNull()
    expect(host.told()).toEqual(['install'])
    const entries = await audited(h)
    expect(entries.filter(([action]) => action === 'Install')).toEqual([
      [
        'Install',
        '@acme/shop@1.0.0',
        started.job?.askedBy as string,
        expect.stringContaining('carried out by the host'),
      ],
    ])
  }, 90_000)

  test('a refusal and a failure say why, and grant nothing', async () => {
    const host = fakeHost()
    const { h } = await site(host, {}, false)
    host.answers = () => ({ ok: false, reasons: ['Server 2 has no space left.'] })
    expect(await install(h)).toMatchObject({
      status: 400,
      ok: false,
      message: 'Server 2 has no space left.',
      job: { state: 'refused' },
    })
    host.answers = () => ({ ok: true })
    host.stands = () => ({ state: 'failed', reasons: ['<i>Full</i>'] })
    expect((await install(h)).ok).toBe(true)
    expect(await ended(h)).toMatchObject({ state: 'failed', reasons: ['<i>Full</i>'] })
    expect(await grantOf(h)).toBeUndefined()
    // One for each extension is kept, the last.
    expect(await jobs(h)).toHaveLength(1)
  }, 60_000)

  test('what arrived has to be what was agreed to', async () => {
    const host = fakeHost()
    const { h, dir } = await site(host)
    const move = host.does as NonNullable<FakeHost['does']>
    const arriving = async (does: NonNullable<FakeHost['does']>) => {
      host.does = async (request) => {
        removeExtension(dir, 'shop')
        await does(request)
      }
      expect((await install(h)).ok).toBe(true)
      const job = await ended(h)
      expect(job.state).toBe('not-started')
      expect(await grantOf(h)).toBeUndefined()
      expect((await about(h)).status).toBe(404)
      return job.reasons
    }
    const other = registry.publish(shopPackage({ version: '2.0.0' }))
    expect(
      await arriving((request) =>
        move({ ...request, version: '2.0.0', integrity: other } as typeof request),
      ),
    ).toEqual(['2.0.0 arrived in place of 1.0.0.'])

    expect(
      await arriving(async (request) => {
        await move(request)
        changeLanded(dir, (json) => {
          ;(json.crombolo as { permissions: object }).permissions = {
            'content.read': 'Shows pages',
            'media.read': 'Shows pictures',
          }
        })
      }),
    ).toEqual(['What arrived asks for more than was agreed to: media.read.'])

    expect(
      await arriving(async (request) => {
        await move(request)
        recordExtension(dir, 'shop', {
          name: '@acme/shop',
          version: '1.0.0',
          integrity: 'sha512-other',
        })
      }),
    ).toEqual(['What arrived is not the 1.0.0 agreed to.'])
  }, 120_000)

  test('a secret setting with no key to seal it is refused before the host is asked', async () => {
    const host = fakeHost()
    const { h } = await site(host, { secretKey: undefined })
    expect(await install(h, { settings: { key: 'hunter2' } })).toMatchObject({
      status: 400,
      message: 'Keeping a secret setting needs CROMBOLO_SECRET_KEY set on the server.',
    })
    expect(host.asked).toEqual([])
  }, 60_000)

  test('files that never arrive end the job', async () => {
    const host = fakeHost(0.01)
    const { h } = await site(host, {}, false)
    await install(h)
    expect(await ended(h)).toMatchObject({ state: 'failed', reasons: ['1.0.0 did not arrive.'] })
    expect(await grantOf(h)).toBeUndefined()
  }, 60_000)

  test('a signature the site needs is looked for before the host is asked', async () => {
    const host = fakeHost()
    const { h } = await site(host, { bundlePolicy: { signatures: 'required', sources: [] } })
    const refused = await install(h)
    expect(refused).toMatchObject({ status: 400, ok: false })
    expect(refused.job).toBeUndefined()
    expect(host.asked).toEqual([])
    expect(await jobs(h)).toEqual([])
  }, 60_000)

  test('is told and shown to one who may only look, who changes nothing', async () => {
    const host = fakeHost()
    host.stands = () => new Promise(() => {})
    const { h } = await site(host)
    const made = await h.post(`${V1}/user-group`, {
      name: 'Lookers',
      alias: 'lookers',
      sections: ['Umb.Section.Settings'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [],
      permissions: [],
    })
    expect(made.status).toBe(201)
    const looker = await signInAsGroup(h, 'lookers')
    expect((await install(looker)).status).toBe(403)
    expect(host.asked).toEqual([])
    await install(h)
    const seen = await looker.json<{ mayInstall: boolean; items: ExtensionJobView[] }>(
      `${API}/jobs`,
    )
    expect(seen).toMatchObject({ mayInstall: false, items: [{ state: 'working' }] })
    await eventually(
      () => jobs(h),
      ([one]) => one?.silentSince !== null,
    )
    expect((await send(looker, 'give-up', { id: 'shop' })).status).toBe(403)

    // The administrator may, and a done after it grants nothing.
    const gaveUp = await send(h, 'give-up', { id: 'shop' })
    expect(gaveUp).toMatchObject({ status: 200, message: 'Gave up on installing Shop.' })
    host.stands = () => ({ state: 'done' })
    await Bun.sleep(300)
    expect(await jobs(h)).toEqual([
      expect.objectContaining({ state: 'given-up', endedBy: expect.any(String) }),
    ])
    expect(await grantOf(h)).toBeUndefined()
    expect((await audited(h)).map(([action]) => action)).toEqual(['Give up'])
  }, 90_000)
})

describe(`upgrading and removing through a host (${dialectUnderTest})`, () => {
  /** A site with the shop installed and granted. */
  async function withShop(host: FakeHost, config: Partial<CromboloConfig> = {}) {
    const made = await site(host, config)
    await install(made.h, { settings: { greeting: 'good day' } })
    expect((await ended(made.h)).state).toBe('done')
    host.asked.length = 0
    return made
  }

  test('an upgrade is granted, and then the host restarts the site', async () => {
    const host = fakeHost()
    const { h } = await withShop(host)
    let back = false
    let grantedWhenAsked: string | undefined
    const move = host.does as NonNullable<FakeHost['does']>
    host.does = async (request) => {
      if (request.what === 'restart') grantedWhenAsked = (await grantOf(h))?.version
      await move(request)
    }
    host.stands = ({ step }) =>
      step === 'files' || back
        ? { state: 'done' }
        : { state: 'working', message: 'Restarting the site' }
    expect(await install(h, { version: '2.0.0' })).toMatchObject({
      ok: true,
      job: { kind: 'upgrade', version: '2.0.0', from: '1.0.0' },
    })
    expect(host.asked[0]).toMatchObject({ what: 'upgrade', from: '1.0.0', version: '2.0.0' })
    const [job] = await eventually(
      () => jobs(h),
      ([one]) => one?.message === 'Restarting the site',
    )
    expect(job).toMatchObject({ state: 'working', restarting: true })
    expect(grantedWhenAsked).toBe('2.0.0')
    // The one that runs is the old one until then.
    expect(await (await about(h)).json()).toMatchObject({ version: '1.0.0' })
    back = true
    expect((await ended(h)).state).toBe('done')
    expect(host.told()).toEqual(['upgrade', 'restart'])
  }, 120_000)

  test('a removal the host fails loses nothing, and it can be turned on again', async () => {
    const host = fakeHost()
    const { h, dir } = await withShop(host)
    host.does = undefined
    host.stands = () => ({ state: 'failed', reasons: ['Server 2 is not reachable.'] })
    let offWhenAsked: boolean | undefined
    host.answers = async () => {
      offWhenAsked = (await grantOf(h))?.disabledAt != null
      return { ok: true }
    }
    expect(await send(h, 'uninstall', { name: '@acme/shop', dropData: true })).toMatchObject({
      ok: true,
      job: { kind: 'remove' },
    })
    expect(await ended(h)).toMatchObject({
      state: 'failed',
      reasons: ['Server 2 is not reachable.'],
    })
    expect(offWhenAsked).toBe(true)
    expect(host.asked[0]).toMatchObject({ what: 'remove', version: '1.0.0', dropData: true })
    expect(await grantOf(h)).toMatchObject({ permissions: GRANT, recorded: true })
    expect(await new ExtensionSettingRepository(h.server.db).of('shop')).toEqual({
      greeting: 'good day',
    })
    expect(existsSync(rootOf(dir, 'shop'))).toBe(true)

    expect(await send(h, 'enable', { id: 'shop' })).toMatchObject({ status: 200, on: true })
    expect(await (await about(h)).json()).toMatchObject({ version: '1.0.0' })
    // What ended is no longer worth saying.
    expect(await jobs(h)).toEqual([])
    expect((await audited(h)).map(([action]) => action)).not.toContain('Uninstall')
  }, 120_000)

  test('a removal takes the rest out once the files are gone', async () => {
    const host = fakeHost()
    const { h, dir } = await withShop(host)
    expect((await send(h, 'uninstall', { name: '@acme/shop', dropData: true })).ok).toBe(true)
    expect(await ended(h)).toMatchObject({
      state: 'done',
      message: 'Shop was removed. Its data was deleted.',
    })
    expect(await grantOf(h)).toBeUndefined()
    expect(await new ExtensionSettingRepository(h.server.db).of('shop')).toEqual({})
    expect(existsSync(join(dir, '.crombolo', 'extensions', 'shop'))).toBe(false)
    expect((await about(h)).status).toBe(404)
    const entries = await audited(h)
    expect(entries.map(([action]) => action)).toEqual(
      expect.arrayContaining(['Install', 'Disable', 'Uninstall']),
    )
    expect(entries.find(([action]) => action === 'Uninstall')?.[3]).toBe(
      'removed with its data, carried out by the host',
    )
  }, 120_000)

  test('one of screens alone is turned off for a removal, and on again after it fails', async () => {
    const own = registryStub()
    try {
      own.publish(shopPackage({ version: '1.0.0', screens: true, permissions: {} }))
      const host = fakeHost()
      const { h, dir } = await site(host, { npmRegistry: own.url }, false)
      movesFiles(host, own.url, dir)
      expect((await install(h, { grant: [] })).ok).toBe(true)
      expect((await ended(h)).state).toBe('done')
      host.answers = () => ({ ok: false, reasons: ['Not now.'] })
      expect(await send(h, 'uninstall', { name: '@acme/shop' })).toMatchObject({
        status: 400,
        message: 'Not now.',
      })
      expect((await grantOf(h))?.disabledAt).toBeInstanceOf(Date)
      expect(await send(h, 'enable', { id: 'shop' })).toMatchObject({ status: 200, on: true })
    } finally {
      own.stop()
    }
  }, 90_000)

  test('a removal given up on takes nothing more, though the files go later', async () => {
    const host = fakeHost()
    const { h, dir } = await withShop(host)
    host.does = undefined
    host.stands = () => {
      throw new Error('down')
    }
    await send(h, 'uninstall', { name: '@acme/shop', dropData: true })
    await eventually(
      () => jobs(h),
      ([one]) => one?.silentSince !== null,
    )
    expect((await send(h, 'give-up', { id: 'shop' })).status).toBe(200)
    removeExtension(dir, 'shop')
    host.stands = () => ({ state: 'done' })
    await Bun.sleep(300)
    expect((await grantOf(h))?.permissions).toEqual(GRANT)
    expect((await jobs(h))[0]?.state).toBe('given-up')
  }, 120_000)
})

describe(`content that comes with an extension (${dialectUnderTest})`, () => {
  const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { blurb: { type: textstring, name: 'Blurb' } },
})
`
  const GUIDE = '5a0b6f3e-4c1d-4e2a-9b7c-0d1e2f3a4b01'
  const typed = (root: string): Partial<CromboloConfig> => {
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/contentPage.type.ts': PAGE,
    })
    return {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      ...(dialectUnderTest === 'postgres' ? { pgDump: 'true' } : {}),
    }
  }
  const documents = async (h: Harness) => {
    const state = await currentSchemaState(h.server.db)
    return new DocumentRepository(h.server.db, {
      nodeState: { version: state.version, revision: state.revision },
    })
  }

  const page = async (h: Harness, key: string, name: string) =>
    (await documents(h)).createAndPublish(
      {
        key,
        contentTypeKey: (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
          ?.key as string,
        componentKey: null,
        parentKey: null,
        values: [{ alias: 'blurb', culture: null, segment: null, value: 'How to' }],
        variants: [{ culture: null, segment: null, name }],
      },
      null,
    )

  /** The shop with one page, exported from a site with the same types. */
  async function withPage() {
    const root = hostSite()
    dirs.push(root)
    const source = await signedInServer({
      eachPublished: true,
      config: { siteDir: root, sqliteFile: join(root, 'source.sqlite'), ...typed(root) },
    })
    const { db } = source.server
    await page(source, GUIDE, 'Guide')
    const node = await new NodeRepository(db).byKey(GUIDE)
    const { set } = await exportBundle(db, {
      roots: node ? [node] : [],
      asGiven: [GUIDE],
      descendants: true,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    await source.db.close()
    const dir = mkdtempSync(join(root, 'package-'))
    for (const file of writeBundlePackage(writeBundle(set as ContentSet), {
      name: '@acme/shop',
      version: '1.0.0',
      id: 'shop',
      label: 'Shop',
      peerRange: `^${VERSION}`,
      bundleType: 'extension',
      root: { path: '/shop', type: 'contentPage' },
    })) {
      mkdirSync(join(dir, file.path, '..'), { recursive: true })
      writeFileSync(join(dir, file.path), file.bytes ?? (file.text as string))
    }
    const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    json.peerDependenciesMeta = { '@crombolo/crombolo': { optional: true } }
    writeFileSync(join(dir, 'package.json'), JSON.stringify(json))
    return { json, tarball: packDirectory(dir) }
  }

  /** A site with the shop installed, its page added. */
  async function withGuide(host: FakeHost, own: ReturnType<typeof registryStub>) {
    own.publish(await withPage())
    const dir = hostSite()
    dirs.push(dir)
    movesFiles(host, own.url, dir)
    const h = await signedInServer({
      eachPublished: true,
      config: { ...hostConfig(dir, own.url, host), ...typed(dir) },
      server: { hostTimes: TIMES },
    })
    open.push(h)
    // What the shop's root goes under.
    await page(h, crypto.randomUUID(), 'Home')
    const guide = async () => (await documents(h)).byKey(GUIDE)
    const started = await install(h, { grant: [] })
    expect(started.ok, started.message).toBe(true)
    expect(await ended(h)).toMatchObject({ state: 'done', message: null })
    expect((await guide())?.isTrashed).toBe(false)
    host.asked.length = 0
    const edit = async () => {
      const saved = await h.put(`${V1}/document/${GUIDE}`, {
        values: [{ alias: 'blurb', culture: null, segment: null, value: 'Mine now' }],
        variants: [{ culture: null, segment: null, name: 'Guide' }],
        template: null,
      })
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    return { h, guide, edit }
  }
  const removing = { name: '@acme/shop', dropContent: true }

  test('is not added where editing is paused part way, and why is said (story 860)', async () => {
    const own = registryStub()
    const host = fakeHost()
    try {
      own.publish(await withPage())
      const dir = hostSite()
      dirs.push(dir)
      movesFiles(host, own.url, dir)
      const h = await signedInServer({
        eachPublished: true,
        config: { ...hostConfig(dir, own.url, host), ...typed(dir) },
        server: { hostTimes: TIMES },
      })
      open.push(h)
      await page(h, crypto.randomUUID(), 'Home')
      // A job waits out a pause the server knows of, so this one comes once the job is under way.
      host.stands = async () => {
        await pauseWrites(h.server.db, { reason: 'a restore' })
        return { state: 'done' }
      }
      const started = await install(h, { grant: [] })
      expect(started.ok, started.message).toBe(true)
      expect(await ended(h)).toMatchObject({
        state: 'done',
        message: expect.stringContaining(
          'Its content was not applied: Editing is paused, so nothing was changed: a restore',
        ),
      })
      expect(await (await documents(h)).byKey(GUIDE)).toBeUndefined()
    } finally {
      own.stop()
    }
  }, 120_000)

  test('is added after the grant, and put back once the files are gone', async () => {
    const own = registryStub()
    try {
      const { h, guide } = await withGuide(fakeHost(), own)
      expect((await send(h, 'uninstall', removing)).ok).toBe(true)
      expect(await ended(h)).toMatchObject({
        state: 'done',
        message: expect.stringMatching(/^Shop was removed\. Its data was kept\./),
      })
      const after = await guide()
      expect(after === undefined || after.isTrashed).toBe(true)
    } finally {
      own.stop()
    }
  }, 120_000)

  test('that cannot be put back stops the removal before the host is asked', async () => {
    const own = registryStub()
    try {
      const host = fakeHost()
      const { h, edit } = await withGuide(host, own)
      await edit()
      const refused = await send(h, 'uninstall', removing)
      expect(refused).toMatchObject({ status: 400, ok: false })
      expect(refused.message).toContain('content could not be put back, so it was not removed')
      expect(host.asked).toEqual([])
      expect((await grantOf(h))?.disabledAt).toBeNull()
    } finally {
      own.stop()
    }
  }, 120_000)

  test('that can no longer be put back once the files are gone is said, and stays', async () => {
    const own = registryStub()
    try {
      const host = fakeHost()
      const { h, edit, guide } = await withGuide(host, own)
      host.stands = () => ({ state: 'working' })
      expect((await send(h, 'uninstall', removing)).ok).toBe(true)
      await edit()
      host.stands = () => ({ state: 'done' })
      const job = await ended(h)
      expect(job.state).toBe('done')
      expect(job.message).toContain(
        'Shop was removed. Its data was kept. Its content could not be put back',
      )
      // It goes with the shop's root, edits and all.
      expect(job.message).toContain('in the recycle bin')
      expect((await guide())?.isTrashed).toBe(true)
    } finally {
      own.stop()
    }
  }, 120_000)
})

describe(`the remote and a host (${dialectUnderTest})`, () => {
  const remote = (access: 'read' | 'all') => ({
    remote: {
      enabled: true,
      access,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 1024 ** 2,
    },
  })
  const api = async (client: Harness, path: string, init: RequestInit = {}) => {
    const response = await client.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: client.cookie(), 'content-type': 'application/json' },
      }),
    )
    return {
      status: response.status,
      body: (await response.json().catch(() => ({}))) as Record<string, unknown>,
    }
  }
  async function deployer(h: Harness, alias: string, installCode: boolean) {
    const made = await h.post(`${V1}/user-group`, {
      name: alias,
      alias,
      sections: ['Umb.Section.Content'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [
        'Crombolo.Remote.Pull',
        'Crombolo.Remote.Push',
        'Crombolo.Remote.ApplyTypes',
        ...(installCode ? ['Crombolo.Remote.InstallCode'] : []),
      ],
      permissions: [],
    })
    expect(made.status).toBe(201)
    return signInAsGroup(h, alias)
  }
  const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body) })
  const wanted = { name: '@acme/shop', version: '1.0.0', grant: GRANT }

  test('needs the same right, consent and level as without one, for each way in', async () => {
    const host = fakeHost()
    host.stands = () => new Promise(() => {})
    const { h } = await site(host, remote('all') as never)
    const without = await deployer(h, 'deployers', false)
    const ways: [string, RequestInit][] = [
      ['installed', post(wanted)],
      ['installed/@acme%2Fshop', { method: 'DELETE' }],
      ['installed/@acme%2Fshop?dropData=true', { method: 'DELETE' }],
      ['extension-jobs/shop/give-up', post({})],
    ]
    for (const client of [h, without])
      for (const [path, init] of ways)
        expect((await api(client, path, init)).body.code, path).toBe('forbidden-code')
    const allowed = await deployer(h, 'installers', true)
    expect((await api(allowed, 'installed', post({ ...wanted, grant: [] }))).body).toMatchObject({
      code: 'grant-mismatch',
      items: ['not granted: content.read'],
    })
    expect(host.asked).toEqual([])
    expect(await jobs(h)).toEqual([])

    const started = await api(allowed, 'installed', post(wanted))
    expect(started).toMatchObject({ status: 200, body: { ok: true, job: { state: 'working' } } })
    // The files are there; a grant beside the job is no way round what the host says.
    await eventually(
      () => jobs(h),
      ([one]) => one?.silentSince !== null,
    )
    for (const [path, init] of [
      ['installed/shop/grant', post({ grant: GRANT })],
      ['installed/shop/enable', post({})],
      ['installed/@acme%2Fshop/grant', post({ grant: GRANT })],
    ] as [string, RequestInit][])
      expect((await api(allowed, path, init)).status, path).toBeOneOf([403, 409])
    expect(await grantOf(h)).toBeUndefined()

    const listed = await api(without, 'extension-jobs')
    expect(listed.body.items).toEqual([expect.objectContaining({ id: 'shop', state: 'working' })])
    expect((await api(without, 'extension-jobs/shop/give-up', post({}))).status).toBe(403)
    expect((await api(allowed, 'extension-jobs/shop/give-up', post({}))).status).toBe(200)
    expect((await api(allowed, 'extension-jobs/shop/give-up', post({}))).status).toBe(404)

    host.answers = () => ({ ok: false, reasons: ['Not on a Friday.'] })
    expect(await api(allowed, 'installed', post(wanted))).toMatchObject({
      status: 409,
      body: {
        code: 'host-refused',
        title: 'The host refused Shop',
        items: ['Not on a Friday.'],
      },
    })
  }, 120_000)

  test('one that only reads lists the jobs, and starts or ends none', async () => {
    const host = fakeHost()
    const { h } = await site(host, remote('read') as never)
    expect((await api(h, 'extension-jobs')).body).toEqual({ items: [] })
    for (const [path, init] of [
      ['installed', post(wanted)],
      ['extension-jobs/shop/give-up', post({})],
    ] as [string, RequestInit][])
      expect((await api(h, path, init)).body.code).toBe('access-level')
    const discovery = (await (
      await h.server.fetch(new Request(`${ORIGIN}/.well-known/crombolo-remote`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('extension-jobs')
  }, 60_000)
})

describe(`two servers with a host (${dialectUnderTest})`, () => {
  test('both show the job, one grant is made, and the one the files reach late starts it then', async () => {
    const host = fakeHost()
    let finish = false
    host.stands = () => (finish ? { state: 'done' } : { state: 'working' })
    const { h, dir } = await site(host, { nodeId: 'node-a' })
    const late = hostSite()
    dirs.push(late)
    const b = await bootServer({
      eachPublished: true,
      keepDatabase: true,
      config: {
        ...hostConfig(late, registry.url, host),
        sqliteFile: join(dir, 'site.sqlite'),
        nodeId: 'node-b',
        componentsCacheDir: join(late, '.crombolo-b'),
      },
      server: { hostTimes: TIMES },
    })
    servers.push(b)
    const onB = async (path: string) => {
      const response = await b.fetch(
        new Request(`${ORIGIN}${path}`, { headers: { cookie: h.cookie() } }),
      )
      return { status: response.status, body: await response.json().catch(() => undefined) }
    }
    const asked = await install(h)
    expect((await onB(`${API}/jobs`)).body).toMatchObject({
      items: [{ job: asked.job?.job, state: 'working' }],
    })
    finish = true
    expect((await ended(h)).state).toBe('done')
    expect((await about(h)).status).toBe(200)
    expect((await onB(`${BACKOFFICE}/crombolo/api/bundle/shop/about`)).status).toBe(404)
    expect(host.told()).toEqual(['install'])
    expect((await audited(h)).filter(([action]) => action === 'Install')).toHaveLength(1)

    const files = fakeHost()
    movesFiles(files, registry.url, late)
    await files.does?.(host.asked[0] as never)
    const there = await eventually(
      () => onB(`${BACKOFFICE}/crombolo/api/bundle/shop/about`),
      ({ status }) => status === 200,
    )
    expect(there.body).toMatchObject({ version: '1.0.0' })
  }, 120_000)
})

describe(`a site without a host (${dialectUnderTest})`, () => {
  test('says where installs happen, as before', async () => {
    const { h } = await site(fakeHost(), { installsThrough: undefined })
    expect(await h.json<object>(`${API}/marketplace`)).toMatchObject({
      installs: false,
      installsElsewhere: { message: 'Somewhere else.' },
    })
    expect(await install(h)).toMatchObject({ status: 400, message: 'Somewhere else.' })
    expect(await jobs(h)).toEqual([])
  }, 60_000)

  test('refuses a removal before anything of it goes', async () => {
    const host = fakeHost()
    const { h, dir } = await site(host, { installsThrough: undefined })
    const asked = { what: 'install', id: 'shop', package: '@acme/shop', version: '1.0.0' }
    await host.does?.({ ...asked, integrity } as never)
    const granted = await eventually(
      () => send(h, 'grant', { id: 'shop', grant: GRANT }),
      ({ status }) => status === 200,
    )
    expect(granted.status, granted.message).toBe(200)
    await new ExtensionSettingRepository(h.server.db).set('shop', 'greeting', 'good day', null)
    const body = { name: '@acme/shop', dropData: true, dropContent: true }
    expect(await send(h, 'uninstall', body)).toMatchObject({
      status: 400,
      message: 'Somewhere else.',
    })
    expect(await grantOf(h)).toMatchObject({ permissions: GRANT, disabledAt: null })
    expect(await new ExtensionSettingRepository(h.server.db).of('shop')).toEqual({
      greeting: 'good day',
    })
    expect((await about(h)).status).toBe(200)
    expect(existsSync(rootOf(dir, 'shop'))).toBe(true)
  }, 60_000)
})
