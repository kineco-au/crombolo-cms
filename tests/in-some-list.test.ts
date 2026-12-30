/** Story 1050: whatever is made or moved in a workspace is in its tree or in the recycle bin, and can be opened there. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { changesOf } from './support/operation-site.ts'
import { using } from './support/placed-in-a-workspace.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

type There = Parameters<Parameters<typeof using>[1]>[0]

/** What an item is listed in, `top` and `bin` for the top of each; undefined where no list has it. */
async function listedIn({ s, of, key }: There, name: string, workspace?: string) {
  const labels = new Map(Object.entries(s.keys).map(([label, each]) => [each as string, label]))
  const read = async (path: string) =>
    (
      await s.read<{ items: Array<{ id: string; hasChildren: boolean; isFolder?: boolean }> }>(
        `${path}skip=0&take=100`,
        workspace,
      )
    ).items
  for (const [list, top] of [
    [`/tree/${of}`, 'top'],
    [`/recycle-bin/${of}`, 'bin'],
  ] as const) {
    const left = [{ at: top as string, items: await read(`${list}/root?`) }]
    for (let next = left.pop(); next; next = left.pop())
      for (const { id, hasChildren, isFolder } of next.items) {
        if (id === key(name)) {
          if (!isFolder) await s.ok('GET', `/${of}/${id}`, undefined, workspace)
          return top === 'bin' && next.at !== 'bin' ? `binned in ${next.at}` : next.at
        }
        if (hasChildren)
          left.push({
            at: labels.get(id) ?? id,
            items: await read(`${list}/children?parentId=${id}&`),
          })
      }
  }
  return undefined
}

describe(`nothing is left out of every list (${dialectUnderTest}, story 1050)`, () => {
  for (const tree of ['pages', 'media'] as const)
    describe(tree, () => {
      test('made in what was taken out of Main’s bin and binned there again, it is in the bin with it', () =>
        using(tree, async (t) => {
          const { there, earlier, main, isIn, publish, restore, here } = t
          await main.bin('below')
          await earlier.out('below', 'target')
          const made = await there.make('Made', 'below')
          const other = await there.make('Other', 'below')
          await there.bin('below')
          expect(await isIn(made, here)).toBe('binned in below')
          expect(await listedIn(t, made, here)).toBe('binned in below')
          expect(await listedIn(t, made)).toBeUndefined()
          await earlier.out(other, 'spare')
          expect(await listedIn(t, other, here)).toBe('spare')
          await publish()
          expect([await isIn(made), await isIn(other)]).toEqual(['binned in below', 'spare'])
          expect(await listedIn(t, made)).toBe('binned in below')
          await restore('below', null)
          expect(await listedIn(t, made)).toBe('below')
        }))

      test('moved into what was taken out of Main’s bin and binned there again, it goes along', () =>
        using(tree, async (t) => {
          const { there, earlier, main, isIn, publish, here } = t
          await main.bin('below')
          await earlier.out('below', 'target')
          await there.move('spare', 'below')
          await there.bin('below')
          expect(await isIn('spare', here)).toBe('binned in below')
          await publish()
          expect(await listedIn(t, 'spare')).toBe('binned in below')
          const { s } = t
          const [change] = await changesOf(s)
          const undone = await s.send('POST', `${CHANGES}/${change}/revert`, {})
          expect([undone.status, await listedIn(t, 'spare'), await listedIn(t, 'below')]).toEqual([
            200,
            'top',
            'bin',
          ])
        }))

      test('taken out and binned again with nothing in it, it is no change', () =>
        using(tree, async ({ there, earlier, main, changes }) => {
          await main.bin('below')
          await earlier.out('below', 'target')
          await there.bin('below')
          expect(await changes()).toEqual([])
        }))

      test('made in one moved into what Main then bins, it is at the top until Main restores that', () =>
        using(tree, async (t) => {
          const { there, main, isIn, changes, restore, refusal, publish, here } = t
          await there.move('below', 'target')
          await main.bin('item')
          const made = await there.make('Made', 'below')
          await main.bin('target')
          expect(await listedIn(t, made, here)).toBe('top')
          expect(await refusal()).toContain('move "Made" somewhere in the workspace first.')
          await restore('item', null)
          expect(await isIn(made, here)).toBe('top')
          await restore('target', null)
          expect(await isIn(made, here)).toBe('below')
          expect((await changes()).map(({ kind }) => kind)).not.toContain('orphaned')
          await there.move('below', 'target')
          await publish()
          expect([await isIn('below'), await isIn(made)]).toEqual(['target', 'below'])
        }))

      test('made in one moved into what the workspace puts back in the bin, it is at the top', () =>
        using(tree, async (t) => {
          const { there, earlier, main, undo, here } = t
          await main.bin('item')
          await main.bin('spare')
          await earlier.out('spare', 'target')
          await earlier.out('item', 'spare')
          const made = await there.make('Made', 'below')
          expect((await undo('spare')).status).toBe(200)
          expect(await listedIn(t, made, here)).toBe('top')
        }))

      test('the same where the move is dropped by itself', () =>
        using(tree, async (t) => {
          const { s, there, earlier, main, here } = t
          await main.bin('below')
          await earlier.out('below', 'target')
          const made = await there.make('Made', 'below')
          const workspaces = new WorkspaceRepository(s.db)
          const { id } = (await workspaces.byKey(here)) as { id: number }
          const [move] = (await workspaces.pending(id)).filter((p) => p.kind === 'move')
          const answer = await s.send(
            'DELETE',
            `${s.workspaces}/${here}/pending/${move?.nodeId}`,
            undefined,
          )
          expect(answer.status).toBe(204)
          expect(await listedIn(t, made, here)).toBe('top')
        }))
    })
  test('a workspace is shown what is in the recycle bin of the Library, and what is below it', () =>
    using('library', async (t) => {
      const inIt = await t.main.make('In it', 'below')
      await t.main.bin('below')
      expect([await listedIn(t, 'below', t.here), await listedIn(t, inIt, t.here)]).toEqual([
        'bin',
        'binned in below',
      ])
    }))
})
