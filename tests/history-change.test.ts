/** Story 1149: a version of a media item or a Library item that a publish made names its change. */
import { describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

closeSites()
const API = `${BACKOFFICE}/crombolo/api`

interface History {
  versions: Array<{ id: string; change?: string }>
}

describe(`History names the change (${dialectUnderTest}, story 1149)`, () => {
  for (const [kind, path] of [
    ['media', 'media-history'],
    ['element', 'history/content'],
  ] as const)
    test(`that published a version of ${kind === 'media' ? 'a media item' : 'a Library item'}`, async () => {
      const s = await workspaceSite()
      const key = await s.workspace('Spring')
      const item = await s.make(kind, 'Prices', null, key)
      const merge = async (workspace: string) => {
        const { changeId } = await s.h.json<{ changeId: string }>(
          `${WORKSPACES}/${workspace}/publish`,
          { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } },
        )
        return changeId
      }
      const first = await merge(key)
      const again = await s.workspace('Again')
      const read = await s.h.json<Record<string, unknown>>(`${V1}/${kind}/${item}`)
      expect(
        await s.status(
          s.h,
          'PUT',
          `${V1}/${kind}/${item}`,
          { ...read, variants: [{ culture: null, segment: null, name: 'New prices' }] },
          again,
        ),
      ).toBe(200)
      const second = await merge(again)
      const { versions } = await s.h.json<History>(`${API}/${path}/${item}/history`)
      expect(versions[0]?.change).toBe(second)
      expect(versions.at(-1)?.change).toBe(first)
    })
})
