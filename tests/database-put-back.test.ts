/** Story 1001: servers left running as their database is put back serve what it holds. */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  appendCacheInstruction,
  currentSchemaState,
  type Db,
  latestCheckpoint,
  recordInLedger,
} from '@crombolo/data'
import { CacheInstructionPoller, type ServerHandle } from '@crombolo/server'
import { createPage, type TreeSite, treeOps, treeSite } from './support/content-tree.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { savedDatabase } from './support/put-back.ts'
import { secondServer } from './support/second-server.ts'

const sites: TreeSite[] = []
const servers: ServerHandle[] = []
const open: Db[] = []
const pollers: CacheInstructionPoller[] = []
afterEach(async () => {
  while (pollers.length > 0) pollers.pop()?.stop()
  while (servers.length > 0) await servers.pop()?.close()
  while (sites.length > 0) await sites.pop()?.close()
  while (open.length > 0) await open.pop()?.close()
})

const home = async (server: ServerHandle) =>
  /<h1>(.*?)<\/h1>/.exec(
    await (await server.fetch(new Request('http://localhost/'))).text(),
  )?.[1] ?? 'none'

describe(`a database put back under its servers (${dialectUnderTest}, story 1001)`, () => {
  /** Two servers on a site whose home page says Before, which is what is put back. */
  const cluster = async () => {
    const s = await treeSite()
    sites.push(s)
    const other = await secondServer(s.h.server)
    servers.push(other)
    const { db } = s.h.server
    const key = await createPage(s, 'Before')
    await treeOps(s).publish(key)
    const says = async (title: string) => {
      expect((await treeOps(s).save(key, 'Home', title)).status).toBe(200)
      expect((await treeOps(s).publish(key)).status).toBe(200)
    }
    const both = [s.h.server, other]
    const served = async () => {
      for (const server of both) await server.poll()
      return [await home(both[0] as ServerHandle), await home(both[1] as ServerHandle)]
    }
    expect(await served()).toEqual(['Before', 'Before'])
    return { s, db, says, served, putBack: await savedDatabase(db) }
  }

  test('each serves what it holds, and what is published after', async () => {
    const { says, served, putBack } = await cluster()
    await says('After')
    await says('Later')
    expect(await served()).toEqual(['Later', 'Later'])
    await putBack()
    expect(await served()).toEqual(['Before', 'Before'])
    await says('Again')
    expect(await served()).toEqual(['Again', 'Again'])
  }, 60_000)

  test('so do they where it has counted as far again before they look', async () => {
    const { s, db, says, served, putBack } = await cluster()
    const other = await createPage(s, 'Other')
    await says('After')
    expect(await served()).toEqual(['After', 'After'])
    const reached = await latestCheckpoint(db)
    await putBack()
    expect(other).toBeTruthy()
    while ((await latestCheckpoint(db)) < reached)
      await appendCacheInstruction(db, { kind: 'content', payload: { key: 'x' }, by: 'elsewhere' })
    expect(await served()).toEqual(['Before', 'Before'])
  }, 60_000)

  test('visitors and editors get their answers as it is put back (story 1073)', async () => {
    const { s, says, served, putBack } = await cluster()
    await says('After')
    await served()
    const visits = async () => {
      const asked = Array.from({ length: 12 }, (_, n) =>
        n % 3 === 0
          ? s.h.call(`${V1}/tree/document/root?skip=0&take=10`)
          : s.h.server.fetch(new Request(`http://localhost/${n % 3 === 1 ? '' : 'nowhere'}`)),
      )
      return (await Promise.all(asked)).map(({ status }) => status)
    }
    const expected = await visits()
    expect(new Set(expected)).toEqual(new Set([200, 404]))
    await visits()
    await putBack()
    for (let n = 0; n < 5; n++) expect(await visits()).toEqual(expected)
    expect(await served()).toEqual(['Before', 'Before'])
    await says('Again')
    expect(await served()).toEqual(['Again', 'Again'])
  }, 60_000)

  /** A server's poller by itself, and what it is told. */
  const watching = async () => {
    const db = await migratedDb()
    open.push(db)
    const told: string[] = []
    const nodeState = await currentSchemaState(db)
    const poller = new CacheInstructionPoller({
      db,
      nodeId: 'watching',
      nodeState: { version: nodeState.version, revision: nodeState.revision },
      onInstruction: (kind) => void told.push(kind),
      onPutBack: () => void told.push('put back'),
    })
    pollers.push(poller)
    const says = () => appendCacheInstruction(db, { kind: 'components', payload: {}, by: 'other' })
    return { db, told, poller, says }
  }

  test('what other servers say afterwards is heard', async () => {
    const { db, told, poller, says } = await watching()
    await says()
    const putBack = await savedDatabase(db)
    await poller.start(0)
    for (let n = 0; n < 3; n++) await says()
    await poller.poll()
    expect(told).toEqual(['components', 'components', 'components'])
    await putBack()
    await poller.poll()
    expect(told.splice(0)).toContain('put back')
    await says()
    await poller.poll()
    expect(told).toEqual(['components'])
    await poller.poll()
    expect(told).toEqual(['components'])
  }, 60_000)

  test('a server that a later release had passed serves again', async () => {
    const { db, poller, says } = await watching()
    await says()
    const putBack = await savedDatabase(db)
    await poller.start(0)
    await recordInLedger(db, { name: 'DropThing', kind: 'contract', durationMs: 1 })
    await db.exec("UPDATE schema_state SET version = '999.0.0'")
    await says()
    await poller.poll()
    expect([poller.readsUnsafe, poller.holding]).toEqual([true, true])
    await putBack()
    await poller.poll()
    await poller.poll()
    expect([poller.readsUnsafe, poller.holding, poller.behind]).toEqual([false, false, false])
  }, 60_000)
})
