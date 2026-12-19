/**
 * Story 679: `crombolo workspace update` brings Main's changes into one page or file a
 * workspace changed, through the remote protocol's workspace routes, in text and as JSON;
 * where both changed the same field it refuses, naming it, unless `--keep` says whose.
 * `workspace status` names what Main changed.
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
const ok = (args: string[], workspaces = true) => {
  const run = cli(args, workspaces)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run
}
const json = <T>(...args: string[]) => JSON.parse(ok([...args, '-o', 'json']).out) as T

type Listed = { items: Array<{ key: string; name: string }> }
const own = () =>
  json<Listed>('workspace', 'list').items.find((w) => w.name.startsWith('Changes by')) as {
    key: string
    name: string
  }
type Status = { changedInMain: Array<{ kind: string; item: string; name: string }> }
/** In the workspace (required), or in Main with workspaces off. */
const inWorkspace = (...set: string[]) =>
  ok(['content', 'update', '/Home', ...set.flatMap((s) => ['--set', s])])
const inMain = (...set: string[]) =>
  ok(['content', 'update', '/Home', ...set.flatMap((s) => ['--set', s])], false)
const titleInWorkspace = (key: string) =>
  json<{ values: Array<{ property: string; value: unknown }> }>(
    'content',
    'show',
    '/Home',
    '--workspace',
    key,
  ).values.find((v) => v.property === 'title')?.value

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'workspace-update-cli-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    intro: { type: textstring, name: 'Intro' },
  },
})
`,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  expect(cli(['types', 'sync']).code).toBe(0)
  const made = cli(
    [
      'content',
      'new',
      '/Home',
      '--type',
      'contentPage',
      '--set',
      'title=Welcome',
      '--set',
      'intro=Hello',
    ],
    false,
  )
  expect(made.code, made.err).toBe(0)
}, 120_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('workspace update', () => {
  test('only Main changed a field: it comes in, said in text; status named it first', () => {
    inWorkspace('title=Spring')
    inMain('intro=Hi')
    const mine = own()
    const status = ok(['workspace', 'status', mine.key])
    expect(status.out).toContain('Changed in Main  Home')
    expect(json<Status>('workspace', 'status', mine.key).changedInMain).toEqual([
      expect.objectContaining({ kind: 'page', name: 'Home' }),
    ])
    const run = ok(['workspace', 'update', mine.key, '/Home'])
    expect(run.out).toContain('brought Main\'s changes into "Home"')
    expect(json<Status>('workspace', 'status', mine.key).changedInMain).toEqual([])
  }, 120_000)

  test('both changed the title: refused naming it, then kept by --keep, in JSON', () => {
    inWorkspace('title=Spring again')
    inMain('title=Summer')
    const mine = own()
    const refused = cli(['workspace', 'update', mine.key, '/Home'])
    expect(refused.code).toBe(6)
    expect(refused.out + refused.err).toContain('both changed Home: Title.')
    const answer = json<{ where: string; kind: string; name: string; kept: string }>(
      'workspace',
      'update',
      mine.key,
      '/Home',
      '--keep',
      'mine',
    )
    expect(answer).toMatchObject({ kind: 'page', name: 'Home', kept: 'mine' })
    expect(answer.where).toContain(mine.name)
    expect(titleInWorkspace(mine.key)).toBe('Spring again')

    inMain('title=Autumn')
    inWorkspace('title=Winter')
    ok(['workspace', 'update', mine.key, '/Home', '--keep', 'main'])
    expect(titleInWorkspace(mine.key)).toBe('Autumn')
  }, 120_000)

  test('up to date, or a file it has not changed, is refused', () => {
    const mine = own()
    const upToDate = cli(['workspace', 'update', mine.key, '/Home'])
    expect(upToDate.code).toBe(6)
    expect(upToDate.out + upToDate.err).toContain('Home is up to date with Main.')
    const none = cli(['workspace', 'update', mine.key, 'stylesheets/none.css'])
    expect(none.code).toBe(5)
    expect(none.out + none.err).toContain('has not changed that file')
  }, 120_000)
})
