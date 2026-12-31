/**
 * `extension list`, `enable`, `disable`, `grant`, `settings`, `uninstall` and
 * `upgrade` in a site folder: what each changes on the site, what it says, and
 * how it refuses bad input or an extension that is not installed.
 */

import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packageInRoot, prepareRoot, readRecord, recordExtension } from '@crombolo/backoffice-host'
import { AuditLog, ExtensionSettingRepository } from '@crombolo/data'
import { bootstrapDatabase, VERSION } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { integrityOf, packDirectory } from './support/bundles.ts'
import { type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { cliLive, commandBesideLive } from './support/published.ts'

// Each test runs the CLI in a process of its own, which on a CI runner can take seconds.
setDefaultTimeout(60_000)

const NAME = '@acme/crm'
const ID = 'crm'
const [major, minor] = VERSION.split('.').map(Number) as [number, number]
const NEXT = `${major}.${minor + 1}.0`
const LATER = `>=${NEXT}`

const manifest = (version: string, permissions: Record<string, string>, needs = `^${VERSION}`) => ({
  name: NAME,
  version,
  exports: './src/server/index.js',
  peerDependencies: { '@crombolo/crombolo': needs },
  peerDependenciesMeta: { '@crombolo/crombolo': { optional: true } },
  crombolo: {
    bundleType: 'extension',
    id: ID,
    name: 'CRM',
    server: ID,
    schemaVersion: 6,
    permissions,
    settings: {
      greeting: { label: 'Greeting', type: 'text', default: 'hello' },
      limit: { label: 'Limit', type: 'number', default: 10 },
      region: { label: 'Region', type: 'text', default: 'us' },
    },
  },
})

const INDEX = `export function ${ID}() {\n  return { id: '${ID}', section: 'settings', capabilities: ['api'], routes: [] }\n}\n`
const ASKS = { 'content.read': 'Links each contact to the page they came from' }

/** Writes a package's files into a directory. */
function writePackage(dir: string, json: object) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(json))
  mkdirSync(join(dir, 'src', 'server'), { recursive: true })
  writeFileSync(join(dir, 'src', 'server', 'index.js'), INDEX)
}

/** The extension in its own root, with its record line, as `extension install` leaves it. */
function installed(site: LocalSite, version = '1.0.0') {
  prepareRoot(site.dir, ID)
  recordExtension(site.dir, ID, { name: NAME, version })
  writePackage(packageInRoot(site.dir, ID, NAME), manifest(version, ASKS))
}

/** Versions a stub registry serves, by version. */
const published = new Map<string, { json: object; tarball: Uint8Array<ArrayBuffer> }>()
/** Runs once, after the extension has been read: someone publishing just then. */
let afterRead: (() => void) | undefined
const registry = Bun.serve({
  port: 0,
  fetch(request) {
    const url = new URL(request.url)
    const version = url.pathname.match(/-(\d+\.\d+\.\d+)\.tgz$/)?.[1]
    if (version) {
      const entry = published.get(version)
      return entry ? new Response(entry.tarball) : new Response('Not Found', { status: 404 })
    }
    if (decodeURIComponent(url.pathname.slice(1)) !== NAME)
      return new Response('Not Found', { status: 404 })
    const latest = [...published.keys()].sort(Bun.semver.order).at(-1) as string
    const answer = Response.json({
      name: NAME,
      'dist-tags': { latest },
      versions: Object.fromEntries(
        [...published].map(([v, entry]) => [
          v,
          {
            ...entry.json,
            dist: {
              tarball: `${url.origin}/-/acme-crm-${v}.tgz`,
              integrity: integrityOf(entry.tarball),
            },
          },
        ]),
      ),
    })
    afterRead?.()
    afterRead = undefined
    return answer
  },
})
const REGISTRY = `http://localhost:${registry.port}`
afterAll(() => registry.stop(true))

