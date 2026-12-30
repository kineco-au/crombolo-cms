/** Story 1001: two servers, each with its own disk, publish types at once: neither loses the other's. */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import type { ServerHandle } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, resumed, V1 } from './support/harness.ts'
import { secondServer } from './support/second-server.ts'
import { meanwhile } from './support/stopped-at.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

describe(`types from two servers at once (${dialectUnderTest}, story 1001)`, () => {
  let s: OperationsSite
  let second: ServerHandle
  let there: Harness
  let disk: string
  let model: Record<string, unknown>

  beforeEach(async () => {
    s = await operationsSite()
    model = await s.read(`/document-type/${s.pageType}`)
  }, 120_000)
  afterEach(async () => {
    await second?.close()
    if (disk) rmSync(disk, { recursive: true, force: true })
    disk = ''
    await s?.close()
  })

  /** The second server started anew on the files the first has now, as a deploy leaves it. */
  const deployed = async () => {
    await second?.close()
    if (disk) rmSync(disk, { recursive: true, force: true })
    disk = `${s.root}-second`
    cpSync(s.root, disk, { recursive: true })
    second = await secondServer(s.h.server, {
      siteDir: disk,
      schemaDir: join(disk, 'schema'),
      componentsDir: join(disk, 'components'),
      componentsCacheDir: join(disk, '.cache', 'components'),
      mediaDir: join(disk, 'media'),
    })
    there = resumed(second, s.h.cookie())
  }
  const typeCalled = (alias: string) => {
    const { id: _, ...rest } = model
    return { ...rest, id: crypto.randomUUID(), alias, name: alias, properties: [], containers: [] }
  }
  const send = (h: Harness, path: string, body: unknown, workspace?: string) =>
    h.call(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
  const workspaceWith = async (alias: string) => {
    const workspace = await s.opened()
    expect((await send(s.h, `${V1}/document-type`, typeCalled(alias), workspace)).status).toBe(201)
    return workspace
  }
  const publish = (h: Harness, workspace: string) =>
    send(h, `${WORKSPACES}/${workspace}/publish`, { accept: [] })
  const kept = async (...aliases: string[]) => {
    const types = new ContentTypeRepository(s.db)
    return Promise.all(aliases.map(async (alias) => Boolean(await types.byAlias(alias))))
  }

  /** `second` asked for as `first` is about to be made, so it arrives before and is done after. */
  const atOnce = async (first: () => Promise<Response>, then: () => Promise<unknown>) => {
    let other: Promise<unknown> = Promise.resolve()
    const answer = await meanwhile(
      'publish:all-written',
      async () => {
        other = then()
        await Bun.sleep(300)
      },
      first,
    )
    expect(answer.status).toBe(200)
    return other
  }

  test('publishing a workspace from each: the second goes in, at once or after it is refused', async () => {
    const [one, two] = [await workspaceWith('fromFirst'), await workspaceWith('fromSecond')]
    await deployed()
    const refused = (await atOnce(
      () => publish(s.h, one),
      () => publish(there, two),
    )) as Response
    // Story 1066: it may have taken up the first's as it waited, and publishes on top of them.
    const went = refused.status === 200
    expect(await kept('fromFirst', 'fromSecond')).toEqual([true, went])
    if (!went) {
      expect(refused.status).toBe(409)
      expect(await refused.text()).toMatch(/being updated|behind/)
      await deployed()
      expect((await publish(there, two)).status).toBe(200)
    }
    expect(await kept('fromFirst', 'fromSecond')).toEqual([true, true])
  }, 120_000)

  test('one that goes live by its time waits', async () => {
    const [one, two] = [await workspaceWith('fromHand'), await workspaceWith('fromTime')]
    const at = new Date(Date.now() + 60_000)
    await s.ok('POST', `${WORKSPACES}/${two}/publish`, { at: at.toISOString() })
    await deployed()
    await atOnce(
      () => publish(s.h, one),
      () => second.runScheduledWorkspaces(new Date(at.getTime() + 1_000)),
    )
    expect((await kept('fromHand'))[0]).toBe(true)
    await deployed()
    await second.runScheduledWorkspaces(new Date(at.getTime() + 60_000))
    expect(await kept('fromHand', 'fromTime')).toEqual([true, true])
  }, 120_000)

  test('a type saved in Main from each', async () => {
    aboutMain('1119')
    await deployed()
    const [first, other] = await Promise.all([
      send(s.h, `${V1}/document-type`, typeCalled('savedFirst')),
      send(there, `${V1}/document-type`, typeCalled('savedSecond')),
    ])
    const made = [first.status === 201, other.status === 201]
    expect(made).toContain(true)
    expect(await kept('savedFirst', 'savedSecond')).toEqual(made)
  }, 120_000)
})
