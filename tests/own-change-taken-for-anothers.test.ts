/**
 * Story 1297: a server that has just changed Main's definitions doesn't take that change for
 * another server's, so the next change made there is taken, however soon it follows.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { appendSchemaState, currentSchemaState, type Db, SERVER_BEHIND } from '@crombolo/data'
import { VERSION } from '@crombolo/server'
import { createSchemaFollower, filesHeldBack } from '../packages/server/src/schema-follow.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import {
  ACCEPT,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

setDefaultTimeout(180_000)

const TIMES = 25

/** The database as read by a query that waits for a free connection: nothing is read until `free`. */
function waiting(db: Db, free: Promise<void>): Db {
  const late = (target: object): object =>
    new Proxy(target, {
      get(on, name) {
        const value = Reflect.get(on, name, on)
        if (typeof value !== 'function') return value
        return (...args: unknown[]) =>
          String(name).startsWith('execute')
            ? free.then(() => value.apply(on, args))
            : late(value.apply(on, args))
      },
    })
  return new Proxy(db, {
    get: (on, name) => (name === 'q' ? late(on.q) : Reflect.get(on, name, on)),
  })
}

describe(`changes of types one after the other on one server (${dialectUnderTest})`, () => {
  let s: OperationsSite
  let polling: Promise<void>
  let stop: boolean
  beforeEach(async () => {
    s = await operationsSite({
      config: {
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
        },
      },
    })
    stop = false
    // What the server does every second or two, and at each announcement, without a pause between.
    polling = (async () => {
      while (!stop) {
        await s.h.server.poll()
        await Bun.sleep(1)
      }
    })()
  })
  afterEach(async () => {
    stop = true
    await polling
    await s.close()
  })

  const send = (method: string, path: string, body: unknown, workspace?: string) =>
    s.h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })

  test('each is taken', async () => {
    const path = `${V1}/document-type/${s.pageType}`
    const spaces: string[] = []
    const refused: string[] = []
    for (let n = 0; n < TIMES; n += 1) {
      const workspace = await s.opened()
      spaces.push(workspace)
      const now = (await (
        await s.h.call(path, { headers: { 'crombolo-workspace': workspace } })
      ).json()) as Record<string, unknown>
      const saved = await send('PUT', path, { ...now, description: `Said ${n}` }, workspace)
      if (!saved.ok) refused.push(`save ${n}: ${saved.status} ${await saved.text()}`)
      const published = await send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: ACCEPT })
      if (!published.ok) refused.push(`publish ${n}: ${published.status} ${await published.text()}`)
    }
    expect(refused).toEqual([])
  })

  const edit = async (n: number) => {
    const answer = await s.h.call('/crombolo/remote/v1/environments/production/schema/edits', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        edits: {
          [`member-types/kind${n}.type.ts`]: `import { memberType } from '@crombolo/crombolo/schema'\n\nexport const kind${n} = memberType({ name: 'Kind ${n}' })\n`,
        },
      }),
    })
    return answer.ok ? [] : [`${n}: ${answer.status} ${await answer.text()}`]
  }

  test('each is taken by the route of the site’s own settings', async () => {
    const refused: string[] = []
    for (let n = 0; n < TIMES; n += 1) refused.push(...(await edit(n)))
    expect(refused).toEqual([])
  })

  /** The server looking for others' changes, its first read waiting until `free`. */
  const looking = async () => {
    stop = true
    await polling
    const { db, config, schema } = s.h.server
    const { follow } = createSchemaFollower({
      db,
      config,
      nodeState: schema.nodeState,
      moved: false,
      owns: true,
    })
    let free = () => {}
    const read = follow(waiting(db, new Promise<void>((go) => (free = go))))
    return {
      looked: () => {
        free()
        return read
      },
    }
  }
  /** What another server of this release does to the database as it raises a version. */
  const raisedElsewhere = async () => {
    const { db } = s.h.server
    const { version, revision } = await currentSchemaState(db)
    const raised = `${version}.1`
    await appendSchemaState(db, {
      version: raised,
      revision,
      status: 'current',
      raisedIn: VERSION,
    })
    return raised
  }

  test('the next is taken where the server looked for others’ as it made the last', async () => {
    const { looked } = await looking()
    expect(await edit(1)).toEqual([])
    await looked()
    expect(filesHeldBack(s.h.server.config)).toBeUndefined()
    expect(await edit(2)).toEqual([])
  })

  for (const own of [false, true])
    test(`another server’s is taken up, and holds the files back until then${own ? ', on top of its own' : ''}`, async () => {
      const { looked } = await looking()
      if (own) expect(await edit(1)).toEqual([])
      const raised = await raisedElsewhere()
      await looked()
      expect(s.h.server.schema.nodeState.version).toBe(raised)
      expect(filesHeldBack(s.h.server.config)).toBe(SERVER_BEHIND)
      expect((await edit(2)).join()).toContain(SERVER_BEHIND)
    })
})
