/**
 * Story 1220: a publish that changes the site's packages installs them once it is live, and so does
 * undoing it; one that is stopped or fails is finished later.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { restartPending, siteStatus } from '@crombolo/server'
import { cutShort } from '../packages/server/src/cut-short.ts'
import { installBeforeStart } from '../packages/server/src/folder-install.ts'
import {
  NOT_INSTALLED_YET,
  packagesWait,
  waitingWith,
} from '../packages/server/src/packages-wait.ts'
import { foldersInstalled } from '../packages/server/src/published-code.ts'
import { pendingSince } from '../packages/server/src/restart-pending.ts'
import { installPackages } from '../packages/server/src/site-packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite } from './support/deploying-site.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'
import { stoppable } from './support/stops.ts'
import { undo } from './support/undone.ts'

const WAITS = 'Its code takes effect once the site restarts.'

let registry: TestRegistry
let site: DeployingSite
let watching = () => {}

beforeAll(() => {
  registry = testRegistry()
})
afterEach(() => {
  watching()
})
afterAll(() => registry.stop())

type Word = ReturnType<TestRegistry['package']>
const publish = async ({ json, lock }: Word) => {
  const made = await site.ok(await site.send('POST', site.workspaces, { name: 'Packages' }))
  const { key } = (await made.json()) as { key: string }
  for (const [path, text] of Object.entries({ 'package.json': json, 'bun.lock': lock }))
    await site.ok(await site.send('PUT', `${site.workspaces}/${key}/site-files`, { path, text }))
  const done = await site.ok(await site.send('POST', `${site.workspaces}/${key}/publish`, {}))
  return (await done.json()) as { changeId: string; warnings: string[] }
}
const undoAndPublish = async (id: string) => {
  const { change } = await undo(site.h, id)
  const done = await site.ok(
    await site.send('POST', `${site.workspaces}/${change?.key}/publish`, {}),
  )
  return (await done.json()) as { warnings: string[] }
}
const installed = ({ name }: Word) =>
  existsSync(join(site.root, 'node_modules', name, 'package.json'))
const published = async () =>
  (
    await site.h.server.db.q
      .selectFrom('audit_entry')
      .select('id')
      .where('action', '=', 'Publish')
      .execute()
  ).length
/** What Health Check says of the site's code, and whether Bundles asks for a restart. */
const shown = async () => {
  const answer = await site.ok(await site.send('POST', `${V1}/health-check-group/Site/check`, {}))
  const { checks } = (await answer.json()) as {
    checks: { id: string; results: { message: string; resultType: string }[] }[]
  }
  const listed = await site.ok(
    await site.send('GET', `${BACKOFFICE}/crombolo/api/bundles/installed`),
  )
  const { restartPending: asked } = (await listed.json()) as { restartPending: unknown }
  return {
    said: checks.find(({ id }) => id.endsWith('000000000009'))?.results ?? [],
    bundles: asked !== null,
  }
}
const ASKS = 'runs once the site restarts'
const unfinished = () => cutShort(site.h.server.db, site.h.server.config)

describe(`the packages of a change (${dialectUnderTest})`, () => {
  beforeAll(async () => {
    site = await deployingSite({
      files: { 'package.json': '{ "name": "site" }\n', 'bunfig.toml': registry.bunfig },
    })
  }, 60_000)
  afterEach(() => rmSync(join(site.root, '.crombolo', 'restart-pending.json'), { force: true }))
  // On Postgres the sites of a file share a database, where this one would be a server in another folder.
  afterAll(() => site.close())

  test('are installed by its publish, and those before it by its undo', async () => {
    const [first, second] = [registry.package(), registry.package()]
    let recorded = 0
    watching = atStopPoints(async (point) => {
      if (point === 'packages:install') recorded = await published()
    })
    const one = await publish(first)
    watching()
    // An install takes minutes: who published is on record before it, whatever stops the server.
    expect(recorded).toBe(1)
    expect(one.warnings).toEqual([WAITS])
    expect(installed(first)).toBe(true)
    expect(restartPending(site.root)).toBeDefined()
    const said = (await siteStatus(site.h.server.config)).warnings
    expect(said.some((line) => line.includes('bun.lock and package.json published'))).toBe(true)

    const two = await publish(second)
    expect(installed(second)).toBe(true)
    // An install leaves what nothing asks for any more.
    rmSync(join(site.root, 'node_modules'), { recursive: true })
    expect((await undoAndPublish(two.changeId)).warnings).toEqual([WAITS])
    expect([installed(first), installed(second)]).toEqual([true, false])
    expect(await unfinished()).toEqual([])
  }, 60_000)

  test('that can’t be had once it is live are said, and undone', async () => {
    const [before, word] = [registry.package(), registry.package()]
    await publish(before)
    watching = atStopPoints((point) => {
      if (point === 'publish:committed') registry.gone(word.name)
    })
    const done = await publish(word)
    expect(site.text('package.json')).toBe(word.json)
    expect(done.warnings).toContainEqual(expect.stringContaining('aren’t installed yet'))
    const [line] = await unfinished()
    expect(line).toContain('aren’t installed yet')
    expect(line).toContain(word.name)
    expect(line).toContain('Don’t restart the site')
    const status = await siteStatus(site.h.server.config)
    expect(status.warnings.join()).toContain('aren’t installed yet')
    expect(status.warnings.join()).not.toContain(ASKS)
    // Story 1328: neither asks for the restart that would take the site down.
    const missing = await shown()
    expect(missing.said).toContainEqual({ resultType: 'Warning', message: NOT_INSTALLED_YET })
    expect(missing.said.some(({ message }) => message.includes(ASKS))).toBe(false)
    expect(missing.bundles).toBe(false)
    watching()
    await undoAndPublish(done.changeId)
    const there = await shown()
    expect(there.said.some(({ message }) => message.includes(ASKS))).toBe(true)
    expect(there.said.some(({ message }) => message === NOT_INSTALLED_YET)).toBe(false)
    expect(there.bundles).toBe(true)
    expect((await siteStatus(site.h.server.config)).warnings.join()).toContain(ASKS)
    expect(site.text('package.json')).toBe(before.json)
    expect(installed(before)).toBe(true)
    expect(await unfinished()).toEqual([])
  }, 60_000)

  test('left to install are installed by the site itself, or before it is next started', async () => {
    const { db, config } = site.h.server
    const failing = async () => {
      const word = registry.package()
      watching = atStopPoints((point) => {
        if (point === 'publish:committed') registry.gone(word.name)
      })
      await publish(word)
      watching()
      return word
    }
    const first = await failing()
    expect((await installPackages(db, config.siteDir)).end).toBe('failed')
    const stopping = AbortSignal.abort()
    expect(await installPackages(db, config.siteDir, { signal: stopping })).toEqual({
      end: 'not yet',
    })
    expect(await unfinished()).toHaveLength(1)
    registry.gone(first.name, false)
    expect(await installPackages(db, config.siteDir)).toEqual({ end: 'done' })
    expect(installed(first)).toBe(true)
    expect(await unfinished()).toEqual([])
    expect(packagesWait(config.siteDir)).toBeUndefined()

    const second = await failing()
    expect(await installBeforeStart(config.siteDir)).toContain(second.name)
    registry.gone(second.name, false)
    expect(await installBeforeStart(config.siteDir)).toBeUndefined()
    expect(installed(second)).toBe(true)
    const asked = registry.asked(second.name)
    expect(await installPackages(db, config.siteDir)).toEqual({ end: 'done' })
    expect(registry.asked(second.name)).toBe(asked)
    expect(await unfinished()).toEqual([])
  }, 60_000)
})