function publish(version: string, permissions: Record<string, string>, needs?: string) {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'extension-cli-pack-'))
  try {
    const json = manifest(version, permissions, needs)
    writePackage(dir, json)
    published.set(version, { json, tarball: packDirectory(dir) })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

let here: LocalSite
const run = (...args: string[]) => cliLive(here, args)
/** The CLI run without blocking, so the registry in this process can answer it. */
async function runAsync(...args: string[]) {
  return commandBesideLive(args, {
    cwd: here.dir,
    env: here.env({ CROMBOLO_NPM_REGISTRY: REGISTRY }),
  })
}
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
  return done
}
const json = <T = Record<string, unknown>>(...args: string[]): T =>
  JSON.parse(ok(...args, '-o', 'json').out) as T

interface Item {
  packageName: string
  version: string
  on: boolean
  granted?: { by: string | null }
  disabledBy?: string
  settings?: Array<{ key: string; value: unknown; locked: boolean }>
}

const auditActions = () =>
  withSiteDb(here, async (db) =>
    (await new AuditLog(db).page({}, { limit: 50 })).items
      .filter((entry) => entry.entityType === 'Bundle')
      .map((entry) => entry.action),
  )

beforeEach(async () => {
  here = localSite('extension-cli')
  await (await bootstrapDatabase(here.config)).db.close()
}, 60_000)
afterEach(() => rmSync(here.dir, { recursive: true, force: true }))

describe('extension list', () => {
  test('says when nothing is installed', () => {
    expect(ok('extension', 'list').out).toContain('No bundles are installed.')
    expect(json<{ items: unknown[] }>('extension', 'list').items).toEqual([])
  }, 60_000)

  test('names an installed extension with its version, off until it is granted', () => {
    installed(here)
    expect(ok('extension', 'list').out).toContain(`  ${NAME}@1.0.0  server off`)
    const listed = json<{ items: Item[]; restartPending: unknown }>('extension', 'list')
    expect(listed.items).toHaveLength(1)
    expect(listed.items[0]).toMatchObject({ packageName: NAME, version: '1.0.0', on: false })
    expect(listed.items[0]?.granted).toBeUndefined()
  }, 60_000)
})

