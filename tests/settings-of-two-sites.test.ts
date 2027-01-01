/**
 * Story 1264: whose settings a command given another site's folder reads, and who reads them. What
 * reads the environment outside `config.ts` may do so after another site was asked.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { databaseNamed } from '../packages/cli/src/support/database-named.ts'
import { environmentFor, nobodysOwn, shellsOwn } from '../packages/cli/src/support/site-env.ts'
import { ROOT } from '../scripts/packages.ts'
import { TwoSites } from './support/two-sites.ts'

setDefaultTimeout(120_000)

/** A file that is new here reads its settings from the config, or is tried with two sites first. */
const READERS = [
  'packages/cli/src/classify.ts',
  'packages/cli/src/commands/mcp/index.ts',
  'packages/cli/src/handoff.ts',
  'packages/cli/src/operations/commands.ts',
  'packages/cli/src/profiles/choose.ts',
  'packages/cli/src/profiles/profiles-file.ts',
  'packages/cli/src/remote/ci.ts',
  'packages/cli/src/support/database-move.ts',
  'packages/cli/src/support/database-named.ts',
  'packages/cli/src/support/gate.ts',
  'packages/cli/src/support/prompt.ts',
  'packages/cli/src/support/provenance.ts',
  'packages/cli/src/support/remote.ts',
  'packages/cli/src/support/serve.ts',
  'packages/cli/src/support/site-env.ts',
  'packages/cli/src/support/site-key.ts',
  'packages/cli/src/support/supervise.ts',
  'packages/cli/src/support/trusted.ts',
  'packages/cli/src/support/upgrade-forms/action.ts',
  'packages/cli/src/support/upgrade-forms/extensions.ts',
  'packages/cli/src/support/users.ts',
  'packages/cli/src/support/webhooks.ts',
  'packages/cli/src/support/workspace-name.ts',
  'packages/cli/src/templates.ts',
  'packages/data/src/database.ts',
  'packages/deepl/src/index.ts',
  'packages/google-analytics/src/index.ts',
  'packages/next-integration/src/index.ts',
  'packages/next-integration/src/middleware.ts',
  'packages/next-integration/src/route-handlers.ts',
  'packages/next-integration/src/session.ts',
  'packages/plausible/src/index.ts',
  'packages/server/src/backup.ts',
  'packages/server/src/config.ts',
  'packages/server/src/core.ts',
  'packages/server/src/domains.ts',
  'packages/server/src/email-ses.ts',
  'packages/server/src/email-settings.ts',
  'packages/server/src/email.ts',
  'packages/server/src/extension-discovery.ts',
  'packages/server/src/extension-process.ts',
  'packages/server/src/islands.ts',
  'packages/server/src/mcp-endpoint.ts',
  'packages/server/src/media-store.ts',
  'packages/server/src/member-groups-missing.ts',
  'packages/server/src/number-settings.ts',
  'packages/server/src/pg-tools.ts',
  'packages/server/src/provenance.ts',
  'packages/server/src/remote-credentials.ts',
  'packages/server/src/restoring.ts',
  'packages/server/src/settings.ts',
  'packages/server/src/signing-keys.ts',
  'packages/server/src/sigstore.ts',
  'packages/server/src/telemetry.ts',
  'packages/server/src/webhooks.ts',
  'packages/server/src/workspace-processes.ts',
]

