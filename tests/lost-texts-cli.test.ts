/** Story 924: `crombolo` names a workspace's file whose text is lost, refuses to publish it, and puts it back. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, fileHash, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { command } from './support/command.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const VIEW = 'components/content-types/contentPage.tsx'
const SALE = 'export default () => <main>Sale</main>\n'
let site: string

const cli = (...args: string[]) =>
  command(args, {
    cwd: site,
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
      CROMBOLO_WORKSPACES: 'true',
      CROMBOLO_SCHEMA_WRITABLE: 'true',
    },
  })

beforeAll(async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'lost-texts-cli-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    [VIEW]: 'export default () => <main />\n',
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  expect(cli('types', 'sync').code).toBe(0)
  const opened = cli('workspace', 'open', 'Spring sale')
  expect(opened.code, opened.out + opened.err).toBe(0)
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    const own = (await new WorkspaceRepository(db).all()).find((w) => w.name === 'Spring sale')
    await new WorkspaceFileRepository(db).write(Number(own?.id), VIEW, SALE, 'none')
    await db.q.deleteFrom('file_blob').where('hash', '=', fileHash(SALE)).execute()
  } finally {
    await db.close()
  }
}, 120_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('a file whose text is lost, from the command line', () => {
  test('is named by health and diff, not published, and put back by undo', () => {
    const said = `The text of ${VIEW}`
    const health = cli('health', '--group', 'content')
    expect(health.out + health.err).toContain(`${said} in the workspace "Spring sale" is lost`)
    const diff = cli('workspace', 'diff', 'Spring sale')
    expect(diff.out).toContain(`lost  ${said} is lost`)
    const published = cli('workspace', 'publish', 'Spring sale', '--yes')
    expect(published.code).not.toBe(0)
    expect(published.out + published.err).toContain(`${said} is lost`)
    const undone = cli('workspace', 'undo', 'Spring sale', VIEW)
    expect(undone.code, undone.out + undone.err).toBe(0)
    expect(cli('workspace', 'diff', 'Spring sale').out).not.toContain(VIEW)
    expect(cli('health', '--group', 'content').out).not.toContain(said)
  }, 120_000)
})
