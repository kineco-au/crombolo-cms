/**
 * Story 1221 from the command line, between two sites in folders: a public file is added, replaced
 * and removed in a workspace, and `workspace push` and `pull` bring the bytes the other site lacks.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import { connect, UserGroupRepository } from '@crombolo/data'
import { codePathOf, publicPathOf } from '../packages/cli/src/support/public-file-path.ts'
import { command } from './support/command.ts'
import { ownSettings } from './support/own-settings.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(240_000)

const FIRST = new Uint8Array([0x89, 0xff, 0xfe, 0, 1])
const SECOND = new Uint8Array([0x89, 0xff, 0xfe, 0, 2])
const THIRD = new Uint8Array([0x89, 0xff, 0xfe, 0, 3])
/** In neither site's `public/`, where it would be found and not sent. */
const FOURTH = new Uint8Array([0x1f, 0x8b, 0xff, 0xfe, 4])

let root: string
const at = (site: string, ...path: string[]) => join(root, site, ...path)
const put = (site: string, path: string, bytes: Uint8Array) => {
  mkdirSync(dirname(at(site, path)), { recursive: true })
  writeFileSync(at(site, path), bytes)
}
const bytesAt = (site: string, path: string) =>
  existsSync(at(site, path)) ? new Uint8Array(readFileSync(at(site, path))) : undefined
const env = () => ({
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
  CROMBOLO_SCHEMA_WRITABLE: 'true',
})

const cli = (site: string, ...args: string[]) => {
  const { code, out, err } = command(args, {
    cwd: at(site),
    env: env(),
  })
  return { code, out, all: out + err }
}
const ok = (site: string, ...args: string[]) => {
  const run = cli(site, ...args)
  expect(run.code, `${args.join(' ')}\n${run.all}`).toBe(0)
  return run.out
}
const files = (site: string, workspace: string) =>
  (
    JSON.parse(ok(site, 'workspace', 'diff', workspace, '-o', 'json')) as {
      files: Array<{ path: string }>
    }
  ).files
    .map((f) => f.path)
    .sort()

const mayInstallCode = async (site: string) => {
  const db = await connect({ dialect: 'sqlite', file: at(site, 'site.sqlite') })
  const groups = new UserGroupRepository(db)
  const admin = await groups.byAlias('admin')
  if (!admin) throw new Error('no admin group')
  const permissions = [...admin.permissions, RemotePermissions.InstallCode]
  await groups.save({ ...admin, permissions })
  await db.close()
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'public-files-cli-'))
  writeFiles(at('a'), {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'crombolo.config.ts': "export default { siteName: 'a.example' }\n",
    '.env': ownSettings(env()),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
    }),
  })
  put('a', 'public/images/logo.png', FIRST)
  put('a', 'public/old.png', FIRST)
  ok('a', 'types', 'sync')
  cpSync(at('a'), at('b'), { recursive: true })
  writeFileSync(at('b', 'crombolo.config.ts'), "export default { siteName: 'b.example' }\n")
  writeFileSync(
    join(root, 'profiles'),
    ['a', 'b'].map((n) => `[${n}]\npath = "${at(n)}"\n`).join('\n'),
  )
}, 120_000)
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

test.each([
  ['logo.png', 'images/logo.png', 'images/logo.png'],
  ['logo.png', '/public/images/logo.png', 'images/logo.png'],
  ['public/fonts/a.woff2', undefined, 'fonts/a.woff2'],
  ['/site/public/fonts/a.woff2', undefined, 'fonts/a.woff2'],
  ['../elsewhere/a.woff2', undefined, 'a.woff2'],
  ['design/a.woff2', undefined, 'a.woff2'],
])('%s, as %p, is put at %p', (file, given, path) => {
  expect(publicPathOf(file, given, '/site')).toBe(path)
})

test.each([
  ['crm.tgz', 'bundles/crm.tgz', 'bundles/crm.tgz'],
  ['crm.tgz', './bundles/crm.tgz', 'bundles/crm.tgz'],
  ['bundles/crm.tgz', undefined, 'bundles/crm.tgz'],
  ['/site/package.json', undefined, 'package.json'],
  ['../elsewhere/crm.tgz', undefined, 'crm.tgz'],
])('%s of the site’s code, as %p, is put at %p', (file, given, path) => {
  expect(codePathOf(file, given, '/site')).toBe(path)
})