test('only these read the environment themselves', () => {
  const found: string[] = []
  for (const name of readdirSync(join(ROOT, 'packages')))
    for (const file of new Bun.Glob('src/**/*.ts').scanSync(join(ROOT, 'packages', name))) {
      const path = `packages/${name}/${file}`
      const text = readFileSync(join(ROOT, path), 'utf8')
      if (/\b(process|Bun)\.env\b|\bsetting\(['A-Z]|numberSetting\(/.test(text)) found.push(path)
    }
  expect(found.sort()).toEqual([...READERS].sort())
})

describe('whose a variable is', () => {
  const env = { PATH: '/bin', DB: 'a', URL: 'shell', SAME: 'x' }
  const files = { DB: 'a', URL: 'a', SAME: 'x' }

  test('the folder’s where it is as its files give it, else the shell’s', () => {
    expect(shellsOwn(env, files, files)).toEqual({ PATH: '/bin', URL: 'shell' })
    expect(shellsOwn(env, {}, {})).toEqual(env)
    // Made of the shell's own: `DB=${PATH}/a`.
    expect(shellsOwn({ DB: '/bin/a' }, { DB: '/a' }, { DB: '/bin/a' })).toEqual({})
  })

  test.each([
    ['nothing in the shell', {}, { CROMBOLO_SECRET_KEY: 'b' }, []],
    ['the same as theirs', { DATABASE_URL: 'x' }, { DATABASE_URL: 'x' }, []],
    ['set to nothing', { DATABASE_URL: '' }, {}, []],
    ['any other variable', { CROMBOLO_PUBLIC_URL: 'x' }, {}, []],
    ['the dialect alone', { CROMBOLO_DB: 'sqlite' }, {}, ['CROMBOLO_DB']],
    ['a relative file', { CROMBOLO_SQLITE_FILE: 'x.db' }, {}, ['CROMBOLO_SQLITE_FILE']],
    [
      'another program’s address',
      { DATABASE_URL: 'x' },
      { CROMBOLO_DB: 'sqlite' },
      ['DATABASE_URL'],
    ],
    ['another than theirs', { DATABASE_URL: 'x' }, { DATABASE_URL: 'y' }, ['DATABASE_URL']],
    [
      'given by the shell alone',
      { CROMBOLO_SECRET_KEY: 'x', CROMBOLO_SQLITE_FILE: 'y' },
      {},
      ['CROMBOLO_SQLITE_FILE', 'CROMBOLO_SECRET_KEY'],
    ],
  ])('nobody’s own: %s', (_name, shell, theirs, names) => {
    expect(nobodysOwn(shell as Record<string, string>, theirs as Record<string, string>)).toEqual(
      names,
    )
  })

  test('what names the command’s own work stays with it', () => {
    const there = { DB: 'b', CROMBOLO_PROFILE: 'theirs', CROMBOLO_TOKEN: 'b' }
    const now = { DB: 'a', CROMBOLO_PROFILE: 'b', CROMBOLO_TOKEN: 'a' }
    expect(environmentFor(there, now)).toMatchObject({
      DB: 'b',
      CROMBOLO_PROFILE: 'b',
      CROMBOLO_TOKEN: 'b',
    })
    expect(environmentFor(there, {}).CROMBOLO_PROFILE).toBeUndefined()
  })
})

test('one database is the same however its address is written', () => {
  const named = (address: string) =>
    databaseNamed({ dialect: 'postgres', sqliteFile: 'crombolo.sqlite' }, address)
  const one = named('postgres://ada:x@localhost:5432/site')
  for (const same of [
    'postgres://localhost/site',
    'postgresql://bo@127.0.0.1/site?sslmode=require',
  ])
    expect(named(same)).toBe(one)
  for (const other of ['postgres://localhost/other', 'postgres://localhost:5433/site'])
    expect(named(other)).not.toBe(one)
  expect(databaseNamed({ dialect: 'sqlite', sqliteFile: '/a/one.db' })).toBe('/a/one.db')
})

describe('both sites open at once', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites().make({ a: { WHOSE: 'a' }, b: { WHOSE: 'b' } })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => sites?.close())

  test('each reads its own settings as it is opened, and none after', async () => {
    const file = sites.at('record')
    writeFileSync(file, '')
    const args = ['workspace', 'push', 'Only a', '--to', 'b', '--editable', '--yes']
    const ran = await sites.run('a', args, {
      ENV_RECORD: file,
      BUN_OPTIONS: `--preload ${join(ROOT, 'tests/support/env-recorder.ts')}`,
    })
    expect(ran.code, ran.all).toBe(0)
    const reads = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { at: string; name: string; whose: string })
    const opened = reads.findIndex(({ whose }) => whose === 'b')
    expect(opened).toBeGreaterThan(0)
    const names = new Set(reads.slice(opened).map(({ name, whose }) => `${whose} ${name}`))
    for (const own of ['CROMBOLO_SECRET_KEY', 'CROMBOLO_MEDIA_STORE', 'CROMBOLO_EMAIL_PROVIDER'])
      expect([...names]).toContain(`b ${own}`)
    // This site's own calls follow, and a setting of it read then would be a late one.
    expect(reads.slice(opened).filter(({ whose }) => whose !== 'b')).toEqual([])
  })
})
