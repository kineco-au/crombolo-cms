/**
 * Story 703: `--merge` on the content commands that save or publish. Where Main takes changes
 * only by a merge, the change is made in a workspace named after the page and merged at once as
 * whoever is signed in, with `--choice`; refused, writing nothing, where a workflow covers it,
 * where the person may not merge it, and on a site whose Main is not merge-only.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ChangeRepository,
  DocumentRepository,
  resolveNodeRef,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ADMIN, signInAsGroup } from './support/harness.ts'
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

const type = (
  alias: string,
  name: string,
  children = '',
) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  ${children}properties: { body: { type: textstring, name: 'Body' } },
})
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { notice } from '../../components/content-types/notice.type.ts'

export const legalReview = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [notice] },
  stages: [{ alias: 'legal', name: 'Legal', approvers: ['legal'], sendBack: 'editor' }],
})
`

const RELEASE = {
  key: 'release',
  label: 'Release',
  options: [
    { key: 'now', label: 'Publish now' },
    { key: 'wait', label: 'Wait for the next release' },
  ],
  default: 'now',
}

type Run = { code: number | null; out: string; err: string }

describe('--merge from the command line (story 703)', () => {
  let here: LocalSite
  const base = { CROMBOLO_CLI_ACCESS: 'sign-in', CROMBOLO_WORKSPACES: 'true' }
  const on = { ...base, CROMBOLO_MAIN_MERGE_ONLY: 'true' }
  const run = (...args: string[]) => cli(here, args, on)
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  const ok = (done: Run) => {
    expect(done.code, done.out + done.err).toBe(0)
    return done
  }
  const workspaces = () =>
    withSiteDb(here, async (db) =>
      (await new WorkspaceRepository(db).all()).map((w) => ({ name: w.name, state: w.state })),
    )

  beforeAll(async () => {
    here = localSite('publish-to-main-cli')
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `export default { mergeChoices: [${JSON.stringify(RELEASE)}] }\n`,
    )
    writeFiles(here.dir, {
      'components/content-types/note.type.ts': type(
        'note',
        'Note',
        'get allowChildren() {\n    return [note, notice]\n  },\n  ',
      ).replace('export const', "import { notice } from './notice.type.ts'\n\nexport const"),
      'components/content-types/notice.type.ts': type('notice', 'Notice'),
      'components/workflows/legalReview.ts': WORKFLOW,
    })
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    const h = await serveSite(here, { workspaces: true, mergeChoices: [RELEASE] })
    try {
      const groups = new UserGroupRepository(h.server.db)
      const writer = (await groups.byAlias('writer')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias: 'legal',
        name: 'legal',
        sections: [...writer.sections, 'approvals'],
      })
      for (const group of ['editor', 'writer'])
        await signInAsGroup(h, group, `${group}@example.com`)
    } finally {
      await h.db.close()
    }
    // Made in Main before it takes changes only by a merge.
    await as(ADMIN.username)
    const made = (...args: string[]) => ok(cli(here, args, base))
    made('content', 'new', '/Hours', '--type', 'note', '--set', 'body=Nine to five', '--publish')
    made(
      'content',
      'new',
      '/Recall',
      '--type',
      'notice',
      '--set',
      'body=Recall',
      '--publish',
      '--without-approval',
      '--reason',
      'Set up',
    )
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('publishes through a workspace named after the page, merged at once with the choice', async () => {
    await as('editor@example.com')
    const done = ok(
      run(
        'content',
        'update',
        '/Hours',
        '--set',
        'body=Eight to eight',
        '--publish',
        '--merge',
        '--choice',
        'site.release=wait',
      ),
    )
    expect(done.out).toContain('Hours was merged into Main.')
    expect(done.out).toContain('Release  Wait for the next release')
    expect(done.out).not.toContain('crombolo workspace merge')
    const shown = ok(run('content', 'show', '/Hours', '-o', 'json'))
    expect(shown.out).toContain('Eight to eight')
    expect(await workspaces()).toEqual([{ name: 'Hours', state: 'merged' }])

    const json = JSON.parse(
      ok(run('content', 'publish', '/Hours', '--merge', '-o', 'json')).out,
    ) as {
      merged: {
        workspace: string
        changeId: string
        choices: Array<{ option: string; default: boolean }>
      }
    }
    expect(json.merged.workspace).toBe('Hours')
    expect(json.merged.choices).toEqual([expect.objectContaining({ option: 'now', default: true })])
    const change = await withSiteDb(here, (db) =>
      new ChangeRepository(db).byId(json.merged.changeId),
    )
    expect(change?.choices?.[0]?.option).toBe('now')
  }, 120_000)

  test('refused, writing nothing, where a workflow covers it or it is not theirs to merge', async () => {
    const before = await workspaces()
    await as('editor@example.com')
    const covered = run('content', 'publish', '/Recall', '--merge')
    expect(covered.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(covered.err).toContain('Legal covers "Recall"')
    expect(covered.err).toContain('Nothing was written.')
    expect(await workspaces()).toEqual(before)

    await as('writer@example.com')
    const theirs = run('content', 'update', '/Hours', '--set', 'body=Mine', '--publish', '--merge')
    expect(theirs.code, theirs.out + theirs.err).not.toBe(0)
    // The workspace opened for it is discarded again.
    expect((await workspaces()).filter((w) => w.state === 'open')).toEqual([])
    await as('editor@example.com')
    expect(ok(run('content', 'show', '/Hours', '-o', 'json')).out).not.toContain('Mine')
  }, 120_000)

  const pages = (...paths: string[]) =>
    withSiteDb(here, async (db) => {
      const docs = new DocumentRepository(db)
      return Promise.all(
        paths.map(async (path) => {
          const found = await resolveNodeRef(db, [ObjectTypes.Document], path)
          if (!found.ok) throw new Error(`${path} is not in Main`)
          return {
            published: (await docs.byKey(found.node.key))?.published === true,
            schedule: await docs.scheduleEntries(found.node.key),
          }
        }),
      )
    })

  test('content unpublish --merge takes it down in one step, with its choice (story 778)', async () => {
    await as('editor@example.com')
    const done = ok(
      run('content', 'unpublish', '/Hours', '--merge', '--choice', 'site.release=wait'),
    )
    expect(done.out).toContain('Hours was merged into Main.')
    expect(done.out).toContain('Release  Wait for the next release')
    expect((await pages('/Hours'))[0]?.published).toBe(false)
    ok(run('content', 'publish', '/Hours', '--merge'))

    const before = await workspaces()
    const covered = run('content', 'unpublish', '/Recall', '--merge')
    expect(covered.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(covered.err).toContain('Legal covers "Recall"')
    expect(covered.err).toContain('Nothing was written.')
    expect(await workspaces()).toEqual(before)

    const off = cli(here, ['content', 'unpublish', '/Hours', '--merge', '-o', 'json'], base)
    expect(off.code, off.out + off.err).toBe(0)
    expect(JSON.parse(off.out).merged).toBeNull()
    expect(await workspaces()).toEqual(before)
    const alone = run('content', 'unpublish', '/Hours', '--choice', 'site.release=wait')
    expect(alone.code).toBe(ERROR_KINDS.usage.exitCode)
    ok(run('content', 'publish', '/Hours', '--merge'))
  }, 120_000)

  test('--at and --until merge a schedule; --descendants the pages below, a covered one refused (story 778)', async () => {
    await as('editor@example.com')
    const at = new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000).toISOString()
    const until = new Date(Date.parse(at) + 3_600_000).toISOString()
    ok(run('content', 'publish', '/Hours', '--merge', '--at', at, '--until', until))
    expect((await pages('/Hours'))[0]?.schedule).toEqual([
      { culture: null, publishTime: at, unpublishTime: until },
    ])
    ok(run('content', 'unschedule', '/Hours', '--workspace', 'Clear'))
    ok(run('workspace', 'merge', 'Clear', '--yes'))

    ok(run('content', 'new', '/Hours/Holidays', '--type', 'note', '--workspace', 'Below'))
    ok(run('workspace', 'merge', 'Below', '--yes'))
    expect((await pages('/Hours/Holidays'))[0]?.published).toBe(false)
    // It goes with the draft it holds in Main, which a merge otherwise asks about.
    ok(run('content', 'publish', '/Hours', '--merge', '--descendants'))
    expect((await pages('/Hours/Holidays'))[0]?.published).toBe(true)

    await as(ADMIN.username)
    ok(
      cli(
        here,
        [
          'content',
          'new',
          '/Hours/Warning',
          '--type',
          'notice',
          '--publish',
          '--without-approval',
          '--reason',
          'Set up',
        ],
        base,
      ),
    )
    await as('editor@example.com')
    const before = await workspaces()
    for (const verb of ['publish', 'unpublish']) {
      const refused = run('content', verb, '/Hours', '--merge', '--descendants')
      expect(refused.code, refused.out + refused.err).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err).toContain('Legal covers "Warning"')
    }
    expect(await workspaces()).toEqual(before)
  }, 180_000)

  test('a site whose Main is not merge-only ignores it, publishing in Main; --choice needs --merge', async () => {
    await as('editor@example.com')
    const before = await workspaces()
    const off = cli(
      here,
      ['content', 'publish', '/Hours', '--merge', '--choice', 'site.release=wait', '-o', 'json'],
      base,
    )
    expect(off.code, off.out + off.err).toBe(0)
    expect(JSON.parse(off.out).merged).toBeNull()
    expect(await workspaces()).toEqual(before)
    const alone = run('content', 'publish', '/Hours', '--choice', 'site.release=wait')
    expect(alone.code).toBe(ERROR_KINDS.usage.exitCode)
  }, 120_000)
})
