/**
 * Story 876: `crombolo changes <id>` says how many files and pages a change holds, here and on
 * a hosted site, whether that site answers how many or each of them.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { needsChangeStates } from '../packages/cli/src/support/change-states.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive, commandBesideLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'
import { undoneByCommand } from './support/undone.ts'

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

describe('changes <id>', () => {
  let here: LocalSite
  const env = { CROMBOLO_WORKSPACES: 'true' }
  const ok = (...args: string[]) => {
    const done = cliLive(here, args, env)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }

  beforeAll(() => {
    here = localSite('changes-cli')
    writeFiles(here.dir, { 'components/content-types/contentPage.type.ts': PAGE })
    ok('types', 'sync')
  }, 60_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('says how many files and pages it holds', () => {
    ok('content', 'new', '/Home', '--type', 'contentPage', '--workspace', 'Spring')
    ok('assets', 'new', 'stylesheet', 'site.css', '--workspace', 'Spring')
    ok('workspace', 'publish', 'Spring', '--yes')
    const { items } = JSON.parse(ok('changes', '-o', 'json')) as {
      items: Array<{ id: string; name: string | null }>
    }
    const id = items.find((c) => c.name === 'Spring')?.id as string
    expect(ok('changes', id)).toContain('Spring: 1 file(s), 1 page(s)')
  }, 120_000)

  test('shows one from when its workspace is opened, and lists it by its state', async () => {
    const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
    const names = (state: string) =>
      json<{ items: Array<{ name: string }> }>('changes', '--state', state).items.map((c) => c.name)
    ok('workspace', 'open', 'Autumn')
    ok('content', 'new', '/Autumn', '--type', 'contentPage', '--workspace', 'Autumn')
    const { change } = json<{ change: { id: string; state: string } }>(
      ...(['workspace', 'status', 'Autumn'] as const),
    )
    expect(change.state).toBe('open')
    expect(ok('workspace', 'status', 'Autumn')).toContain(`change ${change.id}  open`)
    const { items } = json<{ items: Array<{ name: string; change?: object }> }>('workspace', 'list')
    expect(items.find((w) => w.name === 'Autumn')?.change).toEqual(change)
    expect(ok('changes', change.id)).toContain('Autumn: 0 file(s), 1 page(s)')
    expect(names('open')).toEqual(['Autumn'])
    expect(ok('changes')).not.toContain('Autumn')

    ok('workspace', 'publish', 'Autumn', '--at', '2090-01-02T09:00:00Z', '--yes')
    expect(names('open')).toEqual([])
    expect(names('scheduled')).toEqual(['Autumn'])
    expect(ok('changes', '--state', 'scheduled')).toContain('2090-01-02T09:00')
    expect(ok('changes', change.id)).toContain('scheduled for 2090-01-02 09:00')
    ok('workspace', 'unschedule', 'Autumn', '--yes')
    ok('workspace', 'publish', 'Autumn', '--yes')
    expect(names('scheduled')).toEqual([])
    expect(ok('changes', change.id)).toContain('published-workspace  Autumn: 0 file(s), 1 page(s)')
    // Story 1149: the ones before the latest, a page at a time.
    const some = (...more: string[]) =>
      json<{ items: Array<{ id: string }> }>('changes', '--take', '1', ...more).items.map(
        (c) => c.id,
      )
    const [latest] = some()
    expect(latest).toBe(change.id)
    expect(some('--skip', '1')).not.toContain(change.id)
    expect(some('--skip', '1')).toHaveLength(1)
    expect(ok('changes')).toContain('Autumn  1 page new')
    await undoneByCommand((args) => cliLive(here, [...args], env), change.id, ['page-deleted'])
    expect(ok('changes', change.id)).toContain('reverted')
    expect(cliLive(here, ['changes', change.id, '--state', 'open'], env).code).not.toBe(0)
  }, 180_000)

  test('a site on an earlier release is refused a state, never answered with every change', () => {
    expect(() => needsChangeStates({ offers: () => false, site: 'There' })).toThrow(
      'This site needs a newer crombolo to list changes by their state.',
    )
  })

  test('reads a hosted site that answers how many, or each of them', async () => {
    const id = crypto.randomUUID()
    let holds: object = {}
    const there: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request) => {
        const { pathname, origin } = new URL(request.url)
        if (pathname === '/.well-known/crombolo-remote')
          return Response.json({
            protocol: 'crombolo-remote',
            versions: ['1'],
            name: 'There',
            api: `${origin}/crombolo/remote/v1`,
            auth: { clientId: 'crombolo-cli' },
            capabilities: ['workspaces'],
            environments: [{ id: 'production', name: 'production', protected: false }],
          })
        return pathname.endsWith(`/changes/${id}`)
          ? Response.json({ id, name: 'Sale', kind: 'published-workspace', ...holds })
          : Response.json({})
      },
    })
    try {
      const profiles = join(here.dir, 'profiles')
      writeFileSync(profiles, `[there]\nurl = "http://localhost:${there.port}"\n`)
      for (const [answered, says] of [
        [{ files: [{}, {}], pages: 3 }, '2 file(s), 3 page(s)'],
        [{ files: 2, pages: [{}, {}, {}] }, '2 file(s), 3 page(s)'],
        [{ files: [] }, '0 file(s), 0 page(s)'],
      ] as const) {
        holds = answered
        const done = await commandBesideLive(['changes', id, '--profile', 'there'], {
          cwd: here.dir,
          env: here.env({ CROMBOLO_PROFILES_FILE: profiles, CROMBOLO_TOKEN: 'crombolo_test' }),
        })
        expect(done.code, done.err).toBe(0)
        expect(done.out).toContain(`Sale: ${says}`)
      }
    } finally {
      await there.stop(true)
    }
  }, 60_000)
})
