/**
 * Story 874: the package the demo's "Write an extension" guide makes, written as it names each
 * file, is one a site takes, as the check the guide gives says.
 */
import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DOCS_DIR } from '../scripts/docs-site.ts'
import { cli, localSite } from './support/local-site.ts'

const GUIDE = readFileSync(join(DOCS_DIR, 'guides', 'extensions.md'), 'utf8')
const site = localSite('docs-extensions')
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

test('the guide’s package passes the check it gives', () => {
  const made = join(site.dir, 'opening-hours')
  const files = [...GUIDE.matchAll(/^```\w+ (\S+)\n([\s\S]*?)^```/gm)]
  expect(files.map(([, file]) => file)).toEqual(['package.json', 'src/server/index.ts'])
  for (const [, file = '', text = ''] of files) {
    mkdirSync(dirname(join(made, file)), { recursive: true })
    writeFileSync(join(made, file), text)
  }
  const checked = cli(site, ['extension', 'check', './opening-hours'])
  expect(checked.code, checked.out + checked.err).toBe(0)
  expect(checked.out).toContain('opening-hours@1.0.0 is an extension this site takes')
}, 60_000)
