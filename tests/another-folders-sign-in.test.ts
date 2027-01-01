/** Story 1264: another site's folder is signed in to, and its secrets kept, as that site says. */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packageInRoot, prepareRoot, recordExtension } from '@crombolo/backoffice-host'
import { VERSION } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { openSecret, sealSecret } from '../packages/server/src/secrets.ts'
import { TwoSites } from './support/two-sites.ts'

setDefaultTimeout(120_000)

const SECRET = (site: string) => ({
  CROMBOLO_SECRET_KEY: `the-secret-key-of-${site}-and-of-no-other-site`,
})

const EXTENSION = {
  name: '@acme/crm',
  version: '1.0.0',
  exports: './src/server/index.js',
  peerDependencies: { '@crombolo/crombolo': `^${VERSION}` },
  peerDependenciesMeta: { '@crombolo/crombolo': { optional: true } },
  crombolo: {
    bundleType: 'extension',
    id: 'crm',
    name: 'CRM',
    server: 'crm',
    schemaVersion: 6,
    permissions: {},
    settings: { token: { label: 'Token', type: 'text', secret: true } },
  },
}
const SERVER = `export function crm() {
  return { id: 'crm', section: 'settings', capabilities: ['api'], routes: [] }
}
`

describe('a sign-in the named site wants', () => {
  let sites: TwoSites
  beforeAll(async () => {
    sites = await new TwoSites({ named: false }).make({ a: {}, b: {} })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterAll(() => sites?.close())

  test.each([
    ['set', { CROMBOLO_CLI_ACCESS: 'sign-in' }],
    ['as a site in production', { NODE_ENV: 'production' }],
  ] as const)('%s, is wanted from another folder too', async (_, settings) => {
    sites.env('b', settings)
    const there = await sites.run('b', ['workspace', 'list'])
    expect(there.code, there.all).toBe(ERROR_KINDS.auth.exitCode)
    const codes: Array<[string, number | null]> = []
    for (const args of [
      ['workspace', 'list'],
      ['workspace', 'open', 'Only unsigned'],
      ['content', 'find'],
      ['users', 'invite', 'new@example.com', '--group', 'admin'],
    ])
      codes.push([args.join(' '), (await sites.run('a', [...args, '--profile', 'b'])).code])
    expect(codes).toEqual(codes.map(([args]) => [args, ERROR_KINDS.auth.exitCode]))
  })
})

describe('what a site keeps under its secret key', () => {
  let sites: TwoSites
  beforeEach(async () => {
    sites = await new TwoSites({ named: false }).make({ a: SECRET('a'), b: SECRET('b') })
    await sites.fill('a')
    await sites.fill('b')
  })
  afterEach(() => sites?.close())
  const opened = (sealed: string) => JSON.parse(openSecret(sealed, SECRET('b').CROMBOLO_SECRET_KEY))

  test.each([
    ['pull', ['pull', '--from', 'b', '--yes', '--backup-taken']],
    ['push', ['push', '--to', 'b', '--yes', '--backup-taken']],
    ['workspace push', ['workspace', 'push', 'Only a', '--to', 'b', '--yes']],
  ])('its signing key, after `%s` from another folder', async (_, args) => {
    await sites.ok('a', ...args)
    for (const site of ['a', 'b'] as const)
      await sites.ok(site, 'site', 'export', '--out', sites.at(`${site}.tgz`))
  })

  test('a webhook’s typed header', async () => {
    const made = await sites.run(
      'a',
      [
        ...['webhooks', 'new', 'Hook', '--url', 'https://example.com/hook'],
        ...['--event', 'Crombolo.ContentPublish', '--secret-header', 'X-Key', '--profile', 'b'],
      ],
      {},
      'abc123\n',
    )
    expect(made.code, made.all).toBe(0)
    const [row] = await sites.rows('b', 'SELECT headers AS s FROM webhook')
    expect(opened(row?.s as string)).toEqual({ 'X-Key': 'abc123' })
  })

  test('an extension’s setting', async () => {
    const dir = sites.at('b')
    prepareRoot(dir, 'crm')
    recordExtension(dir, 'crm', { name: '@acme/crm', version: '1.0.0' })
    const root = packageInRoot(dir, 'crm', '@acme/crm')
    mkdirSync(join(root, 'src', 'server'), { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify(EXTENSION))
    writeFileSync(join(root, 'src', 'server', 'index.js'), SERVER)
    const there = ['--profile', 'b']
    const into = ['--workspace', 'Token', '--new']
    await sites.ok('a', 'extension', 'settings', '@acme/crm', 'token=abc123', ...into, ...there)
    await sites.ok('a', 'workspace', 'publish', 'Token', '--yes', ...there)
    const [row] = await sites.rows('b', 'SELECT * FROM extension_setting')
    const { sealed } = JSON.parse(String(row?.value))
    expect(openSecret(sealed, SECRET('b').CROMBOLO_SECRET_KEY)).toBe('abc123')
  })

  test('the key its e-mail is sent with, typed in Settings', async () => {
    const sent: Array<string | null> = []
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        sent.push(request.headers.get('authorization'))
        return Response.json({ id: 'sent' })
      },
    })
    try {
      const url = `http://127.0.0.1:${server.port}/`
      const stored = {
        ...{ provider: 'custom', from: 'no-reply@b.example', url, keyFor: `custom|${url}|` },
        keySealed: sealSecret('the-key', SECRET('b').CROMBOLO_SECRET_KEY),
      }
      await sites.rows(
        'b',
        `INSERT INTO key_value (key, value, update_date) VALUES ('crombolo:email', '${JSON.stringify(stored)}', '2026-12-31T00:00:00.000Z')`,
      )
      writeFileSync(
        sites.at('b', 'crombolo.config.ts'),
        "export default { siteName: 'b.example', members: { resetPasswordPage: '/set-password' } }\n",
      )
      await sites.ok('b', 'members', 'new', 'sam@example.com', '--type', 'member')
      const reset = ['members', 'reset-password', 'sam@example.com']
      for (const [site, ...more] of [['b'], ['a', '--profile', 'b']] as const) {
        sent.length = 0
        await sites.ok(site, ...reset, ...more)
        expect(sent, site).toEqual(['Bearer the-key'])
      }
    } finally {
      server.stop(true)
    }
  })
})
