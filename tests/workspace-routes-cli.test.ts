/**
 * Story 769: a workspace's routes from the command line. One is written into it, `workspace diff`
 * and `workspace merge` and its dry run say what changes of the addresses first, and one taken
 * away stops the merge, naming the files that may call it, until it is accepted.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { connect, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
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

const OLD = `import { ok, route } from '@crombolo/crombolo/routes'

export const old = route('/api/old/:id', { GET: () => ok('old') })
`
const NEW = OLD.replace('/api/old/:id', '/api/new').replace(
  "GET: () => ok('old') }",
  "POST: () => ok('new') }, { csrf: false }",
)

/** The workspace's `old.ts`, changed as the back office saves it. */
async function changed() {
  const db = await connect({ dialect: 'sqlite', file: join(site(), 'site.sqlite') })
  try {
    const listed = JSON.parse(ok('workspace', 'list', '-o', 'json')) as {
      items: Array<{ key: string; name: string }>
    }
    const key = listed.items.find((one) => one.name === 'Spring')?.key as string
    const open = await new WorkspaceRepository(db).byKey(key)
    await new WorkspaceFileRepository(db).write(open?.id as number, 'components/routes/old.ts', NEW)
  } finally {
    await db.close()
  }
}

beforeAll(async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'workspace-routes-cli-'))
  writeFiles(site(), {
    'schema/schema.ts': SCHEMA_TS,
    'crombolo.config.ts': 'export default {}\n',
    'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`,
    'components/content-types/contentPage.tsx':
      'export default () => <a href="/api/old/1">Old</a>\n',
    'components/routes/old.ts': OLD,
  })
  ok('types', 'sync')
}, 120_000)
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('a workspace’s routes from the command line (story 769)', () => {
  test('written into it, said first, and one taken away stops the merge until accepted', async () => {
    ok('workspace', 'open', 'Spring')
    ok('components', 'new', 'routes/gift', '--workspace', 'Spring')
    expect(existsSync(join(site(), 'components/routes/gift.ts'))).toBe(false)
    await changed()

    const lines = [
      /route {3}taken away \/api\/old\/:id {2}GET, anyone/,
      /Nothing will answer \/api\/old\/:id\./,
      /contentPage\.tsx may still call it\./,
      /route {3}added {6}\/api\/new {2}POST, anyone/,
      /\/api\/new takes posts from other sites\./,
    ]
    const diff = ok('workspace', 'diff', 'Spring')
    for (const line of lines) expect(diff).toMatch(line)
    expect(diff.indexOf('  route ')).toBeLessThan(diff.indexOf('  file '))

    const dry = run('workspace', 'merge', 'Spring', '--dry-run', '-o', 'json')
    const told = JSON.parse(dry.out) as { routes: Array<{ address: string }>; blockers: string[] }
    expect(told.routes[0]).toMatchObject({ address: '/api/old/:id', change: 'removed' })
    expect(told.blockers.join()).toContain('route-removed')

    const stopped = run('workspace', 'merge', 'Spring', '--yes')
    expect(stopped.code).not.toBe(0)
    expect(stopped.out).toContain('contentPage.tsx may still call it.')
    expect(readFileSync(join(site(), 'components/routes/old.ts'), 'utf8')).toBe(OLD)

    ok('workspace', 'merge', 'Spring', '--yes', '--accept-lossy', 'route-removed')
    expect(readFileSync(join(site(), 'components/routes/old.ts'), 'utf8')).toBe(NEW)
    expect(existsSync(join(site(), 'components/routes/gift.ts'))).toBe(true)
  }, 240_000)
})
