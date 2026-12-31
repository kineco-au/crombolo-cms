/** Story 1214: an approver's mark holds as much of an item's name as its column does. */
import { afterEach, describe, expect, test } from 'bun:test'
import { WorkspaceMarkRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, site } from './support/waiting-workspaces.ts'

afterEach(closeSites)

/** As long as a page's name may be: what is said of its deletion is longer. */
const NAME = 'Policies'.padEnd(255, 's')
const TITLE = `${NAME} deleted`

/** A workspace that deletes a page of that name, sent for approval. */
async function deleting() {
  const s = await site()
  const page = await s.page('policy', NAME)
  const key = await s.workspace('Clear out', [])
  await s.ok(
    await s.call(
      s.people.editor,
      'PUT',
      `${V1}/document/${page}/move-to-recycle-bin`,
      undefined,
      key,
    ),
  )
  await s.send(key)
  const { id } = (await new WorkspaceRepository(s.db).byKey(key)) as { id: number }
  const names = async () =>
    (await new WorkspaceMarkRepository(s.db).forWorkspace(id)).map((mark) => mark.itemName)
  return { s, key, id, page, names }
}

describe(`a loss with a long title (${dialectUnderTest}, story 1214)`, () => {
  test('is approved, its mark holding the title cut', async () => {
    const { s, key, names } = await deleting()
    await s.approve(s.people.legal, key, { hold: true })
    expect(await names()).toContain(TITLE.slice(0, 255))
  })

  test('any mark is cut by the one function that writes it', async () => {
    const { s, id, page, names } = await deleting()
    const marks = new WorkspaceMarkRepository(s.db)
    const at = {
      workspaceId: id,
      workflow: 'legalReview',
      stage: 'review',
      itemKind: 'page',
      itemKey: page,
    }
    const mark = {
      mark: 'accepted',
      note: null,
      version: '',
      requestId: null,
      markedBy: crypto.randomUUID(),
    } as const
    await marks.set(at, { ...mark, itemName: 'a'.repeat(300) })
    expect(await names()).toEqual(['a'.repeat(255)])
    await marks.set(at, { ...mark, itemName: 'Short' })
    expect(await names()).toEqual(['Short'])
  })
})
