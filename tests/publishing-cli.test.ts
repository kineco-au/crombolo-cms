/**
 * Story 785: the command line on the publishing request. `--dry-run` with `--merge` says what
 * the site would do, writing nothing, as it does on `content publish` and `content unpublish`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { ObjectTypes } from '@crombolo/core'
import { DocumentRepository, resolveNodeRef, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ADMIN } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const NOTE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const note = pageType({
  name: 'Note',
  allowAtRoot: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const RULE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const rule = pageType({
  name: 'Rule',
  allowAtRoot: true,
  properties: { reason: { type: textstring, name: 'Reason', mandatory: true } },
})
`

type Run = { code: number | null; out: string; err: string }

describe('the command line on the publishing request (story 785)', () => {
  let here: LocalSite
  const base = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const on = { ...base, CROMBOLO_MAIN_WORKSPACE_ONLY: 'true' }
  const run = (...args: string[]) => cli(here, args, on)
  const ok = (done: Run) => {
    expect(done.code, done.out + done.err).toBe(0)
    return done
  }
  const page = (path: string) =>
    withSiteDb(here, async (db) => {
      const found = await resolveNodeRef(db, [ObjectTypes.Document], path)
      if (!found.ok) throw new Error(`${path} is not in Main`)
      const docs = new DocumentRepository(db)
      return {
        published: (await docs.byKey(found.node.key))?.published === true,
        schedule: await docs.scheduleEntries(found.node.key),
      }
    })
  const workspaces = () =>
    withSiteDb(here, async (db) =>
      (await new WorkspaceRepository(db).all()).map((w) => ({ name: w.name, state: w.state })),
    )

  beforeAll(async () => {
    here = localSite('publishing-cli')
    writeFiles(here.dir, {
      'components/content-types/note.type.ts': NOTE,
      'components/content-types/rule.type.ts': RULE,
    })
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    const h = await serveSite(here, { workspaces: true }, {}, { writesMain: '1120' })
    await h.db.close()
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    ok(
      cli(
        here,
        ['content', 'new', '/Hours', '--type', 'note', '--set', 'body=Nine', '--publish'],
        base,
      ),
    )
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('a page made in a workspace goes live with its merge; one made in Main is a draft', async () => {
    ok(run('content', 'new', '/Offers', '--type', 'note', '--workspace', 'Spring'))
    ok(run('workspace', 'publish', 'Spring', '--yes'))
    expect((await page('/Offers')).published).toBe(true)
    ok(cli(here, ['content', 'new', '/Prices', '--type', 'note'], base))
    expect((await page('/Prices')).published).toBe(false)
  }, 120_000)

  test('--dry-run with --merge says what the site would do, writing nothing', async () => {
    const before = await workspaces()
    const dry = ok(
      run(
        'content',
        'update',
        '/Prices',
        '--set',
        'body=Ten',
        '--publish',
        '--to-main',
        '--dry-run',
      ),
    )
    expect(dry.out).toContain('would save')
    expect(dry.out).toContain('It would go into Main from a workspace.')
    expect(await workspaces()).toEqual(before)
    expect((await page('/Prices')).published).toBe(false)
  }, 120_000)

  test('--dry-run with --merge is refused what the change itself is (story 1019)', async () => {
    ok(cli(here, ['content', 'new', '/Rule', '--type', 'rule'], base))
    const before = await workspaces()
    const args = ['content', 'update', '/Rule', '--name', 'Law', '--publish', '--to-main']
    const [dry, real] = [run(...args, '--dry-run'), run(...args)]
    expect(real.code).not.toBe(0)
    expect(real.err).toContain('reason')
    expect([dry.code, dry.err]).toEqual([real.code, real.err])
    expect(await workspaces()).toEqual(before)
  }, 120_000)

  test("--merge is recorded as the command line's: its workspace and its writes, the merge as the site's", async () => {
    const last = await withSiteDb(here, async (db) =>
      Number(
        (
          await db.q
            .selectFrom('audit_entry')
            .select((eb) => eb.fn.max('id').as('n'))
            .executeTakeFirstOrThrow()
        ).n ?? 0,
      ),
    )
    ok(run('content', 'update', '/Hours', '--set', 'body=Ten', '--publish', '--to-main'))
    const entries = await withSiteDb(here, (db) =>
      db.q
        .selectFrom('audit_entry')
        .select(['action', 'source', 'entity_type', 'detail'])
        .where('id', '>', last)
        .orderBy('id')
        .execute(),
    )
    const sourceOf = (action: string, type: string) =>
      entries.filter((e) => e.action === action && e.entity_type === type).map((e) => e.source)
    expect(sourceOf('Open', 'Workspace')).toEqual(['cli'])
    expect(sourceOf('Publish', 'Workspace')).toEqual(['request'])
    const writes = entries.filter((e) =>
      String(e.detail ?? '').startsWith('In the workspace "Hours"'),
    )
    expect(writes.length).toBeGreaterThan(0)
    expect(new Set(writes.map((e) => e.source))).toEqual(new Set(['cli']))
  }, 120_000)

  test('content publish and unpublish --dry-run ask the site, writing nothing', async () => {
    const before = await workspaces()
    const publish = ok(run('content', 'publish', '/Hours', '--to-main', '--dry-run'))
    expect(publish.out).toContain('would publish "Hours"')
    expect(publish.out).toContain('It would go into Main from a workspace.')
    expect(publish.out).toContain('Nothing was changed (--dry-run).')
    const down = ok(run('content', 'unpublish', '/Hours', '--to-main', '--dry-run', '--json'))
    expect(JSON.parse(down.out)).toMatchObject({
      pages: [{ name: 'Hours' }],
      published: null,
      dryRun: true,
    })
    const direct = run('content', 'publish', '/Hours', '--dry-run')
    expect(direct.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(direct.err).toContain('Main takes changes only from a workspace')
    expect(await workspaces()).toEqual(before)
    expect((await page('/Prices')).published).toBe(false)
    expect((await page('/Hours')).published).toBe(true)
  }, 120_000)
})
