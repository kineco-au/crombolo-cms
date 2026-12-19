/**
 * Story 677: `crombolo workspace revert` puts one page or file a workspace changed back as
 * Main has it, through the remote protocol's workspace routes, in text and as JSON.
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
  site = mkdtempSync(join(process.cwd(), 'output', 'workspace-revert-cli-'))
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
}, 120_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('workspace revert', () => {
  test('puts a changed page back by its path, saying so', () => {
    ok('content', 'update', '/Home', '--set', 'title=Spring sale', '--publish')
    const mine = own()
    expect(changes(mine.key).map((c) => c.name)).toEqual(['Home'])
    const run = ok('workspace', 'revert', mine.key, '/Home')
    expect(run.out).toContain('put back "Home" as Main has it')
    expect(changes(mine.key)).toEqual([])
  }, 120_000)

  test('removes a page made there, answering JSON; a second time is not found', () => {
    ok('content', 'new', '/Offers', '--type', 'contentPage', '--set', 'title=Offers')
    const mine = own()
    const made = changes(mine.key).find((c) => c.name === 'Offers')
    expect(made).toBeDefined()
    const answer = json<{ where: string; kind: string; item: string; name: string }>(
      'workspace',
      'revert',
      mine.key,
      made?.key as string,
    )
    expect(answer).toMatchObject({ kind: 'page', item: made?.key, name: 'Offers' })
    expect(answer.where).toContain(mine.name)
    expect(changes(mine.key)).toEqual([])
    const again = cli(['workspace', 'revert', mine.key, made?.key as string])
    expect(again.code).toBe(5)
  }, 120_000)

  test('names a file it has not changed as not found', () => {
    const run = cli(['workspace', 'revert', own().key, 'stylesheets/none.css'])
    expect(run.code).toBe(5)
    expect(run.out + run.err).toContain('has not changed that file')
  }, 120_000)
})
