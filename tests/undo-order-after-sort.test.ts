/** Story 1059: what an undo puts back has its own number in the order, before what took that since. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
type Kind = 'document' | 'media'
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

const TAKEN: Record<string, (kind: Kind, key: string, workspace: string) => Promise<unknown>> = {
  binned: (kind, key, workspace) =>
    s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace),
  deleted: (kind, key, workspace) => s.ok('DELETE', `/${kind}/${key}`, undefined, workspace),
  moved: async (kind, key, workspace) => {
    const to = await s.make(kind, 'Elsewhere')
    return s.ok('PUT', `/${kind}/${key}/move`, { target: { id: to } }, workspace)
  },
}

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

describe(`what an undo puts back after a later sort (${dialectUnderTest}, story 1059)`, () => {
  for (const kind of ['document', 'media'] as const)
    for (const [taken, take] of Object.entries(TAKEN))
      for (const [where, undo] of Object.entries(UNDONE))
        for (const sortedIn of ['Main', 'a workspace']) {
          // A revert from the command line makes nothing again that was deleted for good.
          if (taken === 'deleted' && where.includes('site revert')) continue
          test(`${kind}, ${taken}, sorted in ${sortedIn}, undone ${where}: at its own number`, async () => {
            s = await operationsSite()
            const parent = await s.make(kind, 'Parent')
            const keys = new Map<string, string>()
            for (const name of ['A', 'B', 'C', 'D', 'E'])
              keys.set(await s.make(kind, name, parent), name)
            const keyOf = (name: string) =>
              [...keys].find(([, each]) => each === name)?.[0] as string
            const shown = async () => {
              const pages = new DocumentRepository(s.db).ofKind(kind)
              const { items } = await pages.children(parent, 0, 100)
              return items.map(({ key }) => keys.get(key)).join('')
            }
            const workspace = await s.opened()
            await take(kind, keyOf('C'), workspace)
            await s.publishing(workspace, ['page-deleted', 'in-recycle-bin'])
            const change = await newest()
            expect(await shown()).toBe('ABDE')

            const sorter = sortedIn === 'Main' ? undefined : await s.opened('Sorter')
            const sorting = ['B', 'D', 'A', 'E'].map((name, sortOrder) => ({
              id: keyOf(name),
              sortOrder,
            }))
            await s.ok('PUT', `/${kind}/sort`, { parent: { id: parent }, sorting }, sorter)
            if (sorter) await s.publishing(sorter, [])
            expect(await shown()).toBe('BDAE')

            await undo(change)
            expect(await shown()).toBe('BDCAE')
          })
        }
})

/** Puts X beneath the parent, after the rest, as a change of its own. */
const CAME: Record<string, (kind: Kind, parent: string, elsewhere: string) => Promise<string>> = {
  moved: async (kind, parent, elsewhere) => {
    const key = await s.make(kind, 'X', elsewhere)
    const workspace = await s.opened()
    await s.ok('PUT', `/${kind}/${key}/move`, { target: { id: parent } }, workspace)
    await s.publishing(workspace, [])
    return key
  },
  restored: async (kind, parent) => {
    const key = await s.make(kind, 'X', parent)
    await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`)
    await s.ok('PUT', `/recycle-bin/${kind}/${key}/restore`, { target: { id: parent } })
    return key
  },
}

describe(`an undo undone after another came there (${dialectUnderTest}, story 1070)`, () => {
  for (const kind of ['document', 'media'] as const)
    for (const [came, come] of Object.entries(CAME))
      for (const [first, undo] of Object.entries(UNDONE))
        for (const [second, redo] of Object.entries(UNDONE)) {
          // What was undone from the command line of the site is undone there alone.
          if (first.includes('site revert') && first !== second) continue
          test(`${kind}, ${came}, undone ${first}, that undone ${second}: before it`, async () => {
            s = await operationsSite()
            const parent = await s.make(kind, 'Parent')
            const elsewhere = await s.make(kind, 'Elsewhere')
            for (const name of ['A', 'B']) await s.make(kind, name, parent)
            const last = await s.make(kind, 'Y', elsewhere)
            const shown = async () => {
              const pages = new DocumentRepository(s.db).ofKind(kind)
              const { items } = await pages.children(parent, 0, 100)
              const rows = await pages.nodes.byKeys(items.map(({ key }) => key))
              return items.map(({ key }) => rows.find((row) => row.key === key)?.text).join('')
            }
            await come(kind, parent, elsewhere)
            expect(await shown()).toBe('ABX')
            await undo(await newest())
            expect(await shown()).toBe('AB')
            const undone = await newest()
            await s.ok('PUT', `/${kind}/${last}/move`, { target: { id: parent } })
            expect(await shown()).toBe('ABY')
            await redo(undone)
            expect(await shown()).toBe('ABXY')
          })
        }
})
