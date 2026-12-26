/**
 * Story 876: `crombolo changes <id>` says how many files and pages a change holds, here and on
 * a hosted site, whether that site answers how many or each of them.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commandBeside } from './support/command.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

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
    const done = cli(here, args, env)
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
        const done = await commandBeside(['changes', id, '--profile', 'there'], {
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
