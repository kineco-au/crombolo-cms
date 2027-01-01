/** Story 1039: what lost its place can be kept at the top level, and a move that can't be made is said. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { changesOf } from './support/operation-site.ts'
import { using } from './support/placed-in-a-workspace.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

describe(`what lost its place (story 1039, ${dialectUnderTest})`, () => {
  for (const tree of ['pages', 'media', 'library'] as const) {
    for (const goes of ['bin', 'remove'] as const)
      test(`${tree}: kept at the top level once Main has ${goes === 'bin' ? 'binned' : 'deleted'} what it was in`, () =>
        using(tree, async ({ there, main, refusal, changes, publish, isIn, here }) => {
          const made = await there.make('Made', 'spare')
          await main.bin('spare')
          if (goes === 'remove') await main.removeBinned('spare')
          expect(await isIn(made, here)).toBe('top')
          expect(await refusal()).toContain('Move it to the top level to keep it there.')
          await there.move(made, null)
          expect((await changes()).some((change) => change.kind === 'orphaned')).toBe(false)
          await publish()
          expect(await isIn(made)).toBe('top')
        }))
  }

  for (const tree of ['pages', 'media'] as const)
    for (const inWorkspace of [false, true])
      test(`${tree}: an undo ${inWorkspace ? 'in a workspace ' : ''}says that an item can't go back into what is in it now`, () =>
        using(tree, async ({ s, there, main, publish, isIn }) => {
          await there.move('item', 'target')
          await publish()
          const [change] = await changesOf(s)
          await main.move('above', 'item')
          const answer = await s.send('POST', `${CHANGES}/${change}/revert`, { inWorkspace })
          expect(answer.status).toBe(409)
          expect(await answer.text()).toContain('Item')
          expect([await isIn('item'), await isIn('above')]).toEqual(['target', 'item'])
        }))
})
