/**
 * Story 537: a site made from a template is started with a plain `crombolo start`. Its first
 * start applies the content files, published, as `--bundle .  --publish` would; after that only
 * `--bundle .` applies them, so a site edited in the back office is never written over.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, DocumentRepository } from '@crombolo/data'
import { seedKey } from '@crombolo/server'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
let site: string

const env = () => ({
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
  CROMBOLO_MEDIA_DIR: join(site, 'media'),
  CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
  CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_LOG_TO_CONSOLE: 'false',
})

const page = (title: string) =>
  `import { page } from '@crombolo/crombolo/content'\nimport { contentPage } from '../../components/content-types/contentPage.type.ts'\n\nexport default page(contentPage, {\n  values: {\n    title: '${title}',\n  },\n})\n`

const writePage = (title: string) => {
  mkdirSync(join(site, 'content', 'pages'), { recursive: true })
  writeFileSync(join(site, 'content', 'pages', 'team.ts'), page(title))
}

/** A plain `crombolo start`, until its banner is out; the banner. */
async function start(): Promise<string> {
  const proc = Bun.spawn(['bun', BIN, 'start'], {
    cwd: site,
    env: { ...env(), NODE_ENV: 'production', PORT: '0' },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const decoder = new TextDecoder()
  let banner = ''
  const timer = setTimeout(() => proc.kill(), 60_000)
  for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
    banner += decoder.decode(chunk)
    if (banner.includes('└─')) break
  }
  clearTimeout(timer)
  proc.kill()
  await proc.exited
  return banner
}

const team = async () => {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    const doc = await new DocumentRepository(db, {
      nodeState: { version: '1.0.0', revision: '0' },
    }).byKey(seedKey('content/team'))
    return {
      title: doc?.values.find((v) => v.alias === 'title')?.value,
      published: doc?.published ?? false,
    }
  } finally {
    await db.close()
  }
}

beforeAll(() => {
  site = mkdtempSync(join(process.cwd(), 'output', 'cli-first-start-'))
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
}, 60_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('a plain crombolo start (story 537)', () => {
  test("applies a new site's content files, published, on its first start only", async () => {
    writePage('Team')
    const first = await start()
    expect(first).toMatch(/bundle\s+\S+: 1 created.*1 published/)
    expect(await team()).toEqual({ title: 'Team', published: true })

    writePage('The team')
    const second = await start()
    expect(second).not.toMatch(/bundle\s/)
    expect((await team()).title).toBe('Team')
  }, 120_000)
})
