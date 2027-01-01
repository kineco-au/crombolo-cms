/**
 * Story 508: the public package writes a whole site in TypeScript, each definition
 * where the others import it from, and a new site is scaffolded the same way.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SiteFilesError, siteFiles } from '@crombolo/crombolo/transfer'
import { loadSchemaDirectory } from '@crombolo/schema'
import { importBundle } from '@crombolo/transfer'
import {
  ARTICLE,
  convertedContent,
  convertedFiles,
  convertedOptions,
  convertedSet,
  HOME,
} from './fixtures/consumers/converter.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { inWorkspace } from './support/in-main.ts'
import { cli, localSite } from './support/local-site.ts'

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    lib: ['ESNext', 'DOM'],
    target: 'ESNext',
    module: 'Preserve',
    moduleResolution: 'bundler',
    jsx: 'react-jsx',
    jsxImportSource: '@crombolo/crombolo',
    strict: true,
    allowImportingTsExtensions: true,
    noEmit: true,
    types: ['bun'],
  },
  include: ['components', 'schema', 'domains.ts'],
})

/** A site folder holding the converted files and nothing else of its own. */
function converted() {
  const local = localSite('site-files')
  made.push(local.dir)
  rmSync(join(local.dir, 'schema', 'schema.ts'))
  for (const { path, text } of [...convertedFiles(), { path: 'tsconfig.json', text: TSCONFIG }]) {
    mkdirSync(dirname(join(local.dir, path)), { recursive: true })
    writeFileSync(join(local.dir, path), text)
  }
  return local
}

describe('a site written through the public package (story 508)', () => {
  test('puts each definition where the site reads it, in TypeScript', () => {
    const paths = convertedFiles()
      .map((f) => f.path)
      .sort()
    expect(paths).toEqual([
      'components/content-types/heroBlock.tsx',
      'components/content-types/heroBlock.type.ts',
      'components/content-types/homePage.tsx',
      'components/content-types/homePage.type.ts',
      'components/content-types/news/article.tsx',
      'components/content-types/news/article.type.ts',
      'components/content-types/pageMeta.type.ts',
      'components/data-types/articlePicker.type.ts',
      'components/data-types/heroBlocks.type.ts',
      'components/workflows/articleApproval.ts',
      'domains.ts',
      'schema/languages.ts',
      'schema/member-types/customer.type.ts',
      'schema/schema.ts',
      'schema/user-groups/editors.ts',
    ])
    const text = (path: string) => convertedFiles().find((f) => f.path === path)?.text ?? ''
    expect(text('components/content-types/news/article.type.ts')).toContain(
      "import { pageMeta } from '../pageMeta.type.ts'",
    )
    expect(text('components/content-types/homePage.type.ts')).toContain(
      "import { article } from './news/article.type.ts'",
    )
    expect(text('components/content-types/news/article.tsx')).toContain(
      "import type { article } from './article.type.ts'",
    )
  })

  test('loads with no problems, its templates pass the type check, and its bundle applies', async () => {
    const local = converted()
    const loaded = loadSchemaDirectory(local.config.schemaDir, {
      componentsDir: local.config.componentsDir,
    })
    expect(loaded.problems).toEqual([])
    expect(loaded.set.contentTypes.map((t) => t.alias).sort()).toEqual(
      convertedSet()
        .contentTypes.map((t) => t.alias)
        .sort(),
    )
    expect(loaded.set.workflows?.map((w) => w.alias)).toEqual(['articleApproval'])

    const checked = cli(local, ['types', 'check', '--static'])
    expect(checked.code, checked.out + checked.err).toBe(0)

    const h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: local.dir,
        schemaDir: local.config.schemaDir,
        componentsDir: local.config.componentsDir,
        mediaDir: local.config.mediaDir,
      },
    })
    open.push(h)
    const result = await importBundle(h.server.db, convertedContent())
    expect(result.applied).toHaveLength(2)
    const publish = (key: string) =>
      h.call(`${V1}/document/${key}/publish`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ publishSchedules: [{ culture: 'en-US' }] }),
      })
    const home = await publish(HOME)
    expect(home.status, await home.clone().text()).toBe(200)
    // The converted workflow covers the article: it is changed in a workspace (story 669).
    const at = `${BACKOFFICE}/crombolo/api/workspaces`
    const { key } = (await (await h.post(at, { name: 'Article' })).json()) as { key: string }
    const main = inWorkspace(h, key)
    const read = await main.json<{ variants: Array<{ name: string }> }>(`${V1}/document/${ARTICLE}`)
    const variants = read.variants.map((v) => ({ ...v, name: `${v.name} again` }))
    expect((await main.put(`${V1}/document/${ARTICLE}`, { ...read, variants })).status).toBe(200)
    const article = await h.post(`${at}/${key}/publish`, {})
    expect(article.status).toBe(409)
    expect(await article.text()).toContain('A workflow covers this workspace')
    // Nobody here can approve it, which is said by the workflow that covers it.
    const sent = await h.post(`${at}/${key}/send`, { accept: [] })
    expect(sent.status).toBe(409)
    expect(await sent.text()).toContain('Article approval')

    const page = await h.server.fetch(new Request('http://example.test/'))
    const html = await page.text()
    expect(page.status, html.slice(0, 200)).toBe(200)
    expect(html).toContain('<h1>Welcome</h1>')
  }, 180_000)

  test('a set with a problem is refused, with nothing written', () => {
    const set = convertedSet()
    set.version = 'next'
    expect(() => siteFiles(set, convertedOptions())).toThrow(SiteFilesError)
    expect(() => siteFiles(set)).toThrow('is not a dotted number')
  })

  test('a template the caller gives is written as given', () => {
    const own = 'export default () => <main />\n'
    const files = siteFiles(convertedSet(), { templates: { homePage: own } })
    expect(files.find((f) => f.path === 'components/content-types/homePage.tsx')?.text).toBe(own)
  })
})
