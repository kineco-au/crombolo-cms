/**
 * Story 1159: a change taken out of a workspace by a copy, or by another's in a release, leaves what
 * was made in that item where an undo does.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository, SystemNodes, type Workspace, WorkspaceRepository } from '@crombolo/data'
import { giveValue } from '../packages/server/src/workspace-give.ts'
import { dialectUnderTest } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

let s: OperationsSite
afterEach(async () => {
  try {
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
})

describe(`made in what Main has in the bin (${dialectUnderTest}, story 1159)`, () => {
  const begun = async () => {
    s = await operationsSite()
    const above = await s.make('document', 'Above')
    const page = await s.make('document', 'Page', above)
    const [from, to] = [await s.opened(), await s.opened()]
    await s.change('document', page, 'Edited', from)
    return { above, page, from, to }
  }
  const held = async (key: string) => (await new WorkspaceRepository(s.db).byKey(key)) as Workspace
  /** Where one made in a workspace is, and what waits for it there. */
  const place = async (key: string, workspace: string) => {
    const { id } = await held(workspace)
    const node = await new NodeRepository(s.db, { workspace: id }).byKey(key)
    const waiting = (await new WorkspaceRepository(s.db).pending(id)).filter((p) => p.key === key)
    return { at: node?.parentId, binned: node?.trashed, waits: waiting.map(({ kind }) => kind) }
  }
  const LOST = { at: SystemNodes.Root, binned: false, waits: ['orphaned' as const] }

  test('a copy that replaces a move out of it leaves it at the top level, its place lost', async () => {
    const { above, page, from, to } = await begun()
    await s.ok('PUT', `/document/${page}/move`, { target: null }, to)
    const made = await s.make('document', 'Made', page, to)
    await s.ok('PUT', `/document/${above}/move-to-recycle-bin`)
    await s.ok('POST', `${WORKSPACES}/${from}/changes/copy`, { to, page, confirm: true })
    expect(await place(made, to)).toEqual(LOST)
  })

  test('a copy that brings a move out of it leaves it where it was made', async () => {
    const { above, page, from, to } = await begun()
    await s.ok('PUT', `/document/${page}/move`, { target: null }, from)
    await s.ok('PUT', `/document/${page}/move`, { target: null }, to)
    const made = await s.make('document', 'Made', page, to)
    const was = await place(made, to)
    await s.ok('PUT', `/document/${above}/move-to-recycle-bin`)
    await s.ok('POST', `${WORKSPACES}/${from}/changes/copy`, { to, page, confirm: true })
    expect(await place(made, to)).toEqual(was)
  })

  test('a deletion given up for another’s change leaves it at the top level, its place lost', async () => {
    const { above, page, from, to } = await begun()
    const made = await s.make('document', 'Made', page, to)
    await s.ok('PUT', `/document/${page}/move-to-recycle-bin`, undefined, to)
    await s.ok('PUT', `/document/${above}/move-to-recycle-bin`)
    const repository = { nodeState: s.h.server.schema.nodeState }
    const conflict = { kind: 'document', key: page, field: '@deleted' } as const
    const [theirs, own] = [await held(from), await held(to)]
    expect(
      await s.db.transaction((tx) => giveValue(tx, { repository }, theirs, own, conflict)),
    ).toBe(true)
    expect(await place(made, to)).toEqual(LOST)
  })
})
