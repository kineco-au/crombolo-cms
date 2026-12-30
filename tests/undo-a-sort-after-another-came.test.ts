/** Story 1133: undoing a change of order leaves what was put among those items since where it is. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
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

const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string

/** So that what is done next by hand is a change of its own. */
const closed = () =>
  s.db.exec('UPDATE content_transfer_run SET closed_at = started_at WHERE closed_at IS NULL')

const UNDONE: Record<string, (change: string) => Promise<void>> = {
  'in Main': async (change) => void (await s.ok('POST', `${CHANGES}/${change}/revert`, {})),
  'in a workspace': async (change) => {
    const answer = await s.ok('POST', `${CHANGES}/${change}/revert`, { inWorkspace: true })
    const { undoWorkspace } = (await answer.json()) as { undoWorkspace: { key: string } }
    await s.publishing(undoWorkspace.key, ['in-recycle-bin'])
  },
  'by `crombolo site revert`': async (change) => {
    const { nodeId, backOfficePath } = s.h.server.config
    const done = await revertRun(s.db, change, { nodeId, backOfficePath, mayOpen: 'everyone' })
    expect(done.check.outstanding.map((f) => f.message)).toEqual([])
    expect(done.runId).toBeTruthy()
  },
}

/** Items of one letter beneath a parent, or at the top level beside nothing else. */
async function letters(kind: Kind, names: string, atTop = false) {
  s = await operationsSite()
  const parent = atTop ? null : await s.make(kind, 'Parent')
  const pages = () => new DocumentRepository(s.db).ofKind(kind)
  if (atTop)
    for (const { key } of (await pages().children(null, 0, 100)).items)
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`)
  const keys = new Map<string, string>()
  const make = async (name: string, workspace?: string) =>
    void keys.set(name, await s.make(kind, name, parent, workspace))
  for (const name of names) await make(name)
  const keyOf = (name: string) => keys.get(name) as string
  const sort = (order: string, workspace?: string) =>
    s.ok(
      'PUT',
      `/${kind}/sort`,
      {
        parent: parent && { id: parent },
        sorting: [...order].map((name, sortOrder) => ({ id: keyOf(name), sortOrder })),
      },
      workspace,
    )
  /** Their names in order, no two of them at one place. */
  const shown = async () => {
    const { items } = await pages().children(parent, 0, 100)
    const places = items.map(({ sortOrder }) => sortOrder)
    expect(places).toEqual([...new Set(places)])
    return items.map(({ key }) => [...keys].find(([, each]) => each === key)?.[0]).join('')
  }
  /** A workspace published, by the change it made. */
  const published = async (act: (workspace: string) => Promise<unknown>) => {
    const workspace = await s.opened()
    await act(workspace)
    await s.publishing(workspace, ['page-deleted', 'in-recycle-bin'])
    return newest()
  }
  return { parent, make, keyOf, sort, shown, published }
}

describe(`undoing a change of order (${dialectUnderTest}, story 1133)`, () => {
  for (const kind of KINDS)
    for (const atTop of [false, true])
      for (const [where, undo] of Object.entries(UNDONE))
        test(`${kind}${atTop ? ' at the top level' : ''}, ${where}: one put first since stays first, and each undo can be undone`, async () => {
          const { make, keyOf, sort, shown, published } = await letters(kind, 'ABC', atTop)
          const change = await published(async (workspace) => {
            await sort('CAB', workspace)
            await s.change(kind, keyOf('A'), 'Edited', workspace)
          })
          expect(await shown()).toBe('CAB')
          await make('D')
          await sort('DCAB')
          await undo(change)
          expect(await shown()).toBe('DABC')
          await undo(await newest())
          expect(await shown()).toBe('DCAB')
          await undo(await newest())
          expect(await shown()).toBe('DABC')
        })

  for (const where of ['in Main', 'in a workspace'])
    test(`pages put in order by hand, ${where}: one put between since stays between`, async () => {
      const { make, sort, shown } = await letters('document', 'ABC')
      await closed()
      await sort('CAB')
      const change = await newest()
      await closed()
      await make('D')
      await sort('CDAB')
      await UNDONE[where]?.(change)
      expect(await shown()).toBe('ADBC')
      await UNDONE[where]?.(await newest())
      expect(await shown()).toBe('CDAB')
    })

  for (const kind of KINDS)
    for (const where of ['in Main', 'in a workspace'])
      test(`${kind}, ${where}: after another undo put one back among them`, async () => {
        const { keyOf, sort, shown, published } = await letters(kind, 'AFBC')
        const binned = await published((workspace) =>
          s.ok('PUT', `/${kind}/${keyOf('F')}/move-to-recycle-bin`, undefined, workspace),
        )
        const sorted = await published((workspace) => sort('CAB', workspace))
        await UNDONE[where]?.(binned)
        expect(await shown()).toBe('CFAB')
        await UNDONE[where]?.(sorted)
        expect(await shown()).toBe('AFBC')
      })

  for (const kind of KINDS)
    for (const where of ['in Main', 'in a workspace'])
      for (const how of ['moved away', 'binned', 'made'])
        test(`${kind}, ${where}: the change ${how === 'made' ? 'made' : 'also had'} one ${how} there`, async () => {
          const { make, keyOf, sort, shown, published } = await letters(
            kind,
            how === 'made' ? 'ABC' : 'AXBC',
          )
          const elsewhere = await s.make(kind, 'Elsewhere')
          const change = await published(async (workspace) => {
            if (how === 'made') {
              await make('X', workspace)
              return sort('CXAB', workspace)
            }
            if (how === 'binned')
              await s.ok('PUT', `/${kind}/${keyOf('X')}/move-to-recycle-bin`, undefined, workspace)
            else
              await s.ok(
                'PUT',
                `/${kind}/${keyOf('X')}/move`,
                { target: { id: elsewhere } },
                workspace,
              )
            return sort('CAB', workspace)
          })
          expect(await shown()).toBe(how === 'made' ? 'CXAB' : 'CAB')
          await make('D')
          await sort(how === 'made' ? 'DCXAB' : 'DCAB')
          await UNDONE[where]?.(change)
          const back = await shown()
          expect(back.replaceAll('D', '')).toBe(how === 'made' ? 'ABC' : 'AXBC')
          if (how === 'made') expect(back).toBe('DABC')
        })
})

describe(`an order given in a workspace, published after one came in Main (${dialectUnderTest}, story 1133)`, () => {
  for (const kind of KINDS)
    for (const undone of [false, true])
      test(`${kind}, ${undone ? 'by an undo there' : 'by hand'}: no two have one place`, async () => {
        const { make, sort, shown, published } = await letters(kind, 'ABC')
        let workspace: string
        if (undone) {
          const change = await published((sorter) => sort('BCA', sorter))
          const answer = await s.ok('POST', `${CHANGES}/${change}/revert`, { inWorkspace: true })
          workspace = ((await answer.json()) as { undoWorkspace: { key: string } }).undoWorkspace
            .key
        } else {
          workspace = await s.opened()
          await sort('CAB', workspace)
        }
        await make('D')
        await sort(undone ? 'DBCA' : 'DABC')
        await s.publishing(workspace, [])
        expect((await shown()).replaceAll('D', '')).toBe(undone ? 'ABC' : 'CAB')
      })
})
