/**
 * Story 544: an extension's settings travel in a change. Those not declared secret are saved
 * in a workspace's copy of `settings/extensions/<id>.jsonl`, or in Main recorded as the
 * person's edit; secrets stay sealed in Main. A locked site takes secret settings only,
 * which its host sets over bundle-manage's `PUT installed/{name}/settings`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createExtensionRegistry } from '@crombolo/backoffice-host'
import {
  ChangeRepository,
  ExtensionSettingRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  type BundleActor,
  type CromboloConfig,
  createBundleAdmin,
  REMOTE_API_PATH,
  VERSION,
} from '@crombolo/server'
import { SETTINGS_OPERATION, type SettingsScope } from '../packages/server/src/settings-edits.ts'
import { extensionSettingsFile } from '../packages/server/src/settings-files.ts'
import { createWorkspaceScope } from '../packages/server/src/workspaces.ts'
import { toCurrentLayout } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, type Harness, ORIGIN, signedInServer } from './support/harness.ts'

const KEY = 'a-secret-key-that-is-long-enough-to-use-0123'
const EDITED_AT = 'https://edit.example.test/crombolo'
const LOCKED = { contentEditing: 'locked', contentEditedAt: EDITED_AT } as const
const FILE = extensionSettingsFile('acme-crm')
const SETTINGS = {
  region: { label: 'Region', type: 'text' },
  apiKey: { label: 'API key', type: 'text', secret: true },
}

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

/** A site with `@acme/crm` installed, declaring a plain setting and a secret one. */
function site() {
  const parent = join(process.cwd(), 'output')
  mkdirSync(parent, { recursive: true })
  const root = mkdtempSync(join(parent, 'settings-extensions-'))
  dirs.push(root)
  const dir = join(root, 'node_modules', '@acme/crm')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: '@acme/crm',
      version: '1.0.0',
      peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
      crombolo: {
        bundleType: 'extension',
        id: 'acme-crm',
        extensions: [{ type: 'menuItem', alias: 'acme.m', name: 'crm', meta: { label: 'CRM' } }],
        settings: SETTINGS,
      },
    }),
  )
  toCurrentLayout(dir)
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'a-site', dependencies: { '@acme/crm': '^1.0.0' } }),
  )
  return root
}

const REMOTE = {
  enabled: true,
  environment: 'production',
  protected: false,
  approvals: false,
  maxUploadBytes: 1024 ** 2,
  access: 'all',
} as const

async function server(extra: Partial<CromboloConfig> = {}) {
  const root = site()
  const h = await signedInServer({
    config: { siteDir: root, secretKey: KEY, remote: REMOTE, ...extra } as never,
  })
  open.push(h)
  return { h, root }
}

/** The bundle admin on a harness's database, its settings requests run where `scope` says. */
function admin(h: Harness, root: string, extra: Partial<CromboloConfig> = {}) {
  const scope = createWorkspaceScope(h.server.db, { enabled: () => true })
  const settingsScope: SettingsScope = (request, principal) =>
    scope(request, principal as never, { operationId: SETTINGS_OPERATION })
  return createBundleAdmin({
    db: h.server.db,
    config: { ...h.server.config, ...extra } as CromboloConfig,
    marketplace: {
      installed: async () => [{ packageName: '@acme/crm', version: '1.0.0' }],
    } as never,
    extensions: createExtensionRegistry(root, { cache: false }),
    bundleGrants: {} as never,
    extensionLock: null,
    settingsScope,
  })
}

const PERSON = { id: crypto.randomUUID(), name: 'Ada', groupKeys: [] as string[] }
const ACTOR: BundleActor = {
  id: PERSON.id,
  name: PERSON.name,
  email: 'ada@example.com',
  isAdmin: true,
  source: 'request',
}
/** A back-office request in a workspace, by its key, or in Main. */
const from = (workspace?: string) => ({
  request: new Request('https://site.test/x', {
    method: 'POST',
    headers: workspace ? { 'crombolo-workspace': workspace } : {},
  }),
  principal: PERSON,
})
const lines = (text: string | null | undefined) =>
  (text ?? '')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

