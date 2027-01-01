/** Story 954: what upgrading a site that had been worked in showed, each by its fewest steps. */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { upgradedSchema } from '../packages/cli/src/support/describe.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const plain = pageType({
  name: 'Plain',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`

describe('a site that has been worked in', () => {
  let here: LocalSite
  const hosted = {
    NODE_ENV: 'production',
    CROMBOLO_CLI_ACCESS: 'open',
    CROMBOLO_SCHEMA_WRITABLE: 'true',
  }
  const ok = (...args: string[]) => {
    const done = cliLive(here, args, hosted)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }
  beforeAll(() => {
    here = localSite('lived-in-faults')
    writeFiles(here.dir, { 'components/content-types/plain.type.ts': PAGE })
    ok('types', 'sync')
  }, 90_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('has its types changed in a workspace in production, where Main’s need a new version', () => {
    ok('workspace', 'open', 'Places')
    const added = ['types', 'property', 'add', 'plain', 'place', '--type', 'textstring']
    ok(...added, '--workspace', 'Places')
    expect(ok('types', 'show', 'plain', '--workspace', 'Places')).toContain('place')
    const inMain = cliLive(here, added, hosted)
    expect(inMain.code).not.toBe(0)
    expect(inMain.out + inMain.err).toContain('but their version is still')
  }, 90_000)

  test('has none changed in a workspace where they change only with a deploy', () => {
    const added = ['types', 'property', 'add', 'plain', 'away', '--type', 'textstring']
    const refused = cliLive(here, [...added, '--workspace', 'Places'], {
      ...hosted,
      CROMBOLO_SCHEMA_WRITABLE: 'false',
    })
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.out + refused.err).toContain("kept with this site's files")
  }, 90_000)

  test('goes on being worked in once a workspace that changed its types is published', () => {
    ok('content', 'new', '/First', '--type', 'plain', '--set', 'title=First')
    ok('content', 'update', '/First', '--set', 'title=Here', '--workspace', 'Places')
    ok('workspace', 'publish', 'Places', '--yes')
    ok('workspace', 'open', 'After')
    ok('content', 'update', '/First', '--set', 'title=After', '--workspace', 'After')
    ok('workspace', 'publish', 'After', '--yes')
  }, 90_000)
})

test('types with a problem each are mended one by one, by the command each is named with', () => {
  const site = localSite('several-problems')
  const run = (...args: string[]) => cliLive(site, args)
  const page = (alias: string) => `import { pageType } from '@crombolo/crombolo/schema'
import { hero } from './hero.type.ts'

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  compositions: [hero],
  properties: {},
})
`
  try {
    writeFiles(site.dir, {
      'components/content-types/hero.type.ts': `import { composition, textstring } from '@crombolo/crombolo/schema'

export const hero = composition({
  name: 'Hero',
  variesByCulture: true,
  properties: { words: { type: textstring, name: 'Words', variesByCulture: true } },
})
`,
      'components/content-types/first.type.ts': page('first'),
      'components/content-types/second.type.ts': page('second'),
    })
    const named = run('types', 'check')
    expect(named.out).toContain('crombolo types update first')
    expect(named.out).toContain('crombolo types update second')
    const alone = run('types', 'update', 'first', '--vary-by-culture')
    expect(alone.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(alone.out + alone.err).toContain('--no-apply')
    const one = run('types', 'update', 'first', '--vary-by-culture', '--no-apply')
    expect(one.code, one.out + one.err).toBe(0)
    const added = run('types', 'update', 'first', '--no-vary-by-culture', '--no-apply')
    expect(added.code).toBe(ERROR_KINDS.refused.exitCode)
    const both = run('types', 'update', 'second', '--vary-by-culture')
    expect(both.code, both.out + both.err).toBe(0)
    expect(run('types', 'check').code).toBe(0)
  } finally {
    rmSync(site.dir, { recursive: true, force: true })
  }
}, 90_000)

test('a command that opens the database as another lets it go waits for it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-opened-'))
  const file = join(dir, 'site.sqlite')
  try {
    await (await connect({ dialect: 'sqlite', file })).close()
    // As the last connection does while it closes: the file is locked against being opened.
    const other = Bun.spawn(
      [
        process.execPath,
        '-e',
        `const db = new (require('bun:sqlite').Database)(${JSON.stringify(file)})
db.exec('PRAGMA locking_mode = EXCLUSIVE')
db.exec('BEGIN EXCLUSIVE')
db.exec('CREATE TABLE held (id INTEGER)')
console.log('held')
setTimeout(() => { db.exec('COMMIT'); db.close() }, 700)`,
      ],
      { stdout: 'pipe' },
    )
    await other.stdout.getReader().read()
    const db = await connect({ dialect: 'sqlite', file })
    await db.close()
    expect(await other.exited).toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an upgrade that changes no types says that they are up to date', () => {
  expect(upgradedSchema(null)).toBe('up to date')
  expect(upgradedSchema({ action: 'applied', version: '2.0.0', revision: '0' })).toBe(
    'applied 2.0.0+0',
  )
})
