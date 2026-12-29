/** Story 1024: what is made or moved goes only where it can be, judged as whoever does it sees it. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { reasonOf, stateOf } from './support/operation-rules.ts'
import { using } from './support/placed-in-a-workspace.ts'

setDefaultTimeout(60_000)

const refusal = async (answer: Promise<Response>) => {
  const said = await answer
  return [said.status, await reasonOf(said)]
}

describe(`what is made or moved goes only where it can be (${dialectUnderTest}, story 1024)`, () => {
  for (const tree of ['pages', 'media'] as const)
    describe(tree, () => {
      test('Main makes, moves and copies nothing into what only a workspace has', () =>
        using(tree, async ({ there, main, isIn }) => {
          const made = await there.make('Made', 'target')
          expect((await main.tries.make('Lost', made)).status).toBe(400)
          expect((await main.tries.move('deep', made)).status).toBe(404)
          if (tree === 'pages') expect((await main.tries.copy('deep', made)).status).toBe(404)
          expect(await isIn('deep')).toBe('below')
        }))

      test('nothing is made in, moved into or put in order in what is in Main’s bin', () =>
        using(tree, async ({ there, main, publish, here, isIn }) => {
          await main.bin('item')
          const binned = expect.stringMatching(/recycle bin/)
          expect(await refusal(there.tries.make('Lost', 'below'))).toEqual([400, binned])
          expect(await refusal(there.tries.move('spare', 'below'))).toEqual([400, binned])
          expect(await refusal(there.tries.sort(['below'], 'item'))).toEqual([400, binned])
          await there.make('Made', 'target')
          await publish()
          expect(await isIn('spare', here)).toBe('top')
        }))

      test('nor in what the workspace has moved to the bin itself', () =>
        using(tree, async ({ there }) => {
          await there.bin('item')
          const binned = expect.stringMatching(/recycle bin/)
          expect(await refusal(there.tries.make('Lost', 'below'))).toEqual([400, binned])
          expect(await refusal(there.tries.move('spare', 'item'))).toEqual([400, binned])
        }))

      test('two are not moved each into the other', () =>
        using(tree, async ({ there, publish, isIn }) => {
          await there.move('target', 'spare')
          expect(await refusal(there.tries.move('spare', 'within'))).toEqual([
            400,
            expect.stringMatching(/below itself/),
          ])
          await publish()
          expect([await isIn('spare'), await isIn('target')]).toEqual(['top', 'spare'])
        }))

      test('what was below it and moved out of it takes it in', () =>
        using(tree, async ({ there, publish, isIn }) => {
          await there.move('below', 'target')
          await there.move('item', 'below')
          await publish()
          expect([await isIn('below'), await isIn('item')]).toEqual(['target', 'below'])
        }))

      test('taken out of Main’s bin, it takes others in and has others made in it', () =>
        using(tree, async ({ there, main, publish, isIn, order }) => {
          await main.bin('target')
          await there.move('target', 'spare')
          await there.move('deep', 'within')
          const made = await there.make('Made', 'within')
          await publish()
          expect(await isIn('target')).toBe('spare')
          expect(await order('within')).toEqual(['deep', made])
        }))

      test('what a workspace takes out of Main’s bin goes last', () =>
        using(tree, async ({ there, main, publish, order }) => {
          await main.bin('before')
          const made = await there.make('Made', 'target')
          await there.move('before', 'target')
          await there.move('deep', 'target')
          await publish()
          expect(await order('target')).toEqual(['within', made, 'before', 'deep'])
        }))

      test('put back to how Main has it, it is no change', () =>
        using(tree, async ({ s, there, main, changes, here, isIn }) => {
          await there.bin('deep')
          await there.move('deep', 'below')
          expect(await changes()).toEqual([])
          await main.bin('deep')
          await there.move('deep', 'target')
          await there.bin('deep')
          expect(await changes()).toEqual([])
          expect(await isIn('deep', here)).toBe('bin')
          expect(await stateOf(s, here)).toEqual(await stateOf(s))
        }))

      test('what is in Main’s bin is deleted for good by a workspace', () =>
        using(tree, async ({ there, main, publish, isIn, refusal: blocked }) => {
          await main.bin('item')
          await there.remove('deep')
          expect(await blocked()).not.toContain('no longer in Main')
          await publish()
          expect([await isIn('deep'), await isIn('below')]).toEqual(['gone', 'binned in item'])
        }))

      test('one Main put in the bin since is said to be there, not to be gone', () =>
        using(tree, async ({ there, main, refusal: blocked }) => {
          await there.move('deep', 'target')
          await main.bin('item')
          expect(await blocked()).toContain('"Deep" is in the recycle bin in Main.')
        }))
    })

  for (const tree of ['pages', 'library'] as const)
    test(`${tree}: taken out of Main’s bin, or of what is taken down, it is set to go live`, () =>
      using(tree, async ({ s, of, there, main, goLive, publish, key, isIn }) => {
        await main.bin('above')
        await there.move('deep', 'target')
        expect(await goLive('deep')).toBe('done')
        await publish()
        expect(await isIn('deep')).toBe('target')
        expect((await stateOf(s)).get(key('deep'))?.live?.name).toBe('Deep')
        if (of !== 'document') return
        const next = await s.opened('Next')
        await s.ok('PUT', `/document/${key('target')}/unpublish`, { cultures: null }, next)
        await s.ok('PUT', `/document/${key('deep')}/move`, { target: { id: key('spare') } }, next)
        const answer = await s.send('POST', s.bringBack, { page: key('deep') }, next)
        expect(((await answer.json()) as { outcome: string }).outcome).toBe('done')
      }))

  test('library: nothing is made in, moved into or copied into a Library item, or a binned folder', () =>
    using('library', async ({ s, there, main, isIn }) => {
      const other = await s.make('element', 'Other', s.keys.spare)
      for (const place of [main, there]) {
        for (const answer of [
          await place.tries.make('Lost', 'deep'),
          await place.tries.move(other, 'deep'),
          await place.tries.copy(other, 'deep'),
        ]) {
          expect(answer.status).toBe(400)
          expect(await reasonOf(answer)).toBe('A Library item can’t hold another. Choose a folder.')
        }
      }
      await main.bin('target')
      const binned = expect.stringMatching(/recycle bin/)
      expect(await refusal(there.tries.move(other, 'within'))).toEqual([400, binned])
      expect(await refusal(there.tries.copy(other, 'within'))).toEqual([400, binned])
      expect(await isIn(other)).toBe('spare')
    }))
})
