/**
 * A write refused from the command line says nothing was changed, and only that: no "made" or
 * "saved" line first. Pages, Library elements and blocks, each refused for a required value
 * left out when `--publish` would have taken it live, with nothing kept of it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const FILES = {
  'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  properties: { words: { type: textstring, name: 'Words', mandatory: true } },
})
`,
  'components/data-types/quotes.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { quote } from '../content-types/quote.type.ts'

export const quotes = dataType({
  name: 'Quotes',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: quote }],
})
`,
  'components/content-types/profilePage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { quotes } from '../data-types/quotes.type.ts'

export const profilePage = pageType({
  name: 'Profile page',
  allowAtRoot: true,
  properties: {
    town: { type: textstring, name: 'Town', mandatory: true },
    quotes: { type: quotes, name: 'Quotes' },
  },
})
`,
  'components/content-types/profilePage.tsx': 'export default () => <main />\n',
}

describe('a write refused', () => {
  let here: LocalSite
  const run = (...args: string[]) => cli(here, args)
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(0)
    return done
  }
  /** Refused, its only claim that nothing was changed. */
  const refused = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, done.out + done.err).toBe(ERROR_KINDS.refused.exitCode)
    expect(done.err).toContain('Nothing was changed')
    expect(done.out).not.toMatch(/\b(made|saved|changed|published) /)
    return done
  }
  const total = () => JSON.parse(ok('content', 'find', '-o', 'json').out).total as number

  beforeAll(() => {
    here = localSite('content-refused')
    writeFiles(here.dir, FILES)
    ok('types', 'sync')
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('a page is not made, and one made says so with what it holds', () => {
    refused('content', 'new', '/Profile', '--type', 'profilePage', '--publish')
    expect(total()).toBe(0)

    const made = ok(
      ...['content', 'new', '/Profile', '--type', 'profilePage', '--set', 'town=Leith'],
      '--publish',
    )
    expect(made.out).toMatch(/ {2}made {2}\/Profile {2}\(Profile page\)\n {4}town\n {2}published\n/)
    expect(total()).toBe(1)
  }, 60_000)

  test('a page is not saved, nor a block added to it', () => {
    refused('content', 'update', '/Profile', '--unset', 'town', '--publish')
    refused('content', 'block', 'add', '/Profile', 'quotes', '--type', 'quote', '--publish')
    const values = JSON.parse(ok('content', 'show', '/Profile', '-o', 'json').out).values as Array<{
      property: string
      value: unknown
    }>
    expect(values.map((v) => [v.property, v.value])).toEqual([['town', 'Leith']])

    const saved = ok('content', 'update', '/Profile', '--set', 'town=Oban', '--publish')
    expect(saved.out).toMatch(/ {2}saved {2}\/Profile\n {4}town\n {2}published\n/)
  }, 60_000)

  test('a Library element is not made or saved', () => {
    refused('content', 'new', 'library:/Motto', '--type', 'quote', '--publish')
    expect(run('content', 'show', 'library:/Motto').code).toBe(ERROR_KINDS.not_found.exitCode)

    const made = ok('content', 'new', 'library:/Motto', '--type', 'quote', '--set', 'words=Onward')
    expect(made.out).toMatch(/ {2}made {2}library:\/Motto {2}\(Quote\)\n {4}words\n/)
    refused('content', 'update', 'library:/Motto', '--unset', 'words', '--publish')
    const saved = ok('content', 'update', 'library:/Motto', '--set', 'words=Up', '--publish')
    expect(saved.out).toMatch(/ {2}saved {2}library:\/Motto\n {4}words\n {2}published\n/)
  }, 60_000)
})
