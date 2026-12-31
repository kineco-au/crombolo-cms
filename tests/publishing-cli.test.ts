/**
 * What the command line does to a page goes live as its workspace is published, and no other way
 * (story 1120): brought back, taken down, with the pages below, and not where it is covered or
 * whoever asks may not publish it. Each way there was before is refused with what to write.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { ObjectTypes } from '@crombolo/core'
import {
  DocumentRepository,
  resolveNodeRef,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Ran } from './support/command.ts'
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

describe('publishing what the command line changed', () => {
  let here: LocalSite
  const run = (...args: string[]) => cli(here, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })
  const as = async (login: string) => keepSignIn(here, await sessionFor(here, login))
  const ok = (done: Ran) => {
    expect(done.code, done.out + done.err).toBe(0)
    return done
  }
  const live = (path: string) =>
    withSiteDb(here, async (db) => {
      const found = await resolveNodeRef(db, [ObjectTypes.Document], path)
      if (!found.ok) return undefined
      return (await new DocumentRepository(db).byKey(found.node.key))?.published === true
    })
  const workspaces = () =>
    withSiteDb(here, async (db) =>
      (await new WorkspaceRepository(db).all()).map((w) => ({ name: w.name, state: w.state })),
    )

  beforeAll(async () => {
    here = localSite('publishing-cli')
    writeFiles(here.dir, {
      'components/content-types/note.type.ts': type(
        'note',
        'Note',
        'get allowChildren() {\n    return [note, notice]\n  },\n  ',
      ).replace('export const', "import { notice } from './notice.type.ts'\n\nexport const"),
      'components/content-types/notice.type.ts': type('notice', 'Notice'),
      'components/workflows/legalReview.ts': WORKFLOW,
    })
    ok(cli(here, ['types', 'sync']))
    const h = await serveSite(here)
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
        sections: [...writer.sections],
      })
      for (const group of ['editor', 'writer'])
        await signInAsGroup(h, group, `${group}@example.com`)
    } finally {
      await h.db.close()
    }
    await as(ADMIN.username)
    const first = ['--workspace', 'First', '--new']
    ok(run('content', 'new', '/Hours', '--type', 'note', '--set', 'body=Nine', ...first))
    ok(run('content', 'new', '/Hours/Holidays', '--type', 'note', ...first))
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('what is made in a workspace is live once that is published, and not before', async () => {
    expect(await live('/Hours')).toBeUndefined()
    ok(run('workspace', 'publish', 'First', '--yes'))
    expect([await live('/Hours'), await live('/Hours/Holidays')]).toEqual([true, true])
  }, 120_000)

  test.each([
    [['content', 'update', '/Hours', '--set', 'body=Ten', '--to-main'], '--to-main'],
    [['content', 'update', '/Hours', '--set', 'body=Ten', '--publish'], '--publish'],
    [['content', 'publish', '/Hours', '--to-main', '--dry-run'], '--to-main'],
    [['content', 'publish', '/Hours', '--at', '2099-01-01T09:00:00Z'], '--at'],
    [['content', 'unpublish', '/Hours', '--to-main'], '--to-main'],
  ])(
    '%p is refused with what to write instead',
    async (args, flag) => {
      const before = await workspaces()
      const refused = run(...args)
      expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
      expect(refused.err).toContain(`${flag} has gone.`)
      expect(refused.err).toContain('crombolo workspace publish')
      expect(await workspaces()).toEqual(before)
      expect(ok(run('content', 'show', '/Hours')).out).toContain('Nine')
    },
    60_000,
  )

  test('a dry run says what it would do, opening and writing nothing', async () => {
    const before = await workspaces()
    const into = ['--workspace', 'Tried', '--new', '--dry-run']
    expect(ok(run('content', 'unpublish', '/Hours', ...into)).out).toContain('would take down')
    const saved = ok(run('content', 'update', '/Hours', '--set', 'body=Ten', ...into))
    expect(saved.out).toContain('Nothing was changed (--dry-run).')
    expect(await workspaces()).toEqual(before)
  }, 120_000)

  test('a page is taken down, and brought back with those below it', async () => {
    await as('editor@example.com')
    const down = ['--workspace', 'Down', '--new']
    ok(run('content', 'unpublish', '/Hours', '--descendants', ...down))
    expect(await live('/Hours')).toBe(true)
    ok(run('workspace', 'publish', 'Down', '--yes'))
    expect([await live('/Hours'), await live('/Hours/Holidays')]).toEqual([false, false])

    const back = ok(
      run('content', 'publish', '/Hours', '--descendants', '--workspace', 'Back', '--new'),
    )
    expect(back.out).toContain('brought back')
    expect(await live('/Hours')).toBe(false)
    ok(run('workspace', 'publish', 'Back', '--yes'))
    expect([await live('/Hours'), await live('/Hours/Holidays')]).toEqual([true, true])
  }, 180_000)

  test('not published where a workflow covers it, or by somebody who may not', async () => {
    await as('editor@example.com')
    ok(run('content', 'new', '/Recall', '--type', 'notice', '--workspace', 'Recall', '--new'))
    const covered = run('workspace', 'publish', 'Recall', '--yes')
    expect(covered.code).not.toBe(0)
    expect(covered.out + covered.err).toContain('send it for approval')
    expect(await live('/Recall')).toBeUndefined()

    await as('writer@example.com')
    ok(run('content', 'update', '/Hours', '--set', 'body=Mine', '--workspace', 'Mine', '--new'))
    expect(run('workspace', 'publish', 'Mine', '--yes').code).not.toBe(0)
    expect(ok(run('content', 'show', '/Hours')).out).not.toContain('Mine')
  }, 180_000)
})
