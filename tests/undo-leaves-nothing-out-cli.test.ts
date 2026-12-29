/** Story 1018 from the command line: a version made in a workspace is shown, compared and kept there. */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { command } from './support/command.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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
const ok = (...args: string[]) => {
  const run = command(args, { cwd: site, env })
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const IN = ['--workspace', 'Mine']

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'undo-nothing-out-cli-'))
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
  ok('types', 'sync')
  ok('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Welcome', '--publish')
  ok('content', 'update', '/Home', '--set', 'title=Spring', ...IN)
  ok('content', 'update', '/Home', '--set', 'title=Summer', ...IN)
}, 120_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

test('a version of a workspace’s is shown, compared and kept', () => {
  interface History {
    versions: Array<{ id: string; where?: string; kept: boolean }>
  }
  const history = () =>
    (JSON.parse(ok('content', 'history', '/Home', ...IN, '-o', 'json')) as History).versions
  const theirs = history().filter((v) => v.where === 'workspace')
  expect(theirs.length).toBe(2)
  const first = theirs.at(-1)?.id as string
  expect(ok('content', 'history', 'show', '/Home', first, ...IN)).toContain('Spring')
  expect(ok('content', 'history', 'show', '/Home', first, '--diff', ...IN)).toContain('Summer')
  expect(ok('content', 'history', 'compare', '/Home', first, ...IN)).toContain('Spring')
  ok('content', 'history', 'keep', '/Home', first, ...IN)
  expect(history().find((v) => v.id === first)?.kept).toBe(true)
}, 120_000)
