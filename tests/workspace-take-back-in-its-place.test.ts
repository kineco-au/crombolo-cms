/** Story 1163: a move or a deletion taken back in a workspace leaves the item where Main has it. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const KINDS = ['document', 'media', 'element'] as const
type Kind = (typeof KINDS)[number]
let s: OperationsSite
afterEach(async () => {
  try {
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
})

/** A, B, C and D beneath a parent, or at the Library's top level, and somewhere to move one. */
async function letters(kind: Kind) {
  s = await operationsSite()
  const folder = async (name: string) =>
    s.keyOf(await s.ok('POST', '/element/folder', { name, parent: null }))
  const parent = kind === 'element' ? null : await s.make(kind, 'Parent')
  const elsewhere = kind === 'element' ? await folder('Elsewhere') : await s.make(kind, 'Elsewhere')
  const keys = new Map<string, string>()
  for (const name of 'ABCD') keys.set(name, await s.make(kind, name, parent))
  const keyOf = (name: string) => keys.get(name) as string
  const workspace = await s.opened()
  const id = (await new WorkspaceRepository(s.db).byKey(workspace))?.id as number
  const sort = async (order: string) => {
    const sorting = [...order].map((name, sortOrder) => ({ key: keyOf(name), sortOrder }))
    const pages = new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
      .ofKind(kind)
      .inWorkspace(id)
    expect(await pages.sort(parent, sorting)).toBe('sorted')
  }
  const away = {
    move: (name: string) =>
      s.ok('PUT', `/${kind}/${keyOf(name)}/move`, { target: { id: elsewhere } }, workspace),
    bin: (name: string) =>
      s.ok('PUT', `/${kind}/${keyOf(name)}/move-to-recycle-bin`, undefined, workspace),
  }
  const undo = (name: string) =>
    s.ok('DELETE', `${WORKSPACES}/${workspace}/changes`, { page: keyOf(name) })
  const moveBack = (name: string) =>
    s.ok(
      'PUT',
      `/${kind}/${keyOf(name)}/move`,
      { target: parent ? { id: parent } : null },
      workspace,
    )
  /** Their names in Main in order, no two of them at one place, once it is published. */
  const published = async () => {
    await s.publishing(workspace)
    const { items } = await new DocumentRepository(s.db).ofKind(kind).children(parent, 0, 100)
    const shown = items.flatMap(({ key, sortOrder }) => {
      const name = [...keys].find(([, each]) => each === key)?.[0]
      return name ? [{ name, sortOrder }] : []
    })
    expect(new Set(shown.map(({ sortOrder }) => sortOrder)).size).toBe(shown.length)
    return shown.map(({ name }) => name).join('')
  }
  return { away, keyOf, moveBack, published, sort, undo, workspace, id }
}

describe(`a move or a deletion taken back in a workspace (${dialectUnderTest}, story 1163)`, () => {
  for (const kind of KINDS) {
    for (const how of ['move', 'bin'] as const) {
      test(`${kind}, ${how}: the first is first again among the others, put in order since`, async () => {
        const { away, sort, undo, published } = await letters(kind)
        await away[how]('A')
        await sort('CBD')
        await undo('A')
        expect(await published()).toBe('ACBD')
      })

      test(`${kind}, ${how}: the last is last again`, async () => {
        const { away, sort, undo, published } = await letters(kind)
        await away[how]('D')
        await sort('CBA')
        await undo('D')
        expect(await published()).toBe('CBAD')
      })

      test(`${kind}, ${how}: with no order given there, Main is as it was`, async () => {
        const { away, undo, published } = await letters(kind)
        await away[how]('B')
        await undo('B')
        expect(await published()).toBe('ABCD')
      })
    }

    test(`${kind}: moved back to where Main has it`, async () => {
      const { away, sort, moveBack, published } = await letters(kind)
      await away.move('A')
      await sort('CBD')
      await moveBack('A')
      expect(await published()).toBe('ACBD')
    })

    test(`${kind}: by its waiting row`, async () => {
      const { away, sort, keyOf, id, workspace, published } = await letters(kind)
      await away.bin('A')
      await sort('CBD')
      const waiting = await new WorkspaceRepository(s.db).pending(id)
      const row = waiting.find(({ key }) => key === keyOf('A'))
      await s.ok('DELETE', `${WORKSPACES}/${workspace}/pending/${row?.nodeId}`)
      expect(await published()).toBe('ACBD')
    })
  }
})
