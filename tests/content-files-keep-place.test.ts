/** Story 1085: a branch written as content files and applied again stays where it is on the site. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { command } from './support/command.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(240_000)

const sites: string[] = []
afterEach(() => {
  for (const site of sites.splice(0)) rmSync(site, { recursive: true, force: true })
})

const S = "from '@crombolo/crombolo/schema'"
const VIEW = "export default ({ model }) => <main>{model.text('title')}</main>\n"

/** Home, with Policies and News below it, and Privacy below Policies. */
function made(below = 'textPage') {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const site = mkdtempSync(join(process.cwd(), 'output', 'content-place-'))
  sites.push(site)
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/clause.type.ts': `import { pageType, textstring } ${S}
export const clause = pageType({ name: 'Clause', properties: { title: { type: textstring, name: 'Title' } } })
`,
    'components/content-types/textPage.type.ts': `import { pageType, textstring } ${S}
import { clause } from './clause.type.ts'
export const textPage = pageType({ name: 'Page', allowAtRoot: true, get allowChildren() { return [textPage, clause] }, properties: { title: { type: textstring, name: 'Title' } } })
`,
    'components/content-types/textPage.tsx': VIEW,
    'components/content-types/clause.tsx': VIEW,
  })
  const env = {
    ...process.env,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
    CROMBOLO_MEDIA_DIR: join(site, 'media'),
    CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
    CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
    CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_LOG_TO_CONSOLE: 'false',
  }
  const run = (...args: string[]) => {
    const done = command(args, { cwd: site, env })
    return { code: done.code, out: done.out + done.err }
  }
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, done.out).toBe(0)
    return done.out
  }
  const page = (path: string, type = 'textPage') =>
    ok('content', 'new', path, '--type', type, '--set', 'title=First', '--publish')
  ok('types', 'sync')
  page('/Home')
  page('/Home/News')
  page('/Home/Policies')
  page('/Home/Policies/Privacy', below)
  const title = (path: string) =>
    JSON.parse(ok('content', 'show', path, '-o', 'json')).values.find(
      (v: { property: string }) => v.property === 'title',
    )?.value
  return { site, ok, title }
}

const APPLY = ['site', 'apply', '--resolve-all=take-bundle', '--publish']

describe('a branch as content files', () => {
  test('applied again and again, stays under the page it is under', () => {
    const s = made()
    s.ok('content', 'export', '--root', '/Home/Policies')
    for (const now of ['Second', 'Third']) {
      s.ok('content', 'update', '/Home/Policies/Privacy', '--set', `title=${now}`, '--publish')
      expect(s.ok(...APPLY)).not.toContain('@parent')
      expect(s.title('/Home/Policies/Privacy')).toBe('First')
    }
  })

  test('taken into a workspace, stays there too once it is published', () => {
    const s = made()
    s.ok('content', 'export', '--root', '/Home/Policies')
    s.ok('content', 'update', '/Home/Policies/Privacy', '--set', 'title=Second', '--publish')
    s.ok(...APPLY, '--workspace', 'Policies')
    s.ok('workspace', 'publish', 'Policies')
    expect(s.title('/Home/Policies/Privacy')).toBe('First')
    s.ok(...APPLY)
    expect(s.title('/Home/Policies/Privacy')).toBe('First')
  })

  test('is taken though its top page may not be at the top of a site', () => {
    const s = made('clause')
    s.ok('content', 'export', '--root', '/Home/Policies/Privacy')
    s.ok('content', 'update', '/Home/Policies/Privacy', '--set', 'title=Second', '--publish')
    s.ok(...APPLY)
    expect(s.title('/Home/Policies/Privacy')).toBe('First')
  })

  test('a page whose file is moved out of its parent’s folder moves, as that parent is a file too', () => {
    const s = made()
    s.ok('content', 'export', '--root', '/Home')
    s.ok(...APPLY)
    const pages = join(s.site, 'content/pages')
    expect(existsSync(join(pages, 'home/news.ts'))).toBe(true)
    renameSync(join(pages, 'home/news.ts'), join(pages, 'news.ts'))
    s.ok('content', 'export', '--root', '/Home/News')
    s.ok(...APPLY)
    expect(s.title('/News')).toBe('First')
  })
})
