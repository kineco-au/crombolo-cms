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
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite } from './support/deploying-site.ts'
import { BACKOFFICE } from './support/harness.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'

const WAITS = 'Its code takes effect once the site restarts.'

let registry: TestRegistry
let site: DeployingSite
let watching = () => {}

beforeAll(async () => {
  registry = testRegistry()
  site = await deployingSite({
    files: { 'package.json': '{ "name": "site" }\n', 'bunfig.toml': registry.bunfig },
  })
}, 60_000)
afterEach(() => {
  watching()
  rmSync(join(site.root, '.crombolo', 'restart-pending.json'), { force: true })
})
afterAll(async () => {
  await site.close()
  await registry.stop()
})

type Word = ReturnType<TestRegistry['package']>
const publish = async ({ json, lock }: Word) => {
  const made = await site.ok(await site.send('POST', site.workspaces, { name: 'Packages' }))
  const { key } = (await made.json()) as { key: string }
  for (const [path, text] of Object.entries({ 'package.json': json, 'bun.lock': lock }))
    await site.ok(await site.send('PUT', `${site.workspaces}/${key}/site-files`, { path, text }))
  const done = await site.ok(await site.send('POST', `${site.workspaces}/${key}/publish`, {}))
  return (await done.json()) as { changeId: string; warnings: string[] }
}
const undo = async (id: string) => {
  const done = await site.ok(
    await site.send('POST', `${BACKOFFICE}/crombolo/api/changes/${id}/revert`, {}),
  )
  return (await done.json()) as { warnings: string[] }
}
const installed = ({ name }: Word) =>
  existsSync(join(site.root, 'node_modules', name, 'package.json'))
const unfinished = () => cutShort(site.h.db, site.h.server.config)

describe(`the packages of a change (${dialectUnderTest})`, () => {
  test('are installed by its publish, and those before it by its undo', async () => {
    const [first, second] = [registry.package(), registry.package()]
    const one = await publish(first)
    expect(one.warnings).toEqual([WAITS])
    expect(installed(first)).toBe(true)
    expect(restartPending(site.root)).toBeDefined()
    const said = (await siteStatus(site.h.server.config)).warnings
    expect(said.some((line) => line.includes('bun.lock and package.json published'))).toBe(true)

    const two = await publish(second)
    expect([installed(first), installed(second)]).toEqual([false, true])
    expect((await undo(two.changeId)).warnings).toEqual([WAITS])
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
    watching()
    await undo(done.changeId)
    expect(site.text('package.json')).toBe(before.json)
    expect(installed(before)).toBe(true)
    expect(await unfinished()).toEqual([])
  }, 60_000)
})
