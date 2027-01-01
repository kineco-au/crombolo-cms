/**
 * Story 1119: a type made in a workspace here reaches another site through its copy there: sent,
 * published, in that site's files and offered in it. What stands in the way there is said.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { command } from './support/command.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

/** In each site's own settings too, as a shell alone may not name them for another's folder (story 1264). */
const OWN = {
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
}

let root: string
const at = (name: string) => join(root, name)
const cli = (site: string, ...args: string[]) => {
  const { code, out, err } = command(args, {
    cwd: at(site),
    env: {
      ...process.env,
      ...OWN,
      CROMBOLO_MEDIA_DIR: 'media',
      CROMBOLO_COMPONENTS_DIR: 'components',
      CROMBOLO_SCHEMA_DIR: 'schema',
      CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
      CROMBOLO_SCHEMA_WRITABLE: 'true',
    },
  })
  return { code, all: out + err }
}
const ok = (site: string, ...args: string[]) => {
  const run = cli(site, ...args)
  expect(run.code, `${args.join(' ')}\n${run.all}`).toBe(0)
  return run.all
}
const typeFile = (site: string, alias: string) =>
  join(at(site), `components/content-types/${alias}.type.ts`)
const makeHere = (alias: string, workspace: string) =>
  ok(
    'here',
    'types',
    'new',
    'content-type',
    alias,
    '--at-root',
    '--no-view',
    '--workspace',
    workspace,
    '--new',
  )

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'types-to-a-site-'))
  writeFiles(at('here'), {
    '.env': Object.entries(OWN)
      .map(([name, value]) => `${name}=${value}\n`)
      .join(''),
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts':
      "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const contentPage = pageType({ name: 'Page', allowAtRoot: true })\n",
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'crombolo.config.ts': "export default { siteName: 'here.example' }\n",
    'tsconfig.json': JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
    }),
  })
  ok('here', 'types', 'sync')
  for (const other of ['there', 'reviewed']) {
    cpSync(at('here'), at(other), { recursive: true })
    writeFileSync(
      join(at(other), 'crombolo.config.ts'),
      `export default { siteName: '${other}.example' }\n`,
    )
  }
  writeFiles(at('reviewed'), {
    'components/workflows/types.ts': `import { workflow } from '@crombolo/crombolo/schema'

export const types = workflow({
  name: 'Types',
  appliesTo: { kinds: ['types'] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'admin', name: 'Admin', approvers: ['admin'], sendBack: 'editor' }],
})
`,
  })
  ok('reviewed', 'types', 'sync')
  writeFileSync(
    join(root, 'profiles'),
    ['here', 'there', 'reviewed'].map((n) => `[${n}]\npath = "${at(n)}"\n`).join('\n'),
  )
}, 120_000)
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

describe('a type made in a workspace here, published on another site (story 1119)', () => {
  test('is sent, published there, in its files and offered', () => {
    makeHere('article', 'Articles')
    expect(existsSync(typeFile('here', 'article'))).toBe(false)
    const sent = ['workspace', 'push', 'Articles', '--to', 'there', '--editable', '--yes']
    const without = cli('here', ...sent)
    expect(without.code, without.all).not.toBe(0)
    expect(without.all).toContain('needs "Install code on this site"')
    for (const other of ['there', 'reviewed']) {
      const right = ['--permission', 'Crombolo.Remote.InstallCode']
      ok(other, 'users', 'groups', 'new', 'installers', '--name', 'Installers', ...right)
      ok(other, 'users', 'update', 'admin@crombolo.local', '--group', 'installers')
    }
    ok('here', ...sent)
    expect(existsSync(typeFile('there', 'article'))).toBe(false)
    ok('there', 'workspace', 'publish', 'Articles', '--yes')
    expect(readFileSync(typeFile('there', 'article'), 'utf8')).toContain('allowAtRoot: true')
    expect(ok('there', 'types', 'list')).toContain('article')
    ok(
      'there',
      'content',
      'new',
      '/News',
      '--type',
      'article',
      '--set',
      'title=News',
      '--workspace',
      'News',
      '--new',
    )
    expect(existsSync(typeFile('here', 'article'))).toBe(false)
  }, 120_000)

  test('waits for approval where a workflow there names types', () => {
    makeHere('notice', 'Notices')
    ok('here', 'workspace', 'push', 'Notices', '--to', 'reviewed', '--editable', '--yes')
    const refused = cli('reviewed', 'workspace', 'publish', 'Notices', '--yes')
    expect(refused.code, refused.all).not.toBe(0)
    expect(refused.all).toContain('send it for approval')
    ok(
      'reviewed',
      'workspace',
      'publish',
      'Notices',
      '--without-approval',
      '--reason',
      'Agreed',
      '--yes',
    )
    expect(existsSync(typeFile('reviewed', 'notice'))).toBe(true)
  }, 120_000)

  test('is not sent beside a workspace of that name there', () => {
    ok(
      'there',
      'types',
      'new',
      'content-type',
      'flyer',
      '--at-root',
      '--workspace',
      'Offers',
      '--new',
    )
    makeHere('offer', 'Offers')
    const sent = cli('here', 'workspace', 'push', 'Offers', '--to', 'there', '--editable', '--yes')
    expect(sent.code).not.toBe(0)
    expect(sent.all).toContain(
      'A workspace called "Offers" is open there already, so nothing was sent.',
    )
    expect(sent.all).toContain('crombolo workspace rename "Offers" <new-name>')
  }, 120_000)

  test('is a conflict there where the site has another type of that alias', () => {
    writeFiles(at('there'), {
      'components/content-types/event.type.ts':
        "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const event = pageType({ name: 'Their event', allowAtRoot: true })\n",
      'components/content-types/event.tsx': 'export default () => <main>theirs</main>\n',
    })
    ok('there', 'types', 'sync')
    makeHere('event', 'Events')
    ok('here', 'workspace', 'push', 'Events', '--to', 'there', '--editable', '--yes')
    const published = cli('there', 'workspace', 'publish', 'Events', '--yes')
    expect(published.code).not.toBe(0)
    expect(published.all).toContain('was changed in both the workspace and Main')
    expect(readFileSync(typeFile('there', 'event'), 'utf8')).toContain('Their event')
  }, 120_000)
})
