/** A new site's first content brings a language and what is written in it together (story 1119). */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { connect, DocumentRepository, LanguageRepository } from '@crombolo/data'
import { seedKey } from '@crombolo/server'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

let site: string
beforeAll(() => {
  site = mkdtempSync(join(process.cwd(), 'output', 'first-start-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true })
export const daDK = language({ iso: 'da-DK', name: 'Danish' })
`,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'content/pages/home.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  name: { 'en-US': 'Home', 'da-DK': 'Hjem' },
  values: { 'en-US': { title: 'Hello' }, 'da-DK': { title: 'Hej' } },
})
`,
  })
})
afterAll(() => rmSync(site, { recursive: true, force: true }))

test('start --bundle on a new site makes the language and publishes its content', async () => {
  const file = join(site, 'site.sqlite')
  const proc = Bun.spawn(
    ['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), 'start', '--bundle', '.'],
    {
      cwd: site,
      env: {
        ...process.env,
        CROMBOLO_DB: 'sqlite',
        CROMBOLO_SQLITE_FILE: file,
        CROMBOLO_MEDIA_DIR: join(site, 'media'),
        CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
        CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
        CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
        CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
        CROMBOLO_LOG_TO_CONSOLE: 'false',
        NODE_ENV: 'production',
        PORT: '0',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const timer = setTimeout(() => proc.kill(), 60_000)
  let banner = ''
  const decoder = new TextDecoder()
  for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
    banner += decoder.decode(chunk)
    if (banner.includes('└─')) break
  }
  clearTimeout(timer)
  proc.kill()
  await proc.exited
  const said = banner + (await new Response(proc.stderr).text())
  const db = await connect({ dialect: 'sqlite', file })
  try {
    expect((await new LanguageRepository(db).all()).map((l) => l.isoCode).sort(), said).toEqual([
      'da-DK',
      'en-US',
    ])
    const home = await new DocumentRepository(db, {
      nodeState: { version: '1.0.0', revision: '0' },
    }).byKey(seedKey('content/home'))
    expect(home?.published, said).toBe(true)
    expect(home?.variants.map(({ culture, name }) => [culture, name]).sort()).toEqual([
      ['da-DK', 'Hjem'],
      ['en-US', 'Home'],
    ])
  } finally {
    await db.close()
  }
}, 90_000)
