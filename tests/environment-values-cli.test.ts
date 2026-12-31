/**
 * Story 387 from the command line: `content update … --set title@production=…` sets
 * one environment's value, and a content file's `"title@production"` does too, the
 * shared value left as it was. A property that does not vary by environment refuses one.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, type Db, DocumentRepository } from '@crombolo/data'
import { seedKey } from '@crombolo/server'
import { commandLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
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

function cli(args: string[]) {
  return commandLive(args, { cwd: site, env: env() })
}

/** Each of a page's title values, by the environment it is for: the shared one under "". */
async function titles(
  key: string,
  kind: 'document' | 'element' | 'media' = 'document',
): Promise<Record<string, unknown>> {
  const db: Db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    const doc = await new DocumentRepository(db, {
      nodeState: { version: '1.0.0', revision: '0' },
      kind,
    }).byKey(key)
    return Object.fromEntries(
      (doc?.values ?? [])
        .filter((v) => v.alias === 'title')
        .map((v) => [v.environment ?? '', v.value]),
    )
  } finally {
    await db.close()
  }
}

/** Every title it has made another, in Main. */
async function changeAll(key: string, kind: 'document' | 'element' | 'media') {
  const db: Db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    const repo = new DocumentRepository(db, {
      nodeState: { version: '1.0.0', revision: '0' },
      kind,
    })
    const item = await repo.byKey(key)
    if (!item) throw new Error(`Nothing has the key ${key}`)
    await repo.update({
      key,
      contentTypeKey: item.contentTypeKey,
      parentKey: item.parentKey,
      values: item.values.map((v) => (v.alias === 'title' ? { ...v, value: 'Changed' } : v)),
      variants: item.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    })
  } finally {
    await db.close()
  }
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'environment-values-cli-'))
  writeFiles(site, {
    'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'

export const settings = siteSettings({ version: '1.0.0', environments: ['staging', 'production'] })
`,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByEnvironment: true },
    intro: { type: textstring, name: 'Intro' },
  },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  expect(cli(['types', 'sync']).code).toBe(0)
}, 60_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('a value per environment from the command line', () => {
  test('content update sets one environment’s value, and refuses one where it does not vary', async () => {
    const made = cli(['content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Welcome'])
    expect(made.code, made.err).toBe(0)
    const set = cli(['content', 'update', '/Home', '--set', 'title@production=Live'])
    expect(set.code, set.err).toBe(0)
    expect(await titles(seedKey('content/home'))).toEqual({ '': 'Welcome', production: 'Live' })
    const refused = cli(['content', 'update', '/Home', '--set', 'intro@production=x'])
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).toContain('same in every environment')
    const cleared = cli(['content', 'update', '/Home', '--unset', 'title@production'])
    expect(cleared.code, cleared.err).toBe(0)
    expect(await titles(seedKey('content/home'))).toEqual({ '': 'Welcome' })
  }, 30_000)

  test('a content file sets one environment’s value beside the shared one', async () => {
    writeFiles(site, {
      'content/pages/about.ts': `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  values: { title: 'About', 'title@production': 'About us, live' },
})
`,
    })
    const applied = cli(['site', 'apply'])
    expect(applied.code, applied.err).toBe(0)
    expect(await titles(seedKey('content/about'))).toEqual({
      '': 'About',
      production: 'About us, live',
    })
  }, 30_000)

  test('content export writes each environment’s value, and applied back each is as it was', async () => {
    writeFiles(site, {
      'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title', variesByEnvironment: true } },
})
`,
      'components/media-types/photo.type.ts': `import { imageCropper, mediaType, textstring } from '@crombolo/crombolo/schema'

export const photo = mediaType({
  name: 'Photo',
  allowAtRoot: true,
  properties: {
    umbracoFile: { type: imageCropper, name: 'File' },
    title: { type: textstring, name: 'Title', variesByEnvironment: true },
  },
})
`,
      'content/media/photo.png.ts': `import { media } from '@crombolo/crombolo/content'
import { photo } from '../../components/media-types/photo.type.ts'

export default media(photo, { values: { title: 'Photo', 'title@production': 'Photo, live' } })
`,
      'content/library/quote.ts': `import { element } from '@crombolo/crombolo/content'
import { quote } from '../../components/content-types/quote.type.ts'

export default element(quote, {
  values: { title: 'Quote', 'title@production': 'Quote, live', 'title@staging': 'Quote, test' },
})
`,
    })
    writeFileSync(join(site, 'content/media/photo.png'), PIXEL)
    const synced = cli(['types', 'sync'])
    expect(synced.code, synced.err).toBe(0)
    const applied = cli(['site', 'apply'])
    expect(applied.code, applied.err).toBe(0)
    const items = {
      page: seedKey('content/about'),
      quote: seedKey('library/quote'),
      photo: seedKey('media/photo.png'),
    }
    const held = async () => ({
      page: await titles(items.page),
      quote: await titles(items.quote, 'element'),
      photo: await titles(items.photo, 'media'),
    })
    const before = await held()
    expect(before).toEqual({
      page: { '': 'About', production: 'About us, live' },
      quote: { '': 'Quote', production: 'Quote, live', staging: 'Quote, test' },
      photo: { '': 'Photo', production: 'Photo, live' },
    })
    rmSync(join(site, 'content'), { recursive: true, force: true })
    const exported = cli(['content', 'export', '--all'])
    expect(exported.code, exported.err).toBe(0)
    for (const [key, kind] of [
      [items.page, 'document'],
      [items.quote, 'element'],
      [items.photo, 'media'],
    ] as const)
      await changeAll(key, kind)
    expect((await held()).page).toEqual({ '': 'Changed', production: 'Changed' })
    const back = cli(['site', 'apply', '--resolve-all', 'take-bundle'])
    expect(back.code, back.out + back.err).toBe(0)
    expect(await held()).toEqual(before)
  }, 60_000)
})
