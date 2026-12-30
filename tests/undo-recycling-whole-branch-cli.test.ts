/**
 * Story 934 from the command line: `crombolo revert` of a move to the recycle bin, in a site's folder
 * and on a hosted one: how many come back below the item, and each live as it was.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { WAYS, type Way } from './support/workspace-ways.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

for (const [where, start] of WAYS)
  describe(`crombolo revert of a move to the bin, ${where} (${dialectUnderTest}, story 934)`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    })
    afterAll(() => way.close())

    test('it says how many come back below it, and each is live again as it was', async () => {
      aboutMain('1119')
      const { s } = way
      const name = s.fresh('Top')
      const top = await s.make('document', name)
      const below = await s.make('document', s.fresh('Below'), top)
      const draft = await s.make('document', s.fresh('Draft'), below)
      for (const key of [top, below])
        await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
      const served = async () =>
        (
          await new DocumentRepository(s.db, {
            nodeState: s.h.server.schema.nodeState,
          }).loadPublished()
        ).flatMap((p) => ([top, below, draft].includes(p.key) ? [p.name] : []))
      const before = await served()
      expect(before).toHaveLength(2)
      await s.ok('PUT', `/document/${top}/move-to-recycle-bin`)
      const { items } = await s.read<{ items: Array<{ id: string }> }>(CHANGES)
      const change = items[0]?.id as string
      const held = await way.run(['changes', change])
      expect(held.out).toContain('3 page(s)')
      const said = await way.run(['revert', change])
      expect(said.code, said.err).toBe(0)
      expect(said.out).toContain(`${name}  goes back, with 2 below it`)
      const done = await way.run(['revert', change, '--yes', '-o', 'json'])
      expect(done.code, done.err).toBe(0)
      expect(JSON.parse(done.out)).toMatchObject({ reverted: true })
      expect((await served()).toSorted()).toEqual(before.toSorted())
    })
  })