describe('extension grant', () => {
  test('grants what it asks for, turning it on, and the list says who granted what', async () => {
    installed(here)
    const granted = ok('extension', 'grant', NAME, '--grant', 'content.read')
    expect(granted.out).toContain('CRM is granted what it asks for.')
    const listed = ok('extension', 'list').out
    expect(listed).toContain(`  ${NAME}@1.0.0  server on`)
    expect(listed).toMatch(/granted content\.read by .+ on \d{4}-\d{2}-\d{2}/)
    expect(await auditActions()).toContain('Grant')
  }, 60_000)

  test('answers with its name and that it is on, named by its bundle id', () => {
    installed(here)
    expect(json<object>('extension', 'grant', ID, '--grant', 'content.read')).toEqual({
      name: ID,
      on: true,
      remote: null,
    })
  }, 60_000)

  test('refuses a grant that leaves out what it asks for, or names more, and grants nothing', () => {
    installed(here)
    const short = run('extension', 'grant', NAME)
    expect(short.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(short.err).toContain('Not granted: content.read.')
    const more = run(
      'extension',
      'grant',
      NAME,
      '--grant',
      'content.read',
      '--grant',
      'members.read',
    )
    expect(more.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(more.err).toContain('Not asked for: members.read.')
    expect(json<{ items: Item[] }>('extension', 'list').items[0]?.granted).toBeUndefined()
  }, 60_000)

  test('refuses an extension that is not installed', () => {
    const missing = run('extension', 'grant', '@acme/none', '--grant', 'content.read')
    expect(missing.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(missing.err).toContain('No installed extension is called "@acme/none".')
  }, 60_000)

  test('refuses a --delegate-to that is not a user key', () => {
    installed(here)
    const bad = run('extension', 'grant', NAME, '--grant', 'content.read', '--delegate-to', 'ada')
    expect(bad.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(bad.err).toContain(`--delegate-to is a user's key, not "ada".`)
  }, 60_000)
})

describe('extension disable and enable', () => {
  test('turn a granted extension off and back on, and the list follows', async () => {
    installed(here)
    ok('extension', 'grant', NAME, '--grant', 'content.read')
    const off = ok('extension', 'disable', NAME)
    expect(off.out).toContain('CRM is turned off until it is enabled again.')
    expect(ok('extension', 'list').out).toMatch(/server off \(by .+\)/)
    expect(json<{ items: Item[] }>('extension', 'list').items[0]?.on).toBe(false)

    expect(json<object>('extension', 'enable', ID)).toEqual({ name: ID, on: true, remote: null })
    expect(ok('extension', 'list').out).toContain(`  ${NAME}@1.0.0  server on`)
    expect(await auditActions()).toEqual(expect.arrayContaining(['Disable', 'Enable']))
  }, 60_000)

  test('disable answers that it is off', () => {
    installed(here)
    ok('extension', 'grant', NAME, '--grant', 'content.read')
    expect(json<object>('extension', 'disable', NAME)).toEqual({
      name: NAME,
      on: false,
      remote: null,
      forms: [],
    })
  }, 60_000)

  test('refuse an extension that is not installed, as not found', () => {
    for (const verb of ['enable', 'disable']) {
      const missing = run('extension', verb, '@acme/none')
      expect(missing.code, verb).toBe(ERROR_KINDS.not_found.exitCode)
      expect(missing.err).toContain('No installed extension with a server half is called')
    }
  }, 60_000)
})

describe('extension settings', () => {
  test('lists each setting with its value and label', () => {
    installed(here)
    const lines = ok('extension', 'settings', NAME).out
    expect(lines).toContain('  greeting         "hello"  Greeting')
    expect(lines).toContain('  limit            10  Limit')
  }, 60_000)

  test('sets a text and a number, typed as each setting holds it, and takes one back with key=', async () => {
    installed(here)
    const saved = ok('extension', 'settings', NAME, 'greeting=hi there', 'limit=25')
    expect(saved.out).toContain("CRM's settings are saved.\n")
    expect(saved.out).not.toContain('restart')
    expect(json<{ restartPending: unknown }>('extension', 'list').restartPending).toBeNull()
    const after = json<{ settings: Array<{ key: string; value: unknown }> }>(
      'extension',
      'settings',
      ID,
    ).settings
    expect(after.find((s) => s.key === 'greeting')?.value).toBe('hi there')
    expect(after.find((s) => s.key === 'limit')?.value).toBe(25)

    ok('extension', 'settings', NAME, 'greeting=')
    const reset = json<{ settings: Array<{ key: string; value: unknown }> }>(
      'extension',
      'settings',
      NAME,
    ).settings
    expect(reset.find((s) => s.key === 'greeting')?.value).toBe('hello')
    expect(await auditActions()).toContain('Settings')
  }, 60_000)

  test('a setting the config sets is shown locked, and is refused', async () => {
    installed(here)
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `export default { extensions: { ${ID}: { settings: { region: 'eu' } } } }\n`,
    )
    expect(ok('extension', 'settings', NAME).out).toContain('"eu"  (set in the config)  Region')
    const refused = run('extension', 'settings', NAME, 'region=ap')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain("Region is set in the site's config")
  }, 60_000)

  test('refuses a pair that is not key=value, a key it does not have, and a number that is not one', async () => {
    installed(here)
    const bare = run('extension', 'settings', NAME, 'greeting')
    expect(bare.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(bare.err).toContain('"greeting" is not key=value.')
    const unknown = run('extension', 'settings', NAME, 'colour=red')
    expect(unknown.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(unknown.err).toContain('It has no setting "colour".')
    const nan = run('extension', 'settings', NAME, 'limit=lots')
    expect(nan.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(nan.err).toContain('Limit is a number')
    expect(await withSiteDb(here, (db) => new ExtensionSettingRepository(db).of(ID))).toEqual({})
  }, 60_000)

  test('refuses an extension that is not installed', () => {
    const missing = run('extension', 'settings', '@acme/none')
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(missing.err).toContain('No installed extension is called "@acme/none".')
  }, 60_000)
})

describe('extension uninstall', () => {
  test('asks first, and off a terminal removes nothing without --yes', () => {
    installed(here)
    const asked = run('extension', 'uninstall', NAME)
    expect(asked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(asked.out).toContain('removes  its grant, settings, root and build')
    expect(asked.out).toContain('keeps    its data')
    expect(asked.err).toContain('--yes')
    expect(readRecord(here.dir)[ID]).toBeDefined()
  }, 60_000)

  test('removes its root, its record line, its grant and its settings, keeping its data', async () => {
    installed(here)
    ok('extension', 'grant', NAME, '--grant', 'content.read')
    ok('extension', 'settings', NAME, 'greeting=hi')
    const data = join(here.dir, '.crombolo', 'extensions', ID, 'data')
    mkdirSync(data, { recursive: true })
    const removed = json('extension', 'uninstall', NAME, '--no-verify')
    expect(removed).toEqual({
      name: NAME,
      restartPending: true,
      dataKept: true,
      forms: [],
      remote: null,
    })
    expect(readRecord(here.dir)[ID]).toBeUndefined()
    expect(existsSync(join(here.dir, 'extensions', ID))).toBe(false)
    expect(existsSync(data)).toBe(true)
    expect(await withSiteDb(here, (db) => new ExtensionSettingRepository(db).of(ID))).toEqual({})
    expect(ok('extension', 'list').out).toContain('No bundles are installed.')
    expect(await auditActions()).toContain('Uninstall')
  }, 60_000)

  test('with --drop-data deletes its data folder too, and says it is not live until a restart', () => {
    installed(here)
    const data = join(here.dir, '.crombolo', 'extensions', ID, 'data')
    mkdirSync(data, { recursive: true })
    const removed = ok('extension', 'uninstall', NAME, '--drop-data', '--no-verify')
    expect(removed.out).toContain(
      'removes  its grant, settings, root and build, its data, with no backup',
    )
    expect(removed.out).not.toContain('keeps    its data')
    expect(removed.out).toContain('Not live until `crombolo restart`.')
    expect(existsSync(join(here.dir, '.crombolo', 'extensions', ID))).toBe(false)
  }, 60_000)
})

describe('extension install', () => {
  test('takes the newest this CMS can run, the one it read, and says what needs a later one', async () => {
    published.clear()
    publish('1.0.0', ASKS)
    publish('2.0.0', { ...ASKS, 'members.read': 'Matches contacts to members' }, LATER)
    const grant = ['--grant', 'content.read']
    const would = await runAsync('extension', 'install', NAME, ...grant, '--dry-run')
    expect(would.code, would.err).toBe(0)
    expect(would.out).toContain(`would install ${NAME}@1.0.0`)
    expect(would.out).toContain(`2.0.0 needs Crombolo ${NEXT} or later.`)
    expect(readRecord(here.dir)[ID]).toBeUndefined()

    afterRead = () => publish('1.1.0', ASKS)
    const done = await runAsync('extension', 'install', NAME, ...grant, '-o', 'json')
    expect(done.code, done.err).toBe(0)
    expect(JSON.parse(done.out)).toMatchObject({ version: '1.0.0' })
    expect(readRecord(here.dir)[ID]?.version).toBe('1.0.0')

    const exact = await runAsync('extension', 'install', `${NAME}@2.0.0`, ...grant)
    expect(exact.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(exact.err).toContain(`2.0.0 needs Crombolo ${NEXT} or later, and this site runs`)
  }, 120_000)
})

describe('what an install says it waits for (story 876)', () => {
  test('a restart, and to be enabled again where it is turned off; nothing of screens', async () => {
    published.clear()
    publish('1.0.0', ASKS)
    const done = await runAsync('extension', 'install', NAME, '--grant', 'content.read')
    expect(done.code, done.err).toBe(0)
    expect(done.out).toContain('It takes effect when the site restarts.')
    expect(done.out).toContain('Not live until `crombolo restart`.')
    for (const stale of ['turn it on', 'browser', 'turned off'])
      expect(done.out).not.toContain(stale)

    ok('extension', 'disable', NAME)
    publish('1.1.0', ASKS)
    const upgraded = await runAsync('extension', 'upgrade', NAME, '--yes')
    expect(upgraded.code, upgraded.err).toBe(0)
    expect(upgraded.out).toContain('CRM is turned off until it is enabled again.')
  }, 120_000)
})

describe('extension upgrade', () => {
  test('installs the newer version, keeping what the installed one was granted', async () => {
    published.clear()
    installed(here)
    ok('extension', 'grant', NAME, '--grant', 'content.read')
    publish('1.0.0', ASKS)
    publish('1.1.0', ASKS)
    const upgraded = await runAsync('extension', 'upgrade', NAME, '--yes', '-o', 'json')
    expect(upgraded.code, upgraded.err).toBe(0)
    expect(JSON.parse(upgraded.out)).toMatchObject({
      name: NAME,
      version: '1.1.0',
      replaces: 0,
      restartPending: true,
      remote: null,
    })
    expect(readRecord(here.dir)[ID]?.version).toBe('1.1.0')
    const item = json<{ items: Item[] }>('extension', 'list').items[0]
    expect(item).toMatchObject({ version: '1.1.0', on: true })
    expect(item?.granted).toBeDefined()
  }, 120_000)

  test('refuses a newer version that asks for more than was granted, leaving the installed one', async () => {
    published.clear()
    installed(here)
    ok('extension', 'grant', NAME, '--grant', 'content.read')
    publish('1.0.0', ASKS)
    publish('2.0.0', { ...ASKS, 'members.read': 'Matches contacts to members' })
    const refused = await runAsync('extension', 'upgrade', NAME, '--yes')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain(`${NAME} now asks for more than it was granted: members.read.`)
    expect(refused.err).toContain(
      `crombolo extension install ${NAME} --grant content.read --grant members.read`,
    )
    expect(readRecord(here.dir)[ID]?.version).toBe('1.0.0')
  }, 120_000)

  test('goes to the newest this CMS can run, and to no other published meanwhile', async () => {
    published.clear()
    installed(here)
    ok('extension', 'grant', NAME, '--grant', 'content.read')
    publish('1.1.0', ASKS)
    publish('3.0.0', { ...ASKS, 'members.read': 'Matches contacts to members' }, LATER)
    afterRead = () => publish('1.2.0', ASKS)
    const upgraded = await runAsync('extension', 'upgrade', NAME, '--yes')
    expect(upgraded.code, upgraded.err).toBe(0)
    expect(upgraded.out).toContain(`upgrades ${NAME} from 1.0.0 to 1.1.0`)
    expect(upgraded.out).toContain(`3.0.0 needs Crombolo ${NEXT} or later.`)
    expect(readRecord(here.dir)[ID]?.version).toBe('1.1.0')
  }, 120_000)

  test('with nothing newer that this CMS can run, changes nothing and says what needs a later one', async () => {
    published.clear()
    installed(here, '1.5.0')
    publish('1.0.0', ASKS)
    publish('2.0.0', ASKS, LATER)
    for (const version of ['1.0.0', '1.5.0']) {
      publish(version, ASKS)
      const same = await runAsync('extension', 'upgrade', NAME)
      expect(same.code, same.err).toBe(0)
      expect(same.out).toContain(`${NAME}@1.5.0 is the version installed.`)
      expect(same.out).toContain(`2.0.0 needs Crombolo ${NEXT} or later.`)
    }
    expect(readRecord(here.dir)[ID]?.version).toBe('1.5.0')
    expect(existsSync(join(here.dir, 'extensions', ID, 'bun.lock'))).toBe(false)
  }, 120_000)

  test('asks first, and off a terminal upgrades nothing without --yes', async () => {
    published.clear()
    installed(here)
    publish('1.1.0', ASKS)
    const asked = await runAsync('extension', 'upgrade', NAME)
    expect(asked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(asked.out).toContain(`upgrades ${NAME} from 1.0.0 to 1.1.0`)
    expect(asked.err).toContain('--yes')
  }, 60_000)

  test('refuses the version already installed, and an extension that is not installed', () => {
    installed(here)
    const same = run('extension', 'upgrade', NAME, '--version', '1.0.0', '--yes')
    expect(same.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(same.err).toContain(`${NAME}@1.0.0 is the version installed.`)
    const missing = run('extension', 'upgrade', '@acme/none', '--yes')
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(missing.err).toContain('No extension called @acme/none is installed.')
    expect(missing.err).toContain('crombolo extension install')
  }, 60_000)
})