describe(`a server killed as it installs packages (${dialectUnderTest})`, () => {
  const cleanup: Cleanup = []
  afterEach(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.()
  })

  test('has them installed by the next, for a publish and an undo', async () => {
    const [first, second] = [registry.package(), registry.package()]
    const s = await stoppable(
      cleanup,
      false,
      { 'package.json': first.json, 'bun.lock': first.lock, 'bunfig.toml': registry.bunfig },
      { schemaWritable: true },
    )
    const there = ({ name }: Word) => existsSync(join(s.root, 'node_modules', name, 'package.json'))
    const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
    const made = await s.h.post(workspaces, { name: 'Packages' })
    const { key } = (await made.json()) as { key: string }
    for (const [path, text] of [
      ['package.json', second.json],
      ['bun.lock', second.lock],
    ])
      expect((await s.h.put(`${workspaces}/${key}/site-files`, { path, text })).status).toBe(200)
    const next = () =>
      s.started(async ({ server }) => {
        const waiting = await cutShort(server.db, server.config)
        const { end } = await installPackages(server.db, server.config.siteDir)
        const left = await cutShort(server.db, server.config)
        return { waiting: waiting.length, end, left: left.length }
      })
    const DONE = { waiting: 1, end: 'done' as const, left: 0 }

    expect(
      await s.killed({
        point: 'publish:to-place',
        requests: [{ method: 'POST', path: `${workspaces}/${key}/publish`, body: {} }],
      }),
      s.answered(),
    ).toBe(true)
    expect(there(second)).toBe(false)
    expect(await next()).toEqual(DONE)
    expect(there(second)).toBe(true)
    // The server that put the files in place had read its config before them.
    expect(restartPending(s.root)?.reasons.join()).toContain('package.json')

    rmSync(join(s.root, 'node_modules'), { recursive: true })
    const change = await s.started(async (h) => {
      const { items } = await h.json<{ items: Array<{ id: string }> }>(
        `${BACKOFFICE}/crombolo/api/changes`,
      )
      return (await undo(h, items[0]?.id as string)).change?.key
    })
    expect(
      await s.killed({
        point: 'packages:install',
        requests: [{ method: 'POST', path: `${workspaces}/${change}/publish`, body: {} }],
      }),
      s.answered(),
    ).toBe(true)
    expect(there(first)).toBe(false)
    expect(await next()).toEqual(DONE)
    expect([there(first), there(second)]).toEqual([true, false])
  }, 120_000)
})

describe('what a change to packages decides', () => {
  test('the folders to install in', () => {
    for (const [paths, folders] of [
      [[], []],
      [['bun.lock', 'package.json'], ['']],
      [
        ['extensions/shop/package.json', 'package.json'],
        ['', 'extensions/shop'],
      ],
      [['extensions/shop/src/package.json', 'routes/a.ts'], []],
    ] as const)
      expect(foldersInstalled(paths)).toEqual([...folders])
  })

  test('what waits once more does', () => {
    expect(waitingWith(undefined, [''])).toEqual({ folders: [''] })
    expect(waitingWith({ folders: ['extensions/a'] }, [''])).toEqual({
      folders: ['', 'extensions/a'],
    })
    expect(waitingWith({ folders: ['extensions/a'], installed: true }, [''])).toEqual({
      folders: [''],
    })
  })

  test('what still waits for a restart once a server has started', () => {
    const waits = (...reasons: string[]) => ({ since: '', reasons })
    expect(pendingSince(undefined, waits('a'))).toEqual([])
    expect(pendingSince(waits('a'), waits('a'))).toEqual([])
    expect(pendingSince(waits('a', 'b'), waits('a'))).toEqual(['b'])
    expect(pendingSince(waits('b'), undefined)).toEqual(['b'])
    expect(pendingSince(waits('b'), waits('a'))).toEqual(['b'])
  })
})
