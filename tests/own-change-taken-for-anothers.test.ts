/**
 * Story 1297: a server that has just changed Main's definitions doesn't take that change for
 * another server's, so the next change made there is taken, however soon it follows.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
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

  test('each is taken by the route of the site’s own settings', async () => {
    const refused: string[] = []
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
      if (!answer.ok) refused.push(`${n}: ${answer.status} ${await answer.text()}`)
    }
    for (let n = 0; n < TIMES; n += 1) await edit(n)
    expect(refused).toEqual([])
  })
})
