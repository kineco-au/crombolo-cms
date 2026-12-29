/** Story 954: what upgrading a site that had been worked in showed, each by its fewest steps. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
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
  const hosted = { NODE_ENV: 'production', CROMBOLO_CLI_ACCESS: 'open' }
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
})

test('an upgrade that changes no types says that they are up to date', () => {
  expect(upgradedSchema(null)).toBe('up to date')
  expect(upgradedSchema({ action: 'applied', version: '2.0.0', revision: '0' })).toBe(
    'applied 2.0.0+0',
  )
})
