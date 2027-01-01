/**
 * Story 1268: a page is answered as it was, on every server, while a change to its type is published
 * and taken up, and while another server starts on the same folder.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import type { ServerHandle } from '@crombolo/server'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { secondServer } from './support/second-server.ts'

const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const typesOf = async (server: ServerHandle) => {
  const health = await server.fetch(new Request('http://localhost/health'))
  return ((await health.json()) as { version: string }).version
}

async function site(ownFolder: boolean) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const cache = mkdtempSync(join(process.cwd(), 'output', 'page-served-'))
  closing.push(() => rmSync(cache, { recursive: true, force: true }))
  const s = await contentSite({
    componentsCacheDir: join(cache, 'components'),
    schemaCacheDir: join(cache, 'schema'),
    schemaWritable: true,
    deliveryApi: { enabled: true, publicAccess: true },
  })
  closing.push(s.close)
  const { h, root } = s
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const made = await h.post(`${V1}/document`, {
    documentType: { id: type },
    parent: null,
    template: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
    variants: [{ culture: null, segment: null, name: 'Welcome' }],
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const key = made.headers.get('location')?.split('/').pop()
  const live = await h.put(`${V1}/document/${key}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  expect(live.status, await live.clone().text()).toBe(200)

  let folders = {}
  if (ownFolder) {
    const own = join(cache, 'beside')
    cpSync(root, own, { recursive: true })
    folders = {
      siteDir: own,
      schemaDir: join(own, 'schema'),
      componentsDir: join(own, 'components'),
      componentsCacheDir: join(own, '.cache', 'components'),
      schemaCacheDir: join(own, '.cache', 'schema'),
    }
  }
  const start = async (nodeId: string): Promise<ServerHandle> => {
    const server = await secondServer(h.server, { ...folders, nodeId })
    closing.push(() => server.close())
    return server
  }
  const typeChanged = async () => {
    const model = await h.json<{ properties: Array<Record<string, unknown>> }>(
      `${V1}/document-type/${type}`,
    )
    const extra = { id: crypto.randomUUID(), alias: 'extra', name: 'Extra', sortOrder: 9 }
    const saved = await h.put(`${V1}/document-type/${type}`, {
      ...model,
      properties: [...model.properties, { ...model.properties[0], ...extra }],
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  return { h, start, typeChanged, paths: ['/', `/umbraco/delivery/api/v2/content/item/${key}`] }
}

/** Asks each server for the page without a pause until `work` is done, and a while after. */
async function askedThroughout(
  servers: readonly ServerHandle[],
  paths: readonly string[],
  work: () => Promise<unknown>,
) {
  const asked = { times: 0, wrong: new Map<string, number>() }
  let over = false
  const ask = async (server: ServerHandle, path: string) => {
    while (!over) {
      const answer = await server.fetch(new Request(`http://localhost${path}`))
      const text = await answer.text()
      asked.times++
      if (answer.status !== 200 || !text.includes('Welcome')) {
        const kept = answer.headers.get('cache-control')
        const said = `${server.config.nodeId} ${path} ${answer.status} ${text.slice(0, 80)} (${kept})`
        asked.wrong.set(said, (asked.wrong.get(said) ?? 0) + 1)
      }
      await Bun.sleep(1)
    }
  }
  const asking = servers.flatMap((server) => paths.map((path) => ask(server, path)))
  try {
    await Bun.sleep(50)
    await work()
    await Bun.sleep(1_500)
  } finally {
    over = true
  }
  await Promise.all(asking)
  expect(asked.times).toBeGreaterThan(servers.length * 4)
  return Object.fromEntries(asked.wrong)
}

for (const ownFolder of [false, true])
  describe(`a page on a server beside, with ${ownFolder ? 'a folder of its own' : 'the same folder'} (${dialectUnderTest}, story 1268)`, () => {
    test('is served while a change to its type is published and taken up', async () => {
      const s = await site(ownFolder)
      const beside = await s.start('beside')
      const wrong = await askedThroughout([s.h.server, beside], s.paths, async () => {
        await s.typeChanged()
        await beside.poll()
      })
      expect(wrong).toEqual({})
      const taken = await typesOf(beside)
      expect([taken === '1.0.0', taken]).toEqual([false, await typesOf(s.h.server)])
    })

    for (const changed of [false, true])
      test(`is served while another server starts${changed ? ', once its type was changed' : ''}`, async () => {
        const s = await site(ownFolder)
        const beside = await s.start('beside')
        const wrong = await askedThroughout([s.h.server, beside], s.paths, async () => {
          if (changed) await s.typeChanged()
          await s.start('later')
          await beside.poll()
        })
        expect(wrong).toEqual({})
      })
  })
