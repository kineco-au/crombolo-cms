/**
 * Story 784: `crombolo workspace list --page` lists the person's own workspaces that change a
 * page and who else is changing it, here and through a profile, in text and as JSON.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, WorkspaceRepository } from '@crombolo/data'
import { command } from './support/command.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

let root: string
const site = () => join(root, 'site')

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
  CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
  CROMBOLO_WORKSPACES: workspaces ? 'true' : 'false',
  CROMBOLO_SCHEMA_WRITABLE: 'true',
})

const cli = (args: string[], workspaces = true, cwd = site()) =>
  command(args, { cwd, env: env(workspaces) })
const ok = (...args: string[]) => {
  const run = cli(args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run
}

interface Changing {
  where: string
  mine: Array<{ workspace: { key: string; name: string }; owned: boolean; at: string }>
  others: Array<{ owner: string; workspace?: { key: string; name: string }; at: string }>
}

beforeAll(async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'workspace-drafts-cli-'))
  mkdirSync(site())
  writeFiles(site(), {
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
  writeFileSync(join(site(), 'crombolo.config.ts'), 'export default {}\n')
  writeFileSync(join(root, 'profiles'), `[here]\npath = "${site()}"\n`)
  expect(cli(['types', 'sync']).code).toBe(0)
  for (const name of ['Home', 'About'])
    expect(
      cli(
        [
          'content',
          'new',
          `/${name}`,
          '--type',
          'contentPage',
          '--set',
          `title=${name}`,
          '--publish',
        ],
        false,
      ).code,
    ).toBe(0)
  ok('content', 'update', '/Home', '--set', 'title=Sale on', '--workspace', 'Spring sale')
  ok('content', 'update', '/Home', '--set', 'title=Theirs', '--workspace', 'Summer campaign')
  // Summer campaign is someone else's.
  const db = await connect({ dialect: 'sqlite', file: join(site(), 'site.sqlite') })
  try {
    const repo = new WorkspaceRepository(db)
    const theirs = (await repo.all()).find((w) => w.name === 'Summer campaign')
    await repo.setOwner(theirs?.id as number, '0b0b0b0b-0000-4000-8000-000000000001')
  } finally {
    await db.close()
  }
}, 120_000)
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('workspace list --page (story 784)', () => {
  test('lists the person’s own that change the page and who else is, as JSON', () => {
    const answer = JSON.parse(
      ok('workspace', 'list', '--page', '/Home', '-o', 'json').out,
    ) as Changing
    expect(answer.mine.map((d) => [d.workspace.name, d.owned])).toEqual([['Spring sale', true]])
    // The command line acts as an administrator, who may open every workspace.
    expect(answer.others.map((d) => d.workspace?.name)).toEqual(['Summer campaign'])
    expect(answer.others[0]?.owner).toBe('someone')
    expect(Number.isNaN(Date.parse(answer.mine[0]?.at as string))).toBe(false)
  }, 120_000)

  test('says each in text, and that nothing changes a page none does', () => {
    const run = ok('workspace', 'list', '--page', '/Home')
    expect(run.out).toMatch(/Spring sale\s+yours\s+\d{4}-\d\d-\d\d \d\d:\d\d/)
    expect(run.out).toMatch(/Summer campaign\s+someone\s+\d{4}/)
    expect(ok('workspace', 'list', '--page', '/About').out).toContain(
      'No workspace changes this page.',
    )
    const missing = cli(['workspace', 'list', '--page', '/Nowhere'])
    expect(missing.code).toBe(5)
  }, 120_000)

  test('the same through a profile', () => {
    const answer = JSON.parse(
      cli(['workspace', 'list', '--page', '/Home', '--profile', 'here', '-o', 'json'], true, root)
        .out,
    ) as Changing
    expect(answer.mine.map((d) => d.workspace.name)).toEqual(['Spring sale'])
    expect(answer.others.map((d) => d.workspace?.name)).toEqual(['Summer campaign'])
  }, 120_000)
})