describe(`an extension's settings saved where the request works (${dialectUnderTest})`, () => {
  test('in a workspace, a plain setting goes in its copy of the file and a secret to Main, sealed', async () => {
    const { h, root } = await server()
    const bundles = admin(h, root)
    const workspace = await new WorkspaceRepository(h.server.db).open({
      name: 'Settings',
      ownerKey: PERSON.id,
    })
    const saved = await bundles.setSettings(
      ACTOR,
      'acme-crm',
      { region: 'eu', apiKey: 's3cret' },
      from(workspace.key),
    )
    expect(saved).toMatchObject({ status: 200, ok: true })

    const stored = await new ExtensionSettingRepository(h.server.db).of('acme-crm')
    expect(stored.region).toBeUndefined()
    expect(stored.apiKey).toMatchObject({ sealed: expect.any(String) })

    const copy = await new WorkspaceFileRepository(h.server.db).held(workspace.id, FILE)
    expect(lines(copy?.text)).toEqual([{ key: 'region', value: 'eu' }])
    expect(copy?.text).not.toContain('s3cret')

    // The workspace reads its own copy; Main does not see it, and a secret is masked in both.
    const settingsIn = async (place?: string) =>
      (await bundles.installed(from(place))).items[0]?.settings ?? []
    const mine = await settingsIn(workspace.key)
    expect(mine.find((s) => s.key === 'region')?.value).toBe('eu')
    expect(mine.find((s) => s.key === 'apiKey')?.value).not.toBe('s3cret')
    expect((await settingsIn()).find((s) => s.key === 'region')?.value).toBeNull()

    // `null` takes one out of the copy.
    await bundles.setSettings(ACTOR, 'acme-crm', { region: null }, from(workspace.key))
    const after = await new WorkspaceFileRepository(h.server.db).held(workspace.id, FILE)
    expect(lines(after?.text)).toEqual([])
  })

  test('in Main, a plain setting is saved as before and recorded as the person’s edit', async () => {
    const { h, root } = await server()
    const bundles = admin(h, root)
    expect(await bundles.setSettings(ACTOR, 'acme-crm', { region: 'us' }, from())).toMatchObject({
      ok: true,
    })
    expect((await new ExtensionSettingRepository(h.server.db).of('acme-crm')).region).toBe('us')
    const changes = new ChangeRepository(h.server.db)
    const mine = (await changes.list()).items.filter((change) => change.madeBy === PERSON.id)
    const items = (await Promise.all(mine.map((change) => changes.itemsOf(change.id)))).flat()
    const item = items.find((candidate) => candidate.path === FILE)
    expect(item?.after).toContain('"us"')
  })

  test('a locked site takes secret settings only, naming where content is edited', async () => {
    const { h, root } = await server()
    const bundles = admin(h, root, LOCKED)
    const refused = await bundles.setSettings(ACTOR, 'acme-crm', { region: 'eu', apiKey: 'x' })
    expect(refused).toMatchObject({ status: 409, ok: false, locked: true })
    expect(refused.message).toContain(EDITED_AT)
    const store = new ExtensionSettingRepository(h.server.db)
    expect(await store.of('acme-crm')).toEqual({})

    expect(await bundles.setSettings(ACTOR, 'acme-crm', { apiKey: 's3cret' })).toMatchObject({
      ok: true,
    })
    expect((await store.of('acme-crm')).apiKey).toMatchObject({ sealed: expect.any(String) })
  })

  test('a setting the config sets is still refused', async () => {
    const { h, root } = await server()
    const bundles = admin(h, root, {
      extensions: { 'acme-crm': { settings: { region: 'fixed' } } },
    } as never)
    expect(await bundles.setSettings(ACTOR, 'acme-crm', { region: 'eu' })).toMatchObject({
      status: 400,
      ok: false,
    })
  })
})

describe(`bundle-manage's PUT installed/{name}/settings (${dialectUnderTest})`, () => {
  const put = (client: Harness, values: Record<string, unknown>) =>
    client.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/installed/@acme%2Fcrm/settings`,
        {
          method: 'PUT',
          headers: { cookie: client.cookie(), 'content-type': 'application/json' },
          body: JSON.stringify({ values }),
        },
      ),
    )

  test('needs "Install code on this site"', async () => {
    const { h } = await server()
    const refused = await put(h, { region: 'eu' })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { code: string }).code).toBe('forbidden-code')
  })

  test('sets any setting on an unlocked site, in Main', async () => {
    const { h } = await server()
    await giveAdminsInstallCode(h)
    const saved = await put(h, { region: 'eu', apiKey: 's3cret' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const stored = await new ExtensionSettingRepository(h.server.db).of('acme-crm')
    expect(stored.region).toBe('eu')
    expect(stored.apiKey).toMatchObject({ sealed: expect.any(String) })
  })

  test('on a locked site sets a secret, and refuses any other setting naming where content is edited', async () => {
    const { h } = await server(LOCKED as never)
    await giveAdminsInstallCode(h)
    const refused = await put(h, { region: 'eu', apiKey: 'x' })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { editedAt?: string }).editedAt).toBe(EDITED_AT)
    const store = new ExtensionSettingRepository(h.server.db)
    expect(await store.of('acme-crm')).toEqual({})

    const saved = await put(h, { apiKey: 's3cret' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect((await store.of('acme-crm')).apiKey).toMatchObject({ sealed: expect.any(String) })
  })

  test('an unknown extension answers 404', async () => {
    const { h } = await server()
    await giveAdminsInstallCode(h)
    const response = await h.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/installed/nothing/settings`,
        {
          method: 'PUT',
          headers: { cookie: h.cookie(), 'content-type': 'application/json' },
          body: JSON.stringify({ values: { region: 'eu' } }),
        },
      ),
    )
    expect(response.status).toBe(404)
  })
})
