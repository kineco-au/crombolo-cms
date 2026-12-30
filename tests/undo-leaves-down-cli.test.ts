/** Story 1161 from the command line, in a site's folder and on a hosted one. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { WAYS, type Way } from './support/workspace-ways.ts'

for (const [where, start] of WAYS)
  describe(`crombolo revert leaves down what came down since, ${where} (${dialectUnderTest}, story 1161)`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    })
    afterAll(() => way.close())

    test('a page changed, then binned with what it is in and restored', async () => {
      const { s } = way
      const [item, below] = await inMain(s.h, async (main) => {
        const make = async (name: string, parent: string | null) =>
          s.keyOf(await main.post(`${V1}/document`, s.body('document', name, parent)))
        const first = await make('Item', null)
        return [first, await make('Below', first)] as const
      })
      const work = await s.opened()
      await s.change('document', below, 'Newer', work)
      await s.publishing(work)
      const [change] = (
        await s.read<{ items: Array<{ id: string }> }>(`${BACKOFFICE}/crombolo/api/changes`)
      ).items
      await s.ok('PUT', `/document/${item}/move-to-recycle-bin`)
      await s.ok('PUT', `/recycle-bin/document/${item}/restore`, { target: null })
      const done = await way.run(['revert', change?.id as string, '--yes'])
      expect(done.code, done.err).toBe(0)
      expect((await s.standing())[below]).toMatchObject({ name: 'Below', served: null })
    })
  })
