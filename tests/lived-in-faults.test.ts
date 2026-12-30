/** Story 954: what upgrading a site that had been worked in showed, each by its fewest steps. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { upgradedSchema } from '../packages/cli/src/support/describe.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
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
    const done = cli(here, args, hosted)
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
    const inMain = cli(here, added, hosted)
    expect(inMain.code).not.toBe(0)
    expect(inMain.out + inMain.err).toContain('without a new version')
  }, 90_000)

  test('has none changed in a workspace where they change only with a deploy', () => {
    const added = ['types', 'property', 'add', 'plain', 'away', '--type', 'textstring']
    const refused = cli(here, [...added, '--workspace', 'Places'], {
      ...hosted,
      CROMBOLO_SCHEMA_WRITABLE: 'false',
    })
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.out + refused.err).toContain("kept with this site's files")
  }, 90_000)

  test('goes on being worked in once a workspace that changed its types is published', () => {
    ok('content', 'new', '/First', '--type', 'plain', '--set', 'title=First', '--publish')
    ok('content', 'update', '/First', '--set', 'title=Here', '--workspace', 'Places')
    ok('workspace', 'publish', 'Places', '--yes')
    ok('workspace', 'open', 'After')
    ok('content', 'update', '/First', '--set', 'title=After', '--workspace', 'After')
    ok('workspace', 'publish', 'After', '--yes')
  }, 90_000)
})

test('an upgrade that changes no types says that they are up to date', () => {
  expect(upgradedSchema(null)).toBe('up to date')
  expect(upgradedSchema({ action: 'applied', version: '2.0.0', revision: '0' })).toBe(
    'applied 2.0.0+0',
  )
})
