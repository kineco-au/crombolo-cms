/**
 * Story 931 from the command line: `crombolo revert` of a deletion for good, in a site's folder
 * and on a hosted one: how many come back below the item, what is left, and all of them back.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { WAYS, type Way } from './support/workspace-ways.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

for (const [where, start] of WAYS)
  describe(`crombolo revert of a deletion for good, ${where} (${dialectUnderTest}, story 931)`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    })
    afterAll(() => way.close())

    test('it says how many come back below it and what is left, and brings them back', async () => {
      const { s } = way
      const name = s.fresh('Top')
      const top = await s.make('document', name)
      const below = await s.make('document', s.fresh('Below'), top)
      const deep = await s.make('document', s.fresh('Deep'), below)
      const binned = s.fresh('Binned')
      const gone = await s.make('document', binned, top)
      await s.ok('PUT', `/document/${gone}/move-to-recycle-bin`)
      const here = await s.opened()
      await s.ok('DELETE', `/document/${top}`, undefined, here)
      await s.publishing(here)
      const { items } = await s.read<{ items: Array<{ id: string }> }>(CHANGES)
      const change = items[0]?.id as string
      const left = `Left in the recycle bin: "${binned}".`

      const held = await way.run(['changes', change])
      expect(held.code, held.err).toBe(0)
      expect(held.out).toContain('3 page(s)')
      const said = await way.run(['revert', change])
      expect(said.code, said.err).toBe(0)
      expect(said.out).toContain(`${name}  goes back, with 2 below it`)
      expect(said.out).toContain(left)
      const done = await way.run(['revert', change, '--yes', '-o', 'json'])
      expect(done.code, done.err).toBe(0)
      expect(JSON.parse(done.out)).toMatchObject({ reverted: true, left: [left] })
      for (const [parent, child] of [
        [top, below],
        [below, deep],
      ])
        expect(
          await s.read(`/tree/document/children?parentId=${parent}&skip=0&take=10`),
        ).toMatchObject({ items: [{ id: child }] })
    })
  })
