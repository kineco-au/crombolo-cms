/**
 * Story 723: a workspace's actions from the command line. `workspace diff`, `workspace merge`
 * and its dry run, and `workspace push` list the action modules it holds as `action` lines and
 * carry them: pushed to another site, the change is staged there and merged with them.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import { connect, UserGroupRepository } from '@crombolo/data'
import { actionScaffold } from '../packages/server/src/action-modules.ts'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
let root: string
const siteA = () => join(root, 'a')
const siteB = () => join(root, 'b')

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

const ok = (site: string, ...args: string[]) => {
  const proc = Bun.spawnSync(['bun', BIN, ...args], { cwd: site, env: env(), stdin: 'ignore' })
  const run = { out: proc.stdout.toString(), err: proc.stderr.toString() }
  expect(proc.exitCode, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run
}
const json = <T>(site: string, ...args: string[]) =>
  JSON.parse(ok(site, ...args, '-o', 'json').out) as T

const GIFT = 'components/actions/gift.ts'
const LISTED = [{ path: GIFT, change: 'new', actions: ['gift.send'] }]
const LINE = /action {2}new {5}components\/actions\/gift\.ts {2}gift\.send/
type Listed = { items: Array<{ key: string; name: string }> }
const mine = (site: string) =>
  json<Listed>(site, 'workspace', 'list').items.find((w) => w.name === 'Gifts') as {
    key: string
  }

/** As for a template, staging code on the other site needs Install code there. */
async function installCodeOn(site: string) {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    const groups = new UserGroupRepository(db)
    const admin = await groups.byAlias('admin')
    if (!admin) throw new Error('no admin group')
    await groups.save({
      ...admin,
      permissions: [...new Set([...admin.permissions, RemotePermissions.InstallCode])],
    })
  } finally {
    await db.close()
  }
}

beforeAll(async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'workspace-actions-cli-'))
  writeFiles(siteA(), {
    'schema/schema.ts': SCHEMA_TS,
    'crombolo.config.ts': 'export default {}\n',
    'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  ok(siteA(), 'types', 'sync')
  cpSync(siteA(), siteB(), { recursive: true })
  await installCodeOn(siteB())
  writeFiles(root, { profiles: `[b]\npath = "${siteB()}"\n` })
}, 120_000)
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('a workspace’s actions from the command line (story 723)', () => {
  test('diff and the merge’s dry run list them; push carries them to a site that merges them', () => {
    ok(siteA(), 'workspace', 'open', 'Gifts')
    ok(siteA(), 'components', 'new', 'actions/gift', '--workspace', 'Gifts')
    const { key } = mine(siteA())

    expect(json<{ actions: unknown[] }>(siteA(), 'workspace', 'diff', key).actions).toEqual(LISTED)
    expect(ok(siteA(), 'workspace', 'diff', key).out).toMatch(LINE)

    const dry = json<{ merged: boolean; actions: unknown[] }>(
      siteA(),
      'workspace',
      'merge',
      key,
      '--dry-run',
    )
    expect(dry).toMatchObject({ merged: false, actions: LISTED })
    expect(ok(siteA(), 'workspace', 'merge', key, '--dry-run').out).toMatch(LINE)
    expect(existsSync(join(siteA(), GIFT))).toBe(false)

    const checked = json<{ workspace: string | null; actions: unknown[] }>(
      siteA(),
      'workspace',
      'push',
      key,
      '--to',
      'b',
    )
    expect(checked).toMatchObject({ workspace: null, actions: LISTED })
    const pushed = json<{ workspace: string; actions: unknown[] }>(
      siteA(),
      'workspace',
      'push',
      key,
      '--to',
      'b',
      '--yes',
    )
    expect(pushed.actions).toEqual(LISTED)
    expect(existsSync(join(siteB(), GIFT))).toBe(false)
    ok(siteB(), 'workspace', 'merge', pushed.workspace, '--yes')
    expect(readFileSync(join(siteB(), GIFT), 'utf8')).toBe(actionScaffold())

    const merged = json<{ merged: boolean; actions: unknown[] }>(
      siteA(),
      'workspace',
      'merge',
      key,
      '--yes',
    )
    expect(merged).toMatchObject({ merged: true, actions: LISTED })
    expect(readFileSync(join(siteA(), GIFT), 'utf8')).toBe(actionScaffold())
  }, 240_000)
})
