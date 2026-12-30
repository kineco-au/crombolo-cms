/** Story 1159: one item put in order in a workspace, and undone, is where Main has it again. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const KINDS = ['document', 'media'] as const
type Kind = (typeof KINDS)[number]
let s: OperationsSite
afterEach(async () => {
  try {
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
})

/** Items of one letter beneath a parent, and a workspace. */
async function letters(kind: Kind, names: string) {
  s = await operationsSite()
  const parent = await s.make(kind, 'Parent')
  const keys = new Map<string, string>()
  const make = async (name: string, workspace?: string) =>
    void keys.set(name, await s.make(kind, name, parent, workspace))
  for (const name of names) await make(name)
  const keyOf = (name: string) => keys.get(name) as string
  const workspace = await s.opened()
  const sort = (order: string, where = workspace) =>
    s.ok(
      'PUT',
      `/${kind}/sort`,
      {
        parent: { id: parent },
        sorting: [...order].map((name, sortOrder) => ({ id: keyOf(name), sortOrder })),
      },
      where,
    )
  const waiting = async (of = workspace) => {
    const workspaces = new WorkspaceRepository(s.db)
    return workspaces.pending((await workspaces.byKey(of))?.id as number)
  }
  const undo = (name: string) =>
    s.ok('DELETE', `${WORKSPACES}/${workspace}/changes`, { page: keyOf(name) })
  /** Their names in Main in order, no two of them at one place. */
  const shown = async () => {
    const { items } = await new DocumentRepository(s.db).ofKind(kind).children(parent, 0, 100)
    const places = items.map(({ sortOrder }) => sortOrder)
    expect(places).toEqual([...new Set(places)])
    return items.map(({ key }) => [...keys].find(([, each]) => each === key)?.[0]).join('')
  }
  const published = async (which = workspace) => {
    await s.publishing(which)
    return shown()
  }
  return { parent, keys, make, keyOf, workspace, sort, waiting, undo, shown, published }
}

describe(`undoing an order in a workspace (${dialectUnderTest}, story 1159)`, () => {
  for (const kind of KINDS) {
    for (const [how, order, dragged] of [
      ['first to last', 'BCDA', 'A'],
      ['last to first', 'DABC', 'D'],
      ['first into the middle', 'BCAD', 'A'],
      ['last into the middle', 'ADBC', 'D'],
    ] as const)
      test(`${kind}, one dragged from ${how}: nothing is left waiting, and Main is as it was`, async () => {
        const { sort, undo, waiting, published, make, workspace } = await letters(kind, 'ABCD')
        await sort(order)
        await undo(dragged)
        expect(await waiting()).toEqual([])
        await make('N', workspace)
        expect(await published()).toBe('ABCDN')
      })

    for (const [undone, left] of [
      ['A', 'ACBD'],
      ['C', 'BDCA'],
    ] as const)
      test(`${kind}, two dragged and ${undone} undone: the rest stay in the workspace’s order`, async () => {
        const { sort, undo, published } = await letters(kind, 'ABCD')
        await sort('BCDA')
        await sort('CBDA')
        await undo(undone)
        expect(await published()).toBe(left)
      })

    test(`${kind}, both dragged and both undone: nothing is left waiting`, async () => {
      const { sort, undo, waiting, shown } = await letters(kind, 'ABCD')
      await sort('CBDA')
      await undo('A')
      await undo('C')
      expect(await waiting()).toEqual([])
      expect(await shown()).toBe('ABCD')
    })

    for (const [order, left] of [
      ['BMCDA', 'ABMCD'],
      ['MBCDA', 'MABCD'],
      ['BCDAM', 'ABCDM'],
    ] as const)
      test(`${kind}, ${order} with M made in the workspace: ${left}`, async () => {
        const { make, workspace, sort, undo, published } = await letters(kind, 'ABCD')
        await make('M', workspace)
        await sort(order)
        await undo('A')
        expect(await published()).toBe(left)
      })

    test(`${kind}, with one the workspace moved in: it goes last still`, async () => {
      const { parent, keys, workspace, sort, undo, published } = await letters(kind, 'ABCD')
      const moved = await s.make(kind, 'X')
      keys.set('X', moved)
      await s.ok('PUT', `/${kind}/${moved}/move`, { target: { id: parent } }, workspace)
      await sort('CBDA')
      await undo('A')
      expect(await published()).toBe('ACBDX')
    })

    test(`${kind}, with one Main made since: it stays last`, async () => {
      const { make, sort, undo, published } = await letters(kind, 'ABCD')
      await sort('CBDA')
      await make('N')
      await undo('A')
      expect(await published()).toBe('ACBDN')
    })

    test(`${kind}, by its waiting row`, async () => {
      const { keyOf, workspace, sort, waiting, published } = await letters(kind, 'ABCD')
      await sort('CBDA')
      const row = (await waiting()).find(({ key }) => key === keyOf('A'))
      await s.ok('DELETE', `${WORKSPACES}/${workspace}/pending/${row?.nodeId}`)
      expect(await published()).toBe('ACBD')
    })

    test(`${kind}, by a move to another workspace, and in one it is copied to`, async () => {
      const { keyOf, workspace, sort, waiting, shown } = await letters(kind, 'ABCD')
      const other = await s.opened()
      await s.change(kind, keyOf('A'), 'Edited', workspace)
      await sort('CBDA')
      await sort('BCDA', other)
      await s.ok('POST', `${WORKSPACES}/${workspace}/changes/copy`, {
        to: other,
        page: keyOf('A'),
        move: true,
        confirm: true,
      })
      expect((await waiting(other)).filter(({ kind: each }) => each === 'sort')).toEqual([])
      await s.publishing(other)
      expect(await shown()).toBe('ABCD')
      await s.publishing(workspace)
      expect(await shown()).toBe('ACBD')
    })

    test(`${kind}, what has no order of its own there: undoing its text leaves the order`, async () => {
      const { make, keyOf, workspace, sort, undo, published } = await letters(kind, 'ABCD')
      await sort('CBDA')
      await make('N')
      await s.change(kind, keyOf('N'), 'Edited', workspace)
      await undo('N')
      expect(await published()).toBe('CBDAN')
    })
  }
})
