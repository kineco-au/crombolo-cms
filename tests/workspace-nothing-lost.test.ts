/** Story 1021: what somebody made or moved in a workspace is kept when what it was in goes. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { reasonOf, stateOf } from './support/operation-rules.ts'
import { sequenceSite } from './support/operation-site.ts'
import { using } from './support/placed-in-a-workspace.ts'
import { expectUndamaged } from './support/undamaged.ts'

setDefaultTimeout(60_000)

describe(`what a workspace holds is not lost with what it was in (${dialectUnderTest}, story 1021)`, () => {
  for (const tree of ['pages', 'media'] as const)
    describe(tree, () => {
      test('moved out of a page the workspace then deletes, and moved again, it is live where it went', () =>
        using(tree, async ({ there, isIn, publish, here }) => {
          await there.move('deep', 'target')
          await there.remove('above')
          await there.move('deep', 'spare')
          await there.move('deep', 'within')
          expect(await isIn('deep', here)).toBe('within')
          await publish()
          expect(await isIn('deep')).toBe('within')
          expect(await isIn('above')).toBe('gone')
        }))

      test('moved out of a page the workspace then bins, and moved again, it is as live as it was', () =>
        using(tree, async ({ s, there, isIn, publish, key }) => {
          const { live } = (await stateOf(s)).get(key('deep')) ?? {}
          await there.move('deep', 'target')
          await there.bin('above')
          await there.move('deep', 'spare')
          await publish()
          expect(await isIn('deep')).toBe('spare')
          expect((await stateOf(s)).get(key('deep'))?.live).toEqual(live as never)
          expect(await isIn('above')).toBe('bin')
        }))

      test('into what itself came out of the page first, it goes along', () =>
        using(tree, async ({ there, isIn, publish }) => {
          await there.move('below', 'spare')
          await there.move('spare', 'target')
          await there.move('deep', 'within')
          await there.remove('above')
          await there.move('deep', 'below')
          await publish()
          expect([await isIn('below'), await isIn('deep')]).toEqual(['spare', 'below'])
        }))

      test('binned by itself, it stays in the bin when what it was in is deleted, and can be taken out', () =>
        using(tree, async ({ there, earlier, isIn, publish, here }) => {
          await there.bin('below')
          await there.bin('item')
          await there.remove('above')
          expect(await isIn('below', here)).toBe('bin')
          await earlier.out('item', 'target')
          await publish()
          expect([await isIn('above'), await isIn('item'), await isIn('below')]).toEqual([
            'gone',
            'target',
            'bin',
          ])
        }))

      test('binned by itself, it stays there when what it was in is moved out of the bin', () =>
        using(tree, async ({ there, earlier, isIn, publish }) => {
          await there.bin('before')
          await there.bin('above')
          await earlier.out('above', 'target')
          await publish()
          expect([await isIn('above'), await isIn('before')]).toEqual(['target', 'bin'])
        }))

      test('undone, it would go with what is deleted, so that is refused, saying so', () =>
        using(tree, async ({ there, isIn, undo, here }) => {
          for (const act of ['bin', 'move'] as const) {
            if (act === 'bin') await there.bin('deep')
            else await there.move('deep', 'target')
            await there.remove('above')
            const was = await isIn('deep', here)
            const answer = await undo('deep')
            expect([answer.status, await reasonOf(answer)]).toEqual([
              409,
              'What "Deep" was in is deleted in this workspace. Undo that first.',
            ])
            expect(await isIn('deep', here)).toBe(was)
            expect((await undo('above')).status).toBe(200)
            expect((await undo('deep')).status).toBe(200)
            expect(await isIn('deep', here)).toBe('below')
          }
        }))

      test('what was moved into something made there is not deleted with it', () =>
        using(tree, async ({ s, of, there, isIn, here }) => {
          const made = await there.make('Made', 'target')
          await there.move('deep', made)
          await there.remove('above')
          const answer = await s.send('DELETE', `/${of}/${made}`, undefined, here)
          expect([answer.status, await reasonOf(answer)]).toEqual([
            409,
            '"Deep" was moved into it, and what it was in is deleted here. Move "Deep" somewhere else first.',
          ])
          await there.move('deep', 'target')
          await there.remove(made)
          expect(await isIn('deep', here)).toBe('target')
        }))
    })

  for (const tree of ['pages', 'media', 'library'] as const)
    describe(tree, () => {
      for (const last of ['bins', 'bins, then deletes', 'deletes'] as const)
        test(`made in something Main ${last}, it is in the lists, said to have lost its place`, () =>
          using(tree, async ({ there, main, isIn, changes, listed, publish, refusal, here }) => {
            const made = await there.make('Made', 'spare')
            if (last !== 'deletes') await main.bin('spare')
            if (last === 'bins, then deletes') await main.removeBinned('spare')
            if (last === 'deletes') await main.remove('spare')
            expect(await isIn(made, here)).toBe('top')
            expect(await listed(made, null)).toBe(true)
            expect(await changes()).toContainEqual(
              expect.objectContaining({ key: made, kind: 'orphaned' }),
            )
            expect(await refusal()).toContain(
              last === 'bins'
                ? 'Its parent is in the recycle bin in Main: move "Made" somewhere in the workspace first.'
                : 'Its parent was deleted in Main: move "Made" somewhere in the workspace first.',
            )
            await there.move(made, 'target')
            expect(await listed(made, 'target')).toBe(true)
            await publish()
            expect(await isIn(made)).toBe('target')
          }))

      test('restored in Main, it is back in it', () =>
        using(tree, async ({ there, main, isIn, changes, restore, publish, here }) => {
          const made = await there.make('Made', 'spare')
          const moved = await there.make('Moved', 'spare')
          await main.bin('spare')
          await there.move(moved, 'target')
          await restore('spare', null)
          expect([await isIn(made, here), await isIn(moved, here)]).toEqual(['spare', 'target'])
          expect((await changes()).map(({ kind }) => kind)).not.toContain('orphaned')
          await publish()
          expect(await isIn(made)).toBe('spare')
        }))

      test('it can be deleted once it has lost its place', () =>
        using(tree, async ({ there, main, isIn, publish, here }) => {
          const made = await there.make('Made', 'spare')
          await main.bin('spare')
          await there.remove(made)
          expect(await isIn(made, here)).toBe('gone')
          await there.make('Another', 'target')
          await publish()
        }))
    })

  for (const tree of ['pages', 'media'] as const)
    test(`${tree}: made in what the workspace moved out before Main binned it, it stays in it`, () =>
      using(tree, async ({ there, main, isIn, refusal, publish, listed, here }) => {
        await there.move('below', 'target')
        const before = await there.make('Before it', 'below')
        await main.bin('below')
        const after = await there.make('After it', 'below')
        for (const made of [before, after]) {
          expect(await isIn(made, here)).toBe('below')
          expect(await listed(made, 'below')).toBe(true)
        }
        expect(await refusal()).toContain('"Below" is in the recycle bin in Main.')
        await there.move('below', 'target')
        await publish()
        expect([await isIn('below'), await isIn(before), await isIn(after)]).toEqual([
          'target',
          'below',
          'below',
        ])
      }))

  for (const tree of ['pages', 'media'] as const)
    test(`${tree}: made in what the workspace took out of the bin, it isn’t binned when that is undone`, () =>
      using(tree, async ({ there, earlier, main, isIn, undo, listed, refusal, publish, here }) => {
        await main.bin('below')
        await earlier.out('below', 'target')
        const made = await there.make('Made', 'below')
        expect((await undo('below')).status).toBe(200)
        expect([await isIn('below', here), await isIn(made, here)]).toEqual(['bin', 'top'])
        expect(await listed(made, null)).toBe(true)
        expect(await refusal()).toContain('move "Made" somewhere in the workspace first.')
        await there.move(made, 'target')
        await publish()
        expect([await isIn('below'), await isIn(made)]).toEqual(['bin', 'target'])
      }))

  for (const last of ['bins', 'bins, then deletes', 'deletes'] as const)
    test(`imported into a folder Main ${last}, a folder and what is in it are at the top once published`, async () => {
      const s = await sequenceSite('library')
      try {
        const { spare } = s.keys
        const [folder, item] = s.brings('folder').map(({ key }) => key)
        const { answer } = await s.importInto('folder', spare, 'to be opened')
        const { workspace } = (await answer.json()) as { workspace: string }
        if (last !== 'deletes')
          await s.ok('PUT', `/element/folder/${spare}/move-to-recycle-bin`, undefined)
        if (last !== 'bins') await s.ok('DELETE', `/element/folder/${spare}`, undefined)
        await s.publishing(workspace)
        const now = await stateOf(s)
        expect(now.get(folder as string)).toMatchObject({ parent: null, binned: false })
        expect(now.get(item as string)).toMatchObject({ parent: folder, binned: false })
        expect(now.get(spare)?.binned).toBe(last === 'bins' ? true : (undefined as never))
        await expectUndamaged(s.h)
      } finally {
        await s.close()
      }
    })
})
