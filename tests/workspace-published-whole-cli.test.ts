/**
 * Story 793 at the command line: pages go live with their workspace, one taken down is brought
 * back, and a merge says what goes live, comes down and stays down.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, type Db } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { command } from './support/command.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

let site: string
const cli = (args: string[]) => commandLive(args, place())
const unpublished = (args: string[]) => command(args, place())
const place = () => ({
  cwd: site,
  env: {
    ...process.env,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_SQLITE_FILE: 'site.sqlite',
    CROMBOLO_MEDIA_DIR: 'media',
    CROMBOLO_COMPONENTS_DIR: 'components',
    CROMBOLO_SCHEMA_DIR: 'schema',
    CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_LOG_TO_CONSOLE: 'false',
  },
})
const ok = (...args: string[]) => {
  const run = cli(args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const IN = ['--workspace', 'Spring']
const state = (page: string, ...more: string[]) =>
  json<{ variants: Array<{ state: string }> }>('content', 'show', page, ...more).variants[0]?.state
const database = async <T>(work: (db: Db) => Promise<T>) => {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}
type Goes = Record<'goesLive' | 'comesDown' | 'staysDown' | 'scheduled', Array<{ name: string }>>
const named = (goes: Goes) => ({
  goesLive: goes.goesLive.map((p) => p.name).sort(),
  comesDown: goes.comesDown.map((p) => p.name),
  staysDown: goes.staysDown.map((p) => p.name),
})

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'published-whole-cli-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/promo.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const promo = blockType({
  name: 'Promo',
  allowInLibrary: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  ok('types', 'sync')
  for (const page of ['/Home', '/About', '/Old', '/Back'])
    ok('content', 'new', page, '--type', 'contentPage')
  for (const page of ['/Old', '/Back']) ok('content', 'unpublish', page)
  ok('content', 'new', 'library:/Banner', '--type', 'promo')
  ok('content', 'unpublish', 'library:/Banner')
  ok('workspace', 'open', 'Spring')
}, 180_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('a workspace published whole, at the command line (story 793)', () => {
  test('publish and bring-back both set a page to go live, and say one already live is', () => {
    for (const page of ['/Home', 'library:/Banner']) {
      const says = page === '/Home' ? 'already live' : 'Banner'
      expect(ok('content', 'publish', page, ...IN)).toContain(says)
    }
    ok('content', 'update', '/Home', '--set', 'title=New', ...IN)
    ok('content', 'unpublish', '/About', ...IN)
    ok('content', 'update', '/Old', '--set', 'title=New', ...IN)
    ok('content', 'new', '/Offers', '--type', 'contentPage', ...IN)
    const made = cli(['content', 'unpublish', '/Offers', ...IN])
    expect(made.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(made.err).toContain('goes live with it')
    expect(
      json<{ name: string; workspace: string }>('content', 'bring-back', '/Back', ...IN),
    ).toMatchObject({ name: 'Back', workspace: 'Spring' })
    expect(state('/Back', ...IN)).toBe('Published')
    expect(state('/Back')).toBe('Draft')
    const missing = unpublished(['content', 'bring-back', '/Back'])
    expect(missing.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 180_000)

  test('a dry run says what goes live, comes down and stays down, and changes nothing', () => {
    const says = ok('workspace', 'publish', 'Spring', '--dry-run')
    expect(says).toMatch(/goes live .*Back/)
    expect(says).toMatch(/comes down +About/)
    expect(says).toMatch(/stays down +Old/)
    const expected = {
      goesLive: ['Back', 'Banner', 'Home', 'Offers'],
      comesDown: ['About'],
      staysDown: ['Old'],
    }
    expect(named(json<Goes>('workspace', 'publish', 'Spring', '--dry-run'))).toEqual(expected)
    expect(state('/About')).toBe('Published')
    expect(named(json<Goes>('workspace', 'publish', 'Spring', '--yes'))).toEqual(expected)
    expect([state('/Home'), state('/Back'), state('/Offers')]).toEqual(Array(3).fill('Published'))
    expect([state('/About'), state('/Old')]).toEqual(['Draft', 'Draft'])
  }, 180_000)

  test('once published it is not there to discard, and work in its name opens another (story 1330)', () => {
    const run = cli(['workspace', 'discard', 'Spring', '--yes'])
    expect(run.code, run.out + run.err).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run.err).toContain('no open workspace "Spring"')
    const live = json<{ workspace?: string }>('content', 'show', '/Home')
    ok('content', 'update', '/Home', '--set', 'title=More', ...IN)
    expect(json<{ workspace?: string }>('content', 'show', '/Home')).toEqual(live)
    expect(named(json<Goes>('workspace', 'publish', 'Spring', '--dry-run')).goesLive).toEqual([
      'Home',
    ])
  }, 120_000)

  test('upgrade check counts the workspaces whose saved pages go live now', async () => {
    ok('content', 'update', '/Home', '--set', 'title=Later', '--workspace', 'Summer')
    const { key } = json<{ key: string }>('content', 'show', '/Home')
    await database((db) =>
      db.q
        .updateTable('workspace')
        .set({ now_live: JSON.stringify({ pages: [key] }) })
        .where('name', '=', 'Summer')
        .execute(),
    )
    const answered = cli(['upgrade', 'check', '-o', 'json'])
    expect(JSON.parse(answered.out).nowLive).toEqual([{ workspace: 'Summer', pages: ['Home'] }])
    expect(cli(['upgrade', 'check']).out).toContain('Summer')
  }, 120_000)
})
