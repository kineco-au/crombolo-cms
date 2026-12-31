/**
 * Story 1121: a server moves the drafts an older one left in Main once that is gone, and each person
 * whose drafts moved is told once where they are.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { contentImport } from '@crombolo/cli'
import {
  currentSchemaState,
  DbDate,
  DocumentRepository,
  touchServer,
  UserRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { createBackgroundJobs, exportSite } from '@crombolo/server'
import { draftsToMove, mainSettler } from '../packages/server/src/main-settled.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

beforeEach(() => aboutMain('1123'))
afterEach(() => closeSites())

const draft = async (s: Site, name: string, who: Harness) => {
  const page = await s.page('note', name)
  await s.ok(
    await s.call(who, 'PUT', `${V1}/document/${page}`, {
      template: null,
      values: [{ alias: 'body', culture: null, segment: null, value: 'draft' }],
      variants: [{ culture: null, segment: null, name }],
    }),
  )
  return page
}
const olderServer = async (s: Site, at: Date) => {
  await touchServer(s.db, {
    nodeId: 'older',
    version: '1',
    revision: '1',
    role: 'all',
    cromboloVersion: '0.100.0',
  })
  await s.db.q
    .updateTable('server')
    .set({ last_seen: DbDate.toDb(at) })
    .where('node_id', '=', 'older')
    .execute()
}
type Told = { workspaces: Array<{ key: string; name: string; items: number; pages: number }> }
const told = async (s: Site, who: Harness) =>
  (await (await s.ok(await s.call(who, 'GET', `${WORKSPACES}/moved`))).json()) as Told

describe(`drafts moved out of Main (${dialectUnderTest}, story 1121)`, () => {
  test('each person is told once where theirs are, and nobody else is', async () => {
    const s = await site({ writesMain: '1123' })
    const { editor, other } = s.people
    await draft(s, 'Home', editor)
    await draft(s, 'About', editor)
    expect((await told(s, editor)).workspaces).toEqual([])
    await mainSettler(s.db, s.admin.server.config)()
    const { workspaces } = await told(s, editor)
    expect(workspaces).toEqual([
      { key: expect.any(String), name: expect.stringContaining("'s drafts, "), items: 2, pages: 2 },
    ])
    for (const who of [other, s.admin]) expect((await told(s, who)).workspaces).toEqual([])
    await s.ok(await s.call(other, 'POST', `${WORKSPACES}/moved`), 204)
    expect((await told(s, editor)).workspaces).toHaveLength(1)
    await s.ok(await s.call(editor, 'POST', `${WORKSPACES}/moved`), 204)
    expect((await told(s, editor)).workspaces).toEqual([])
  })

  test('those of someone who left are told of to the administrator, each saying whose it was', async () => {
    const s = await site({ writesMain: '1123' })
    const page = await draft(s, 'Home', s.people.editor)
    const { name } = await s.people.editor.json<{ name: string }>(`${V1}/user/current`)
    await new UserRepository(s.db).delete(await s.keyOf(s.people.editor))
    await mainSettler(s.db, s.admin.server.config)()
    const { workspaces } = await told(s, s.admin)
    expect(workspaces).toMatchObject([
      { name: 'Drafts of people who have left', items: 1, pages: 1 },
    ])
    const changes = await s.ok(
      await s.call(s.admin, 'GET', `${WORKSPACES}/${workspaces[0]?.key}/changes`),
    )
    expect(((await changes.json()) as { items: unknown[] }).items).toMatchObject([
      { key: page, draftOf: name },
    ])
  })

  test('waits for an older server to go, then moves what it saved, and stops looking', async () => {
    const s = await site({ writesMain: '1123' })
    const run = mainSettler(s.db, s.admin.server.config)
    await draft(s, 'Home', s.people.editor)
    await olderServer(s, new Date())
    expect(await run()).toBe(false)
    expect((await draftsToMove(s.db)).drafts).toBe(1)
    await olderServer(s, new Date(Date.now() - 3_600_000))
    expect(await run()).toBe(false)
    expect((await draftsToMove(s.db)).drafts).toBe(0)
    expect(await run()).toBe(true)
  })

  test('a new site made from a file with a draft in it has none in Main', async () => {
    const from = await site({ writesMain: '1123' })
    const page = await draft(from, 'Home', from.people.editor)
    const dir = mkdtempSync(join(tmpdir(), 'main-settled-'))
    try {
      const bundle = join(dir, 'site.tgz')
      await exportSite(from.db, from.admin.server.config, { out: bundle, drafts: true })
      const s = await site({ sqliteFile: 'site.sqlite' })
      const { runId, problems } = await contentImport(s.admin.server.config, {
        bundle,
        replace: 'replace',
        firstContent: true,
        publish: true,
        backupTaken: true,
      })
      expect(runId, problems.join()).toBeTruthy()
      expect((await draftsToMove(s.db)).drafts).toBe(0)
      const [moved] = await new WorkspaceRepository(s.db).allMovedFromMain()
      const { version, revision } = await currentSchemaState(s.db)
      const repo = new DocumentRepository(s.db, { nodeState: { version, revision } })
      const body = async (at: DocumentRepository) =>
        (await at.byKey(page))?.values.find((v) => v.alias === 'body')?.value
      expect(await body(repo)).toBe('Home first')
      expect(await body(repo.inWorkspace(moved?.id))).toBe('draft')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})

test('the timer asks until it is told there is nothing more', async () => {
  const s = await site()
  let runs = 0
  const jobs = createBackgroundJobs({
    db: s.db,
    cache: undefined as never,
    operations: undefined as never,
    nodeState: { version: '1.0.0', revision: '0' },
    nodeId: 'node',
    versionCleanup: {
      enabled: false,
      keepAllVersionsNewerThanDays: 0,
      keepLatestVersionPerDayForDays: 0,
    },
    settleMain: async () => ++runs === 2,
    settleMainMs: 10,
  })
  jobs.start()
  await Bun.sleep(150)
  await jobs.stop()
  expect(runs).toBe(2)
})
