/**
 * Story 771: a workspace's middleware from the command line. One is written into it, one off live
 * is turned on for it alone and off again, and `workspace diff`, `workspace merge` and its dry run
 * say first what changes of the site's middleware, and what stays off.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
let root: string
const site = () => join(root, 'a')

const env = () => ({
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_SCHEMA_DIR: 'schema',
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_LOG_TO_CONSOLE: 'false',
  CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
  CROMBOLO_WORKSPACES: 'true',
  CROMBOLO_SCHEMA_WRITABLE: 'true',
})

const run = (...args: string[]) => {
  const proc = Bun.spawnSync(['bun', BIN, ...args], { cwd: site(), env: env(), stdin: 'ignore' })
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() }
}
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done.out
}
const json = (...args: string[]) => JSON.parse(ok(...args, '-o', 'json'))

beforeAll(async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'workspace-middleware-cli-'))
  writeFiles(site(), {
    'schema/schema.ts': SCHEMA_TS,
    'crombolo.config.ts': `import { componentMiddleware } from '@crombolo/common'

export default { middleware: { request: [componentMiddleware()], page: [componentMiddleware()] } }
`,
    'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`,
    'components/middleware/oldShop.ts': `import { defineRequestMiddleware } from '@crombolo/common'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*' },
  (_request, next) => next(),
)
`,
  })
  ok('types', 'sync')
}, 120_000)
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('a workspace’s middleware from the command line (story 771)', () => {
  test('written into it, turned on for it alone, and said first at a merge that leaves it off', () => {
    ok('workspace', 'open', 'Spring')
    ok('components', 'new', 'middleware/gift', '--stage', 'page', '--workspace', 'Spring')
    expect(existsSync(join(site(), 'components/middleware/gift.ts'))).toBe(false)

    const still = run('components', 'middleware', 'disable', 'Old shop', '--workspace', 'Spring')
    expect(still.code).not.toBe(0)
    expect(`${still.out}${still.err}`).toContain('is on in Main')
    expect(json('components', 'middleware', 'disable', 'Old shop')).toMatchObject({
      workspace: null,
      on: false,
      changed: true,
    })
    const enable = ['components', 'middleware', 'enable', 'Old shop', '--workspace', 'Spring']
    expect(json(...enable)).toMatchObject({
      workspace: 'Spring',
      name: 'Old shop',
      on: true,
      changed: true,
      notRun: null,
    })
    expect(json(...enable)).toMatchObject({ changed: false })

    const lines = [
      /middleware {2}changed {4}Old shop {2}Request, \/shop\/:path\*/,
      /Old shop is off on the live site, and stays off after the merge\./,
      /middleware {2}added {6}\S.* {2}Page/,
      /runs on every page\./,
    ]
    const diff = ok('workspace', 'diff', 'Spring')
    for (const line of lines) expect(diff).toMatch(line)
    expect(diff.indexOf('  middleware ')).toBeLessThan(diff.indexOf('  file '))
    const dry = ok('workspace', 'merge', 'Spring', '--dry-run')
    for (const line of lines) expect(dry).toMatch(line)

    const off = ok('components', 'middleware', 'disable', 'Old shop', '--workspace', 'Spring')
    expect(off).toContain('in Spring')
    ok(...enable)
    ok('workspace', 'merge', 'Spring', '--yes')
    expect(readFileSync(join(site(), 'components/middleware/gift.ts'), 'utf8')).toContain('Page')
    // Off still, on the live site.
    expect(json('components', 'middleware', 'disable', 'Old shop')).toMatchObject({
      changed: false,
    })
  }, 240_000)
})
