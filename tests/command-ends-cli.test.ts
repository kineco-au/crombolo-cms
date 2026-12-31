/** Story 1287: a command that starts an extension on its way ends once it has answered. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packageInRoot, prepareRoot, recordExtension } from '@crombolo/backoffice-host'
import { VERSION } from '@crombolo/server'
import { TwoSites } from './support/two-sites.ts'

setDefaultTimeout(120_000)

const NAME = '@acme/crm'
/** Longer than the rest of a publish takes, so the server is closing as the extension starts. */
const SLOW = 'await new Promise((resolve) => setTimeout(resolve, 3000))\n'
const INDEX = `export function crm() { return { id: 'crm', section: 'settings', capabilities: ['api'], routes: [] } }\n`

let sites: TwoSites
beforeAll(async () => {
  sites = await new TwoSites({ named: false }).make({ a: {}, b: {} })
  prepareRoot(sites.at('a'), 'crm')
  recordExtension(sites.at('a'), 'crm', { name: NAME, version: '1.0.0' })
  const root = packageInRoot(sites.at('a'), 'crm', NAME)
  mkdirSync(join(root, 'src/server'), { recursive: true })
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: NAME,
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
        permissions: { 'content.read': 'Reads pages' },
        settings: { greeting: { label: 'Greeting', type: 'text' } },
      },
    }),
  )
  writeFileSync(join(root, 'src/server/index.js'), SLOW + INDEX)
  await sites.ok('a', 'types', 'sync')
  await sites.ok('a', 'extension', 'grant', NAME, '--grant', 'content.read')
})
afterAll(() => sites?.close())

test('`workspace publish` of an extension’s setting', async () => {
  const change = ['--workspace', 'The change', '--new']
  await sites.ok('a', 'extension', 'settings', NAME, 'greeting=hi', ...change)
  const publish = sites.run('a', ['workspace', 'publish', 'The change', '--yes'])
  const ran = await Promise.race([publish, Bun.sleep(45_000)])
  expect(ran, 'it had not ended after 45 s').toBeDefined()
  expect(ran?.code, ran?.all).toBe(0)
  expect(ran?.all).toContain('published')
  expect(ran?.all).not.toContain('could not')
  expect(await sites.ok('a', 'extension', 'settings', NAME)).toContain('hi')
})
