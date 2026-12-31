/** Story 1109: a command that leaves a running server waiting for a restart names it, and so do status and health. */

import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { loadConfig, type ServerHandle } from '@crombolo/server'
import { ok, removeSites, type Site, site } from './support/backup-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { createServer } from './support/harness.ts'
import { commandBesideLive } from './support/published.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)
afterAll(removeSites)

const TYPE = 'components/content-types/contentPage.type.ts'

describe(`a server left waiting for a restart (${dialectUnderTest}, story 1109)`, () => {
  const running: ServerHandle[] = []
  afterEach(async () => {
    for (const server of running.splice(0)) await server.close()
  })

  /** A server of the site in this process, which polls while the commands run beside it. */
  const served = async (s: Site, development: boolean) => {
    const before = { ...process.env }
    Object.assign(process.env, s.env)
    try {
      const server = await createServer(
        loadConfig({ siteDir: s.dir, nodeId: 'web-1', development }, s.dir),
      )
      running.push(server)
      return server
    } finally {
      for (const name of Object.keys(s.env))
        if (before[name] === undefined) delete process.env[name]
        else process.env[name] = before[name]
    }
  }
  const started = async () => {
    const s = await site()
    ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    return s
  }
  const run = (s: Site, ...args: string[]) => commandBesideLive(args, { cwd: s.dir, env: s.env })
  const json = async <T>(s: Site, ...args: string[]) => {
    const ran = await run(s, ...args, '-o', 'json')
    return { ...ran, answer: JSON.parse(ran.out) as T }
  }
  const newVersion = async (s: Site, version: string) => {
    const name = `Page ${version}`
    writeFiles(s.dir, {
      'schema/schema.ts': schemaTs(version),
      [TYPE]: (await Bun.file(join(s.dir, TYPE)).text()).replace(
        /name: 'Page[^']*'/,
        `name: '${name}'`,
      ),
    })
  }

  test('types sync, a type changed, status and health each name it', async () => {
    const s = await started()
    await served(s, false)
    await newVersion(s, '3.0.0')
    const synced = await json<{ action: string; servers: string[] }>(s, 'types', 'sync')
    expect(synced.answer).toMatchObject({ action: 'applied', servers: ['web-1'] })

    const status = await json<{ servers: unknown[]; problems: string[] }>(s, 'status')
    expect(status.answer.servers).toEqual([
      expect.objectContaining({ nodeId: 'web-1', restart: true }),
    ])
    expect(status.answer.problems).toContain(
      'the server web-1 has to be restarted to take the types that were published',
    )
    const health = await run(s, 'health', '--group', 'Servers')
    expect(health.out).toContain('web-1 (all) has to be restarted')

    await newVersion(s, '4.0.0')
    const said = await run(s, 'types', 'sync')
    expect(said.out).toContain('Restart these servers: web-1 (all)')
    const into = ['--workspace', 'Rename', '--new']
    const edited = await run(s, 'types', 'update', 'contentPage', '--name', 'Another', ...into)
    expect(edited.code, edited.err).toBe(0)
    const live = await run(s, 'workspace', 'publish', 'Rename', '--yes')
    expect(live.code, live.err).toBe(0)
    expect(live.out + live.err).toContain('web-1')
  })

  test('one in development takes the files by itself, and is not named', async () => {
    const s = await started()
    const server = await served(s, true)
    await newVersion(s, '3.0.0')
    const synced = await run(s, 'types', 'sync')
    expect(synced.code, synced.err).toBe(0)
    expect(synced.out).not.toContain('Restart')
    await server.poll()
    expect(server.health()).toMatchObject({ readOnly: false })
    const { answer } = await json<{ servers: unknown[] }>(s, 'status')
    expect(answer.servers).toEqual([expect.objectContaining({ nodeId: 'web-1', restart: false })])
  })

  test('with no server seen, or nothing applied, it waits for nothing', async () => {
    const s = await started()
    await newVersion(s, '3.0.0')
    const synced = await json<{ action: string; servers: string[] }>(s, 'types', 'sync')
    expect(synced.answer).toMatchObject({ action: 'applied', servers: [] })
    await served(s, false)
    const began = performance.now()
    const same = await json<{ action: string; servers: string[] }>(s, 'types', 'sync')
    expect(same.answer).toMatchObject({ action: 'skipped-same', servers: [] })
    expect(performance.now() - began).toBeLessThan(6_000)
  })
})
