/** Story 1039: what is imported both in a workspace and in Main is one item, there and published. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { reasonOf, stateOf } from './support/operation-rules.ts'
import type { SequenceSite, Tree } from './support/operation-site.ts'
import { using } from './support/placed-in-a-workspace.ts'

setDefaultTimeout(60_000)

const KIND = { pages: 'document', media: 'media', library: 'folder' } as const

/** Imports the package, in a workspace of its own or in Main. */
async function importInto(s: SequenceSite, tree: Tree, into: string, workspace?: string) {
  const { answer } = await s.importInto(KIND[tree], into, workspace)
  const said = (await answer.json()) as { message: string; workspace?: string }
  expect(answer.status, said.message).toBe(200)
  return said.workspace as string
}

const imported = (
  tree: Tree,
  act: (
    t: Parameters<Parameters<typeof using>[1]>[0] & {
      top: string
      under: string
      toMain(into?: string): Promise<string>
      asks(accept?: readonly string[]): Promise<string>
      titleOf(key: string, workspace?: string): Promise<unknown>
    },
  ) => Promise<void>,
) =>
  using(
    tree,
    (t) => {
      const [top, under] = t.s.brings(KIND[tree]).map((b) => b.key) as [string, string]
      return act({
        ...t,
        top,
        under,
        toMain: (into = 'target') => importInto(t.s, tree, t.key(into)),
        /** What stands in the way of the publish, which is not made; empty where nothing does. */
        asks: async (accept = []) => {
          const at = `${t.s.workspaces}/${t.here}/publish`
          const answer = await t.s.send('POST', at, { accept, rehearse: true })
          return answer.ok ? '' : reasonOf(answer)
        },
        titleOf: async (key, workspace) => (await stateOf(t.s, workspace)).get(key)?.name,
      })
    },
    (s) => importInto(s, tree, s.keys.target, 'there'),
  )

