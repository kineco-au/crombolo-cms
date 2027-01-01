/**
 * Story 769: a workspace's routes from the command line. One is written into it, `workspace diff`
 * and `workspace merge` and its dry run say what changes of the addresses first, and one taken
 * away stops the merge, naming the files that may call it, until it is accepted.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { command } from './support/command.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const run = (...args: string[]) => command(args, { cwd: site(), env: env() })
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done.out
}

const OLD = `import { ok, route } from '@crombolo/crombolo/routes'

export const old = route('/api/old/:id', { GET: () => ok('old') })
`
const ACTION = `import { ok } from '@crombolo/crombolo/server'

export const hello = async () => ok('hello')
`
const NEW = OLD.replace('/api/old/:id', '/api/new').replace(
  "GET: () => ok('old') }",
  "POST: () => ok('new') }, { csrf: false }",
)

/** A route of the workspace's, `old.ts` unless named, changed as the back office saves it. */
async function changed(name = 'Spring', file = 'old.ts', text = NEW) {
  const db = await connect({ dialect: 'sqlite', file: join(site(), 'site.sqlite') })
  try {
    const listed = JSON.parse(ok('workspace', 'list', '-o', 'json')) as {
      items: Array<{ key: string; name: string }>
    }
    const key = listed.items.find((one) => one.name === name)?.key as string
    const open = await new WorkspaceRepository(db).byKey(key)
    await new WorkspaceFileRepository(db).write(
      open?.id as number,
      `components/routes/${file}`,
      text,
    )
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

    const dry = run('workspace', 'publish', 'Spring', '--dry-run', '-o', 'json')
    const told = JSON.parse(dry.out) as { routes: Array<{ address: string }>; blockers: string[] }
    expect(told.routes[0]).toMatchObject({ address: '/api/old/:id', change: 'removed' })
    expect(told.blockers.join()).toContain('route-removed')

    const stopped = run('workspace', 'publish', 'Spring', '--yes')
    expect(stopped.code).not.toBe(0)
    expect(stopped.out).toContain('contentPage.tsx may still call it.')
    expect(readFileSync(join(site(), 'components/routes/old.ts'), 'utf8')).toBe(OLD)

    ok('workspace', 'publish', 'Spring', '--yes', '--accept-lossy', 'route-removed')
    expect(readFileSync(join(site(), 'components/routes/old.ts'), 'utf8')).toBe(NEW)
    expect(existsSync(join(site(), 'components/routes/gift.ts'))).toBe(true)
  }, 240_000)

  test('beside a route broken in Main a type is published, and code only once that is mended (story 1283)', async () => {
    const broken = join(site(), 'components/routes/helpers.ts')
    writeFileSync(broken, 'export const format = String\n')
    const named = 'components/routes/helpers.ts was broken before this was published'
    const refused = 'components/routes/helpers.ts is broken'
    try {
      ok('types', 'new', 'content-type', 'leaflet', '--no-view', '--workspace', 'Winter', '--new')
      expect(ok('workspace', 'publish', 'Winter', '--dry-run')).toContain(named)
      const done = JSON.parse(ok('workspace', 'publish', 'Winter', '--yes', '-o', 'json')) as {
        published: boolean
        warnings: string[]
      }
      expect(done.published).toBe(true)
      expect(done.warnings.join(' ')).toContain(named)

      ok('components', 'new', 'routes/autumn', '--workspace', 'Autumn', '--new')
      for (const how of ['--dry-run', '--yes']) {
        const stopped = run('workspace', 'publish', 'Autumn', how)
        expect(stopped.code).toBe(22)
        expect(stopped.out).toContain(refused)
        expect(stopped.out).toContain('You can put it right in this workspace, then publish.')
      }
      expect(existsSync(join(site(), 'components/routes/autumn.ts'))).toBe(false)
      // What runs the site's code stops at the file, as the site's own start does.
      writeFiles(site(), { 'components/actions/greet.ts': ACTION })
      for (const args of [
        ['start'],
        ['components', 'intercept', 'greet.hello'],
        ['workspace', 'render', 'Autumn', '/'],
      ]) {
        const stopped = command(args, {
          cwd: site(),
          env: { ...env(), PORT: '0', CROMBOLO_BOOT_ATTEMPTS: '1' },
        })
        expect(stopped.code, args.join(' ')).not.toBe(0)
        expect(stopped.out + stopped.err, args.join(' ')).toContain('These views cannot serve')
      }
      rmSync(join(site(), 'components/actions'), { recursive: true })
      await changed('Autumn', 'helpers.ts', OLD.replace('/api/old/:id', '/api/mended'))
      const rehearsed = ok('workspace', 'publish', 'Autumn', '--dry-run')
      expect(rehearsed).toContain('/api/mended')
      expect(rehearsed).not.toContain('helpers.ts is broken')
      ok('workspace', 'publish', 'Autumn', '--yes')
      expect(readFileSync(broken, 'utf8')).toContain('/api/mended')
      expect(existsSync(join(site(), 'components/routes/autumn.ts'))).toBe(true)
    } finally {
      rmSync(broken, { force: true })
    }
  }, 240_000)
})
