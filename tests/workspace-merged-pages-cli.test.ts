/**
 * Story 783: a merge from the command line names its pages in `Crombolo.WorkspacePublished`, as
 * one from the back office does: `--merge` on the content commands, each of *Publish to Main*'s
 * ways (now, at a time, with the pages below, taken down), and `workspace merge`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import type { MergedPage } from '@crombolo/data'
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
  get allowChildren() {
    return [note]
  },
  properties: { body: { type: textstring, name: 'Body' } },
})
`

type Run = { code: number | null; out: string; err: string }

describe('a merge from the command line names its pages (story 783)', () => {
  let here: LocalSite
  const base = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const on = { ...base, CROMBOLO_MAIN_WORKSPACE_ONLY: 'true' }
  const ok = (done: Run) => {
    expect(done.code, done.out + done.err).toBe(0)
    return done
  }
  const run = (...args: string[]) => ok(cli(here, args, on))
  const seen = new Set<string>()
  /** The pages of each `WorkspaceMerged` raised since last asked, by workspace name. */
  const raised = () =>
    withSiteDb(here, async (db) => {
      const rows = await db.q
        .selectFrom('content_event')
        .select(['id', 'facts'])
        .where('kind', '=', 'workspace-merged')
        .execute()
      return rows
        .filter((r) => !seen.has(String(r.id)) && seen.add(String(r.id)))
        .map((r) => {
          const { webhook } = JSON.parse(String(r.facts)) as {
            webhook: { workspace: { name: string }; pages: MergedPage[] }
          }
          return {
            workspace: webhook.workspace.name,
            pages: webhook.pages.map(({ key: _, ...p }) => p),
          }
        })
    })

  beforeAll(async () => {
    here = localSite('workspace-merged-pages-cli')
    writeFiles(here.dir, { 'components/content-types/note.type.ts': NOTE })
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    const h = await serveSite(here, { workspaces: true })
    await h.db.close()
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const made = (...args: string[]) => ok(cli(here, args, base))
    made('content', 'new', '/Hours', '--type', 'note', '--set', 'body=Nine', '--publish')
    made('content', 'new', '/Hours/Holidays', '--type', 'note', '--set', 'body=Closed')
    made('content', 'new', '/Offer', '--type', 'note', '--set', 'body=Half off', '--publish')
    await raised()
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test("each of Publish to Main's ways, and a workspace merged by name", async () => {
    run('content', 'update', '/Hours', '--set', 'body=Eight', '--publish', '--to-main')
    expect(await raised()).toEqual([
      { workspace: 'Hours', pages: [{ name: 'Hours', did: 'published' }] },
    ])

    run('content', 'publish', '/Hours', '--to-main', '--descendants')
    const below = await raised()
    expect(below).toHaveLength(1)
    expect(below[0]?.pages).toContainEqual({ name: 'Holidays', did: 'published' })

    const at = new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000).toISOString()
    run('content', 'publish', '/Offer', '--to-main', '--at', at)
    expect(await raised()).toEqual([
      { workspace: 'Offer', pages: [{ name: 'Offer', did: 'scheduled', publishAt: at }] },
    ])

    run('content', 'unpublish', '/Offer', '--to-main')
    expect(await raised()).toEqual([
      { workspace: 'Offer', pages: [{ name: 'Offer', did: 'unpublished' }] },
    ])

    run('content', 'update', '/Hours', '--set', 'body=Ten', '--workspace', 'Edits')
    run('workspace', 'publish', 'Edits', '--yes')
    expect(await raised()).toEqual([
      { workspace: 'Edits', pages: [{ name: 'Hours', did: 'published' }] },
    ])
  }, 180_000)
})
