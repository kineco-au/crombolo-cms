/**
 * Story 738 on the command line: `crombolo workspace records --kind order` lists the orders a
 * person's checkouts made on a workspace's site, on a site with a shop, and `crombolo components
 * new commerceCart/temporaryOrder` writes the template that draws one, which compiles as written.
 */
import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const CONFIG = `import { sampleCommerce } from '@crombolo/commerce-sample'

export default { commerce: sampleCommerce() }
`
let site: string

const env = {
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_SCHEMA_DIR: 'schema',
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_LOG_TO_CONSOLE: 'false',
  CROMBOLO_WORKSPACES: 'true',
  CROMBOLO_SCHEMA_WRITABLE: 'true',
}

function cli(...args: string[]) {
  const proc = Bun.spawnSync(['bun', BIN, ...args], { cwd: site, env, stdin: 'ignore' })
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() }
}
const ok = (...args: string[]) => {
  const run = cli(...args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'temporary-orders-cli-'))
  writeFiles(site, { 'schema/schema.ts': SCHEMA_TS })
  writeFileSync(join(site, 'crombolo.config.ts'), CONFIG)
  ok('types', 'sync')
}, 120_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('workspace records --kind order', () => {
  test('lists the orders a person’s checkouts made, and none before there is one', () => {
    const { key } = json<{ key: string }>('workspace', 'open', 'Spring sale')
    expect(ok('workspace', 'records', 'Spring sale', '--kind', 'order')).toContain(
      'no temporary records',
    )
    const db = new Database(join(site, 'site.sqlite'))
    const me = db
      .query<{ key: string }, []>(
        "SELECT u.key FROM user_account u JOIN user_group_member m ON m.user_id = u.id JOIN user_group g ON g.id = m.user_group_id WHERE g.alias = 'admin' ORDER BY u.id LIMIT 1",
      )
      .get()
    const now = new Date().toISOString()
    const order = { quantity: 3, total: { amount: '115.20', currency: 'GBP' } }
    db.run(
      "INSERT INTO scratch_record (visit, workspace, kind, record_key, person, data, made_at, seen_at) VALUES (?, ?, 'order', ?, ?, ?, ?, ?)",
      [
        crypto.randomUUID(),
        key,
        crypto.randomUUID(),
        (me?.key ?? '').toLowerCase(),
        JSON.stringify({ made: true, culture: null, order }),
        now,
        now,
      ],
    )
    db.close()
    expect(ok('workspace', 'records', 'Spring sale', '--kind', 'order')).toContain(
      'order   3 items, £115.20  new',
    )
    expect(json('workspace', 'records', 'Spring sale', '--kind', 'order')).toMatchObject({
      kinds: [{ kind: 'order', count: 1 }],
      items: [{ kind: 'order', name: '3 items, £115.20', state: 'made' }],
    })
    expect(cli('workspace', 'records', 'Spring sale', '--kind', 'refund').err).toContain(
      'A kind is one of entry, member, order, page.',
    )
  }, 120_000)
})

describe('components new commerceCart/temporaryOrder', () => {
  test('writes the order’s template beside the Cart’s, which compiles, once', () => {
    const made = json<{ created: string; template: boolean }>(
      'components',
      'new',
      'commerceCart/temporaryOrder',
    )
    expect(made).toMatchObject({
      created: 'components/content-types/commerceCart/temporaryOrder.tsx',
      template: true,
    })
    const written = readFileSync(join(site, made.created), 'utf8')
    expect(written).toContain('{ order, culture }: PageProps')
    const checked = json<{ problems: unknown[]; typeProblems: string[]; strayTemplates: string[] }>(
      'components',
      'check',
    )
    expect(checked).toMatchObject({ problems: [], typeProblems: [], strayTemplates: [] })
    expect(cli('components', 'new', 'commerceCart/temporaryOrder').err).toContain('already exists')
    expect(
      cli('components', 'new', 'content-types/shop/commerceCart/temporaryOrder').err,
    ).toContain('already exists')
  }, 120_000)

  test('is any other component on a site with no shop', () => {
    writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
    rmSync(join(site, 'components/content-types/commerceCart'), { recursive: true })
    const made = json<{ created: string; template: boolean }>(
      'components',
      'new',
      'commerceCart/temporaryOrder',
    )
    expect(made).toMatchObject({
      created: 'components/commerceCart/temporaryOrder.tsx',
      template: false,
    })
  }, 120_000)
})
