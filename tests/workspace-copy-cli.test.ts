/**
 * Story 678: `crombolo workspace copy` copies, or with `--move` moves, one page or file a
 * workspace changed into another, through the remote protocol's workspace routes, in text
 * and as JSON; it refuses without `--yes` when a change there would be replaced.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
let site: string

const env = (workspaces: boolean) => ({
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_SCHEMA_DIR: 'schema',
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_LOG_TO_CONSOLE: 'false',
  CROMBOLO_WORKSPACES: workspaces ? 'true' : 'false',
  CROMBOLO_WORKSPACES_REQUIRED: workspaces ? 'true' : 'false',
  CROMBOLO_SCHEMA_WRITABLE: 'true',
})

function cli(args: string[], workspaces = true) {
  const proc = Bun.spawnSync(['bun', BIN, ...args], {
    cwd: site,
    env: env(workspaces),
    stdin: 'ignore',
  })
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() }
}
const ok = (...args: string[]) => {
  const run = cli(args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json').out) as T

type Listed = { items: Array<{ key: string; name: string }> }
const own = () =>
  json<Listed>('workspace', 'list').items.find((w) => w.name.startsWith('Changes by')) as {
    key: string
    name: string
  }
const changes = (key: string) =>
  json<{ changes: Array<{ key: string; name: string }> }>('workspace', 'status', key).changes

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'workspace-copy-cli-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  expect(cli(['types', 'sync']).code).toBe(0)
  const made = cli(
    ['content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Welcome', '--publish'],
    false,
  )
  expect(made.code, made.err).toBe(0)
  ok('content', 'update', '/Home', '--set', 'title=Spring sale')
  ok('workspace', 'open', 'Summer events')
}, 120_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('workspace copy', () => {
  test('copies a changed page by its path, saying where it is', () => {
    const mine = own()
    const run = ok('workspace', 'copy', mine.key, 'Summer events', '/Home')
    expect(run.out).toContain('Home is in Summer events.')
    expect(changes('Summer events').map((c) => c.name)).toEqual(['Home'])
    expect(changes(mine.key).map((c) => c.name)).toEqual(['Home'])
  }, 120_000)

  test('without --yes, refuses to replace a change there, saying so', () => {
    const run = cli(['workspace', 'copy', own().key, 'Summer events', '/Home'])
    expect(run.code).toBe(7)
    expect(run.out + run.err).toContain(
      'Summer events already changed Home. Its change will be replaced.',
    )
    const asJson = cli(['workspace', 'copy', own().key, 'Summer events', '/Home', '-o', 'json'])
    expect(asJson.code).toBe(7)
  }, 120_000)

  test('with --yes and --move, replaces it there and undoes it here, answering JSON', () => {
    const mine = own()
    const answer = json<{
      where: string
      kind: string
      name: string
      to: string
      moved: boolean
      replaced: boolean
      comes: string[]
      kept: string[]
    }>('workspace', 'copy', mine.key, 'Summer events', '/Home', '--move', '--yes')
    expect(answer).toMatchObject({
      kind: 'page',
      name: 'Home',
      to: 'Summer events',
      moved: true,
      replaced: true,
      comes: [],
      kept: [],
    })
    expect(answer.where).toContain(mine.name)
    expect(changes(mine.key)).toEqual([])
    expect(changes('Summer events').map((c) => c.name)).toEqual(['Home'])
  }, 120_000)

  test('into Main is refused, naming why', () => {
    ok('content', 'update', '/Home', '--set', 'title=Again')
    const run = cli(['workspace', 'copy', own().key, 'main', '/Home'])
    expect(run.code).not.toBe(0)
    expect(run.out + run.err).toContain('never to or from Main')
  }, 120_000)
})
