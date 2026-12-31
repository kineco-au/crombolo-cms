/** Story 1215: what a publish records of a parent's order is all of it, however many it holds. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ChangeRepository, DocumentRepository, orderPath } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { generatedKey, generateMediaLibrary } from './support/media-library.ts'
import { CHANGES, changesOf, closeChanges } from './support/operation-site.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const ITEMS = Number(Bun.env.CROMBOLO_ORDER_ITEMS ?? 10_001)

let s: OperationsSite
let folder: string
beforeAll(async () => {
  s = await operationsSite()
  const { nodeState } = s.h.server.schema
  folder = (await generateMediaLibrary(s.db, ITEMS, { nodeState })).folder.key
  await closeChanges(s)
}, 600_000)
afterAll(async () => {
  // Not `s.close()`, which finds the generated items' files missing.
  await s?.h.db.close()
})

/** How long a step takes and how far memory rose, printed and not asserted. */
async function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
  const [began, rss] = [performance.now(), process.memoryUsage().rss]
  const result = await run()
  const [ms, mb] = [performance.now() - began, (process.memoryUsage().rss - rss) / 1024 ** 2]
  console.log(
    `  ${label} (${ITEMS} items, ${dialectUnderTest}): ${Math.round(ms)} ms, ${Math.round(mb)} MB`,
  )
  return result
}

describe(`the order of ${ITEMS.toLocaleString('en')} items (${dialectUnderTest}, story 1215)`, () => {
  const inOrder = Array.from({ length: ITEMS }, (_, n) => generatedKey(n))
  const now = async () =>
    (
      await new DocumentRepository(s.db, { kind: 'media' }).children(
        folder,
        0,
        Number.MAX_SAFE_INTEGER,
      )
    ).items.map(({ key }) => key)
  const same = (is: readonly string[], as: readonly string[]) =>
    expect([is.length, is.findIndex((key, n) => key !== as[n])]).toEqual([as.length, -1])

  test('is recorded whole by a publish, and put back whole by its undo', async () => {
    const other = inOrder.toReversed()
    const here = await s.opened()
    const sorting = other.map((id, sortOrder) => ({ id, sortOrder }))
    await timed('put in order', () =>
      s.ok('PUT', '/media/sort', { parent: { id: folder }, sorting }, here),
    )
    await timed('published', () => s.publishing(here))
    same(await now(), other)

    const change = (await changesOf(s))[0] as string
    const items = await new ChangeRepository(s.db).itemsOf(change, { pages: true })
    const order = items.find(({ path }) => path === orderPath(folder))
    same(JSON.parse(order?.before ?? '[]'), inOrder)
    same(JSON.parse(order?.after ?? '[]'), other)

    // Undone in Main it writes a line for each item: 128 s on Postgres.
    const undone = await timed('undone in a workspace', () =>
      s.ok('POST', `${CHANGES}/${change}/revert`, { inWorkspace: true }),
    )
    const { undoWorkspace } = (await undone.json()) as { undoWorkspace: { key: string } }
    await timed('the undo published', () => s.publishing(undoWorkspace.key))
    same(await now(), inOrder)
  }, 600_000)
})