describe(`imported in a workspace and in Main (story 1039, ${dialectUnderTest})`, () => {
  for (const tree of ['pages', 'media'] as const)
    describe(tree, () => {
      test('what the workspace makes in it is in it once published', () =>
        imported(tree, async ({ top, there, main, toMain, publish, isIn }) => {
          const before = await there.make('Before', top)
          await toMain()
          const since = await there.make('Since', top)
          const mains = await main.make('Of Main', top)
          await publish()
          expect([await isIn(before), await isIn(since), await isIn(mains)]).toEqual([
            top,
            top,
            top,
          ])
        }))

      test('one of the two deleted in Main, the other stays where it is', () =>
        imported(tree, async ({ s, top, under, main, toMain, isIn, asks, here }) => {
          await toMain()
          await main.remove(under)
          expect(await isIn(under, here)).toBe('gone')
          expect(await asks()).toContain('"Imported under it" was deleted in Main')
          await s.publishing(here, ['gone'])
          expect([await isIn(top), await isIn(under)]).toEqual(['target', 'gone'])
        }))

      test('deleted in the workspace, it is gone there, and from Main once published', () =>
        imported(tree, async ({ top, under, there, toMain, publish, isIn, listed, here }) => {
          await toMain()
          await there.remove(top)
          expect([await isIn(top, here), await isIn(under, here)]).toEqual(['gone', 'gone'])
          expect(await listed(top, 'target')).toBe(false)
          expect(await isIn(top)).toBe('target')
          await publish()
          expect([await isIn(top), await isIn(under)]).toEqual(['gone', 'gone'])
        }))

      test('binned in the workspace, it is in Main’s bin once published', () =>
        imported(tree, async ({ top, there, toMain, publish, isIn, here }) => {
          await toMain()
          await there.bin(top)
          expect(await isIn(top, here)).toBe('bin')
          await publish()
          expect(await isIn(top)).toBe('bin')
        }))

      test('put in order in the workspace, it is in that order once published', () =>
        imported(tree, async ({ top, under, there, toMain, publish, order, here }) => {
          await toMain()
          const made = await there.make('Made', top)
          expect((await there.tries.sort([made, under], top)).status).toBe(200)
          expect(await order(top, here)).toEqual([made, under])
          await publish()
          expect(await order(top)).toEqual([made, under])
        }))

      test('in different places, the publish asks which', () =>
        imported(tree, async ({ top, there, toMain, publish, isIn, asks, here }) => {
          await toMain('spare')
          expect([await isIn(top, here), await isIn(top)]).toEqual(['target', 'spare'])
          expect(await asks()).toContain(
            '"Imported" is in one place here and in another in Main. Move it to where it should be.',
          )
          await there.move(top, 'target')
          await publish()
          expect(await isIn(top)).toBe('target')
        }))

      test('moved to where Main has it, or undone, it is no move', () =>
        imported(tree, async ({ top, there, toMain, publish, isIn, undo, here }) => {
          await toMain('spare')
          await there.move(top, 'spare')
          await there.move(top, 'within')
          expect((await undo(top)).status).toBe(200)
          expect(await isIn(top, here)).toBe('spare')
          await publish()
          expect(await isIn(top)).toBe('spare')
        }))

      test('what only one side changed since is taken, and what both changed is asked about', () =>
        imported(tree, async ({ s, of, top, under, toMain, publish, asks, titleOf, here }) => {
          await toMain()
          await s.change(of, top, 'Main’s')
          await s.change(of, under, 'The workspace’s', here)
          expect(await asks(['publishes-shared-draft'])).toBe('')
          await s.change(of, top, 'The workspace’s too', here)
          expect(await asks()).toContain(
            '"The workspace’s too": its name was changed in both the workspace and Main.',
          )
          const page = { page: top, answers: { '@name': 'theirs', 'title||': 'theirs' } }
          await s.ok('POST', `${s.workspaces}/${here}/conflicts`, page)
          await publish()
          expect([await titleOf(top), await titleOf(under)]).toEqual(['Main’s', 'The workspace’s'])
        }))

      test('what it is in deleted in the workspace and that undone, Main’s later name stands (1208)', () =>
        imported(tree, async ({ s, of, top, there, toMain, asks, titleOf, isIn, undo, here }) => {
          await there.remove('target')
          await toMain()
          expect((await undo('target')).status).toBe(200)
          expect(await isIn(top, here)).toBe('target')
          await s.change(of, top, 'Main’s')
          const accept = ['publishes-shared-draft']
          expect(await asks(accept)).toBe('')
          await s.publishing(here, accept)
          expect([await titleOf(top), await isIn(top)]).toEqual(['Main’s', 'target'])
        }))

      test('changed in the workspace first, what differs from Main’s is asked about', () =>
        imported(tree, async ({ s, of, top, toMain, asks, titleOf, here }) => {
          await s.change(of, top, 'The workspace’s', here)
          await toMain()
          expect(await titleOf(top, here)).toBe('The workspace’s')
          expect(await asks()).toContain('its name was changed in both the workspace and Main.')
        }))

      test('imported in Main first, the workspace’s import changes nothing, and its deletion is made', () =>
        using(tree, async ({ s, there, isIn }) => {
          const [top] = s.brings(KIND[tree]).map((b) => b.key) as [string]
          await importInto(s, tree, s.keys.target)
          const { answer } = await s.importInto(KIND[tree], s.keys.target, 'there')
          expect(answer.status).toBe(200)
          await there.remove(top)
          expect(await isIn(top)).toBe('target')
        }))
    })

  for (const tree of ['pages', 'media', 'library'] as const)
    describe(tree, () => {
      test('binned in Main since, it is asked about', () =>
        imported(tree, async ({ s, top, under, main, toMain, asks, isIn, here }) => {
          await toMain()
          await main.bin(tree === 'library' ? under : top)
          expect(await asks()).toContain('is in the recycle bin in Main')
          await s.publishing(here, ['in-recycle-bin'])
          expect(await isIn(tree === 'library' ? under : top)).toBe('bin')
        }))

      test('imported in two workspaces, the second publishes as a change to the first’s', () =>
        imported(tree, async ({ s, of, under, publish, isIn, titleOf, here }) => {
          const workspaces = new WorkspaceRepository(s.db)
          await workspaces.rename((await workspaces.byKey(here))?.id as number, 'The first')
          const second = await importInto(s, tree, s.keys.target, 'there')
          expect(second).not.toBe(here)
          await publish()
          const was = await isIn(under)
          await s.change(of, under, 'Changed since', second)
          await s.publishing(second, ['publishes-shared-draft'])
          expect([await titleOf(under), await isIn(under)]).toEqual(['Changed since', was])
        }))
    })

  test('a Library item both have, deleted in the workspace, is deleted by the publish', () =>
    imported('library', async ({ under, there, toMain, publish, isIn, here }) => {
      await toMain()
      await there.remove(under)
      expect(await isIn(under, here)).toBe('gone')
      await publish()
      expect(await isIn(under)).toBe('gone')
    }))

  test('a Library item both have, its deletion undone in the workspace, keeps Main’s later name (1208)', () =>
    imported('library', async ({ s, of, under, there, toMain, titleOf, isIn, undo, here }) => {
      await toMain()
      const was = await isIn(under)
      await there.remove(under)
      expect((await undo(under)).status).toBe(200)
      await s.change(of, under, 'Main’s')
      await s.publishing(here, ['publishes-shared-draft'])
      expect([await titleOf(under), await isIn(under)]).toEqual(['Main’s', was])
    }))

  test('a Library item both have, moved in the workspace, is there once published', () =>
    imported('library', async ({ under, there, toMain, publish, isIn, here }) => {
      await toMain()
      await there.move(under, 'spare')
      expect(await isIn(under, here)).toBe('spare')
      await publish()
      expect(await isIn(under)).toBe('spare')
    }))
})
