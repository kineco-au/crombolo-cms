/**
 * Story 940: `content check` and its repairs from the command line, in a site's folder and against
 * a hosted site. What each kind of damage is has its tests in stored-damage.test.ts.
 */

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { connect, type Db, NodeRepository } from '@crombolo/data'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { damage } from './support/damage.ts'
import { dialectUnderTest } from './support/db.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const FOUND = OUTCOMES.problems_found.code
const nodeOf = async (db: Db, name: string) => {
  const row = await db.q
    .selectFrom('node')
    .select('unique_id')
    .where('text', '=', name)
    .executeTakeFirstOrThrow()
  const node = await new NodeRepository(db).byKey(String(row.unique_id))
  if (!node) throw new Error(`There is no ${name}.`)
  return node
}
const mark = (db: Db, on: boolean) => String(db.dialect.boolValue(on))

/** Commands run in a folder have a SQLite file of their own, whichever database the suite is on. */
describe('content check in a site’s folder (story 940)', () => {
  let site: string
  const cli = (...args: string[]) =>
    commandLive(args, {
      cwd: site,
      env: {
        ...process.env,
        CROMBOLO_DB: 'sqlite',
        CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
        CROMBOLO_MEDIA_DIR: join(site, 'media'),
        CROMBOLO_COMPONENTS_DIR: join(site, 'components'),
        CROMBOLO_SCHEMA_DIR: join(site, 'schema'),
        CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
        CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
      },
    })
  const withDb = async <T>(work: (db: Db) => Promise<T>): Promise<T> => {
    const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
    try {
      return await work(db)
    } finally {
      await db.close()
    }
  }
  const pathOf = (name: string) => withDb(async (db) => (await nodeOf(db, name)).path)

  beforeAll(() => {
    site = mkdtempSync(join(process.cwd(), 'output', 'cli-content-damage-'))
    writeFiles(site, { 'schema/schema.ts': SCHEMA_TS, ...CONTENT_SITE })
    for (const args of [
      ['types', 'sync'],
      ['content', 'new', '/About', '--type', 'contentPage'],
      ['content', 'new', '/About/Team', '--type', 'contentPage'],
      ['content', 'new', '/Old', '--type', 'contentPage'],
      ['content', 'delete', '/Old'],
    ]) {
      const ran = cli(...args)
      expect(ran.code, `${args.join(' ')}: ${ran.out}${ran.err}`).toBe(0)
    }
  })
  afterAll(() => rmSync(site, { recursive: true, force: true }))

  test('a sound site has nothing said of it, and exits 0', () => {
    const ran = cli('content', 'check')
    expect(ran.out).toContain('Nothing stored is damaged.')
    expect(ran.code).toBe(0)
  })

  test('damage is listed with what to do, and a repair shows, asks, backs up and puts it right', async () => {
    const was = await pathOf('Team')
    await withDb(async (db) => {
      const about = await nodeOf(db, 'About')
      await damage(
        db,
        `UPDATE node SET path = '-1,7' WHERE id = ${about.id}`,
        `UPDATE node SET path = '-1,7,8' WHERE parent_id = ${about.id}`,
        `UPDATE node SET trashed = ${mark(db, false)} WHERE text = 'Old'`,
      )
    })
    const listed = cli('content', 'check')
    expect(listed.code).toBe(FOUND)
    expect(listed.out).toMatch(/Page "About" \([0-9a-f-]{36}\)\n {2}Its place in the tree/)
    expect(listed.out).toContain('content check --repair place')
    const { findings, items, repaired } = JSON.parse(cli('content', 'check', '-o', 'json').out)
    expect(findings.map((each: { kind: string }) => each.kind).sort()).toEqual([
      'in-no-list',
      'wrong-place',
      'wrong-place',
    ])
    expect([items, repaired]).toEqual([[], null])

    const dry = cli('content', 'check', '--repair', 'place', '--dry-run')
    expect(dry.out).toMatch(/Page "About" .*: -1,7 \(level 1\) → -1,\d+ \(level 1\)/)
    expect(dry.out).toContain('Page "Team"')
    const unasked = cli('content', 'check', '--repair', 'place')
    expect(unasked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(await pathOf('Team')).toBe('-1,7,8')

    const done = cli('content', 'check', '--repair', 'place', '--yes', '-o', 'json')
    const answer = JSON.parse(done.out)
    expect(answer.repaired).toMatchObject({ repair: 'place', changed: true })
    expect(existsSync(answer.repaired.backup)).toBe(true)
    expect(await pathOf('Team')).toBe(was)
    // What the other repair is for is still there to be said.
    expect(answer.findings.map((each: { kind: string }) => each.kind)).toEqual(['in-no-list'])
    expect(done.code).toBe(FOUND)

    expect(cli('content', 'check', '--repair', 'recycle-bin', '--yes').code).toBe(0)
    expect(cli('content', 'check').code).toBe(0)
    expect(cli('content', 'check', '--repair', 'place', '--yes').out).toContain('nothing there')
  })

  test('two items at one place are named, and `--repair order` gives each its own (story 1146)', async () => {
    expect(cli('content', 'new', '/About/Work', '--type', 'contentPage').code).toBe(0)
    await withDb((db) =>
      damage(db, "UPDATE node SET sort_order = 4 WHERE text IN ('Team', 'Work')"),
    )
    const places = () =>
      withDb(async (db) => [
        (await nodeOf(db, 'Team')).sortOrder,
        (await nodeOf(db, 'Work')).sortOrder,
      ])
    const listed = cli('content', 'check')
    expect(listed.code).toBe(FOUND)
    expect(listed.out).toMatch(/Page "About" \(.*\)\n {2}.*"Team" and "Work"/)
    expect(listed.out).toContain('content check --repair order')

    const dry = cli('content', 'check', '--repair', 'order', '--dry-run')
    expect(dry.out).toMatch(/Page "Work" .*: number 4 → number 1/)
    expect(await places()).toEqual([4, 4])
    const done = cli('content', 'check', '--repair', 'order', '--yes')
    expect(done.code, done.err).toBe(0)
    expect(done.out).toContain('Repaired 2 item(s).')
    expect(await places()).toEqual([0, 1])
    expect(cli('content', 'check', '--repair', 'order', '--yes').out).toContain('nothing there')
  })
})

describe(`content check on a hosted site (story 940, ${dialectUnderTest})`, () => {
  let site: HostedContent
  beforeAll(async () => {
    site = await hostedContent()
    for (const path of ['/About', '/About/Team', '/Home'])
      await site.done('content-changes/new', { path, type: 'contentPage' })
    await damage(
      site.db,
      "UPDATE node SET path = '-1,7' WHERE text = 'Home'",
      "UPDATE node SET level = 9 WHERE text = 'Team'",
    )
  })
  afterAll(() => site.close())

  test('says the same with a profile, and to someone limited to a folder only of theirs', async () => {
    const all = await site.run('content', 'check')
    expect(all.code).toBe(FOUND)
    expect(all.out).toContain('Page "Home"')
    const about = (await nodeOf(site.db, 'About')).key
    const them = await site.person('about', { start: { document: about } })
    const theirs = await site.runAs(them, 'content', 'check')
    expect(theirs.code).toBe(FOUND)
    expect(theirs.out).toContain('Page "Team"')
    expect(theirs.out).not.toContain('Home')
    const refused = await site.runAs(them, 'content', 'check', '--repair', 'place', '--yes')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain('Only an administrator')
  })

  test('a repair is refused where the site can’t take a backup, and --backup-taken isn’t its to say', async () => {
    const said = await site.run('content', 'check', '--repair', 'place', '--yes', '--backup-taken')
    expect(said.code).toBe(ERROR_KINDS.usage.exitCode)
    const ran = await site.run('content', 'check', '--repair', 'place', '--yes')
    if (dialectUnderTest === 'sqlite') {
      // The suite's site is in memory, so there is no file to copy.
      expect(ran.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(ran.err).toContain('No backup could be taken first, so nothing was repaired.')
      expect((await nodeOf(site.db, 'Home')).path).toBe('-1,7')
    } else {
      const why = `${ran.out}${ran.err}`
      const repaired = (await nodeOf(site.db, 'Home')).path !== '-1,7'
      expect(repaired, why).toBe(!why.includes('No backup could be taken'))
    }
  })

  test('a site of an older Crombolo answers its blocks, and says it looked at no more', async () => {
    site.between.before = (request) =>
      request.url.endsWith('/content-check') ? Response.json({ items: [] }) : undefined
    const ran = await site.run('content', 'check')
    site.between.before = undefined
    expect(ran.code).toBe(0)
    expect(ran.err).toContain('older')
  })
})
