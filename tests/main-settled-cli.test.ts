/** Story 1121 at the command line: an upgrade says what it will move out of Main, and moves it. */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  connect,
  currentSchemaState,
  type Db,
  DocumentRepository,
  UserRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { command } from './support/command.ts'
import { timeHeldInWorkspace, timesInMain } from './support/page-times.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PAGE = '00000000-0000-4000-8000-00000000000'
let site: string
const ok = (args: string[], stdin?: string) => {
  const run = command(args, {
    cwd: site,
    ...(stdin === undefined ? {} : { stdin }),
    env: {
      ...process.env,
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: 'site.sqlite',
      CROMBOLO_MEDIA_DIR: 'media',
      CROMBOLO_COMPONENTS_DIR: 'components',
      CROMBOLO_SCHEMA_DIR: 'schema',
      CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
      CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
      CROMBOLO_LOG_TO_CONSOLE: 'false',
    },
  })
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const json = <T>(...args: string[]) => JSON.parse(ok([...args, '-o', 'json'])) as T
const database = async <T>(work: (db: Db) => Promise<T>) => {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'main-settled-cli-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  ok(['types', 'sync'])
}, 180_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

test('upgrade check and --plan say how many drafts and times move, and upgrade moves them', async () => {
  aboutMain('1123')
  await database(async (db) => {
    const type = await db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select('n.unique_id')
      .where('t.alias', '=', 'contentPage')
      .executeTakeFirstOrThrow()
    const admin = await new UserRepository(db).byEmail('admin@crombolo.local')
    const users = [admin?.id as number, undefined]
    const { version, revision } = await currentSchemaState(db)
    const repo = new DocumentRepository(db, { nodeState: { version, revision } })
    for (const [n, userId] of users.entries()) {
      const input = (value: string) => ({
        key: `${PAGE}${n}`,
        contentTypeKey: String(type.unique_id),
        parentKey: null,
        userId,
        values: [{ alias: 'title', culture: null, segment: null, value }],
        variants: [{ culture: null, segment: null, name: `Page ${n}` }],
      })
      await repo.create(input('live'))
      await repo.publish(input('').key, null)
      await repo.update(input('draft'), { answer: false })
    }
    await timesInMain(db, `${PAGE}0`, { unpublish: '2099-02-01T09:00:00Z' })
    const old = await new WorkspaceRepository(db).open({
      name: 'Old',
      ownerKey: String(admin?.key),
    })
    await timeHeldInWorkspace(db, old.key, `${PAGE}1`, '2099-03-01T09:00:00Z')
  })
  const drafts = { drafts: 2, workspaces: 2, scheduled: 1 }
  const off = { name: 'Page 1', does: 'publish', at: '2099-03-01T09:00:00.000Z', workspace: 'Old' }
  expect(json('upgrade', 'check')).toMatchObject({ drafts, timesOff: [off] })
  const said = ok(['upgrade', 'check'])
  expect(said).toContain('moves 2 drafts in Main into 2 workspaces')
  expect(said).toContain('makes 1 scheduled change of the times')
  expect(said).toContain('"Page 1" in the workspace "Old" was to go live on 2099-03-01 09:00 UTC')
  expect(json('upgrade', '--plan')).toMatchObject({ plan: { drafts } })
  expect(json('upgrade', '--backup-taken')).toMatchObject({
    changed: true,
    drafts: { moved: 2, workspaces: [expect.any(String), expect.any(String)], left: [] },
    timesOff: [off],
  })
  expect(json('upgrade', 'check')).toMatchObject({
    drafts: { drafts: 0, workspaces: 0, scheduled: 0 },
    timesOff: [],
  })
  expect(ok(['changes', '--state', 'scheduled'])).toContain('2099-02-01T09:00')
  const listed = ok(['workspace', 'list'])
  expect(listed).toContain("'s drafts, ")
  expect(listed).toContain('Drafts of people who have left')
}, 180_000)