describe('public files from the command line', () => {
  test('one is added, one replaced and one removed, and all three go to the other site', () => {
    ok('a', 'workspace', 'open', 'Pictures')
    put('a', 'design/new.png', SECOND)
    const set = (...args: string[]) => ok('a', 'workspace', 'public', 'set', 'Pictures', ...args)
    expect(set('design/new.png', '--as', 'images/logo.png')).toContain('replaced images/logo.png')
    put('a', 'design/film.mp4', THIRD)
    expect(set('design/film.mp4')).toContain('added film.mp4')
    expect(set('design/film.mp4')).toContain('is that file already')
    expect(ok('a', 'workspace', 'public', 'remove', 'Pictures', 'old.png')).toContain(
      'removed old.png',
    )
    const missing = cli('a', 'workspace', 'public', 'remove', 'Pictures', 'never.png')
    expect(missing.all).toContain('There is no public file never.png.')
    const changed = ['public/film.mp4', 'public/images/logo.png', 'public/old.png']
    expect(files('a', 'Pictures')).toEqual(changed)
    expect(bytesAt('a', 'public/images/logo.png')).toEqual(FIRST)

    const dry = ok('a', 'workspace', 'push', 'Pictures', '--to', 'b', '--editable')
    expect(dry).not.toContain('public file')
    // One the other site has already, under another name, isn't sent.
    put('b', 'public/same.mp4', THIRD)
    const sent = ok('a', 'workspace', 'push', 'Pictures', '--to', 'b', '--editable', '--yes')
    expect(sent).toContain('public file  public/images/logo.png')
    expect(sent).not.toContain('film.mp4')
    expect(files('b', 'Pictures')).toEqual(changed)
    ok('b', 'workspace', 'publish', 'Pictures', '--yes', '--accept-lossy', 'file-removed')
    expect(bytesAt('b', 'public/images/logo.png')).toEqual(SECOND)
    expect(bytesAt('b', 'public/film.mp4')).toEqual(THIRD)
    expect(bytesAt('b', 'public/old.png')).toBeUndefined()
  })

  test('what is published there is brought here with its files', () => {
    put('b', 'design/later.png', new Uint8Array([9, 9, 9]))
    ok('b', 'workspace', 'open', 'Later')
    ok('b', 'workspace', 'public', 'set', 'Later', 'design/later.png')
    const pulled = ok('a', 'workspace', 'pull', 'Later', '--from', 'b', '--yes')
    expect(pulled).toContain('public file  public/later.png')
    expect(files('a', 'Later')).toEqual(['public/later.png'])
    expect(bytesAt('a', 'public/later.png')).toBeUndefined()
    ok('b', 'workspace', 'publish', 'Later', '--yes')
    ok('a', 'workspace', 'discard', 'Later', '--yes')
    // What the first change removes there is gone here too, so nothing is left to accept.
    rmSync(at('a', 'public/old.png'))
    ok('a', 'workspace', 'pull', '--from', 'b', '--publish', '--yes')
    expect(bytesAt('a', 'public/images/logo.png')).toEqual(SECOND)
    expect(bytesAt('a', 'public/later.png')).toEqual(new Uint8Array([9, 9, 9]))
  })

  test('files of the site’s code that aren’t text are set, removed and sent the same way', async () => {
    put('a', 'bundles/old-1.0.0.tgz', FIRST)
    put('b', 'bundles/old-1.0.0.tgz', FIRST)
    put('a', 'design/crm.tgz', FOURTH)
    ok('a', 'workspace', 'open', 'Kept')
    const set = (...args: string[]) => ok('a', 'workspace', 'code', 'set', 'Kept', ...args)
    expect(set('design/crm.tgz', '--as', 'bundles/crm-1.0.0.tgz')).toContain(
      'added bundles/crm-1.0.0.tgz',
    )
    expect(set('design/crm.tgz', '--as', 'bundles/crm-1.0.0.tgz')).toContain('is that file already')
    expect(cli('a', 'workspace', 'code', 'set', 'Kept', 'design/crm.tgz').code).not.toBe(0)
    expect(ok('a', 'workspace', 'code', 'remove', 'Kept', 'bundles/old-1.0.0.tgz')).toContain(
      'removed bundles/old-1.0.0.tgz',
    )
    const changed = ['bundles/crm-1.0.0.tgz', 'bundles/old-1.0.0.tgz']
    expect(files('a', 'Kept').map((path) => path.replace(/^site\//, ''))).toEqual(changed)
    const without = cli('a', 'workspace', 'push', 'Kept', '--to', 'b', '--editable', '--yes')
    expect(without.all).toContain('Install code on this site')
    await mayInstallCode('b')
    // Its bytes went before the refusal, so they aren't sent again.
    const sent = /^ {2}file {2}\S*bundles\/crm-1\.0\.0\.tgz/m
    expect(without.all).toMatch(sent)
    expect(ok('a', 'workspace', 'push', 'Kept', '--to', 'b', '--editable', '--yes')).not.toMatch(
      sent,
    )
    ok('b', 'workspace', 'publish', 'Kept', '--yes', '--accept-lossy', 'file-removed')
    expect(bytesAt('b', 'bundles/crm-1.0.0.tgz')).toEqual(FOURTH)
    expect(bytesAt('b', 'bundles/old-1.0.0.tgz')).toBeUndefined()
  })
})
