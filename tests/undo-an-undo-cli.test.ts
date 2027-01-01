/**
 * Story 957 from the command line, in a site's folder and on a hosted one: an import reverted and
 * put back is the one `site revert --last` takes again, and a change undone three times is undone.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { type ContentSet, exportBundle, importBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { undoneByCommand } from './support/undone.ts'
import { WAYS, type Way } from './support/workspace-ways.ts'

// On a hosted site each undo and each publish is a job, looked at every 2 seconds.
setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

for (const [where, start] of WAYS)
  describe(`undoing an undo, ${where} (${dialectUnderTest}, story 957)`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    })
    afterAll(() => way.close())

    const live = async (name: string) => {
      const key = await way.s.make('document', name)
      await way.s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
      return key
    }
    const served = async (key: string) => (await way.s.standing())[key]?.served?.name

    test('an import put back is the last one again', async () => {
      const { s } = way
      const name = s.fresh('Page')
      const key = await live(name)
      const import1 = async (called: string) => {
        const node = await new NodeRepository(s.db).byKey(key)
        const { set } = await exportBundle(s.db, {
          roots: node ? [node] : [],
          asGiven: [key],
          descendants: false,
          snapshot: 'published',
          blueprints: false,
          withBlobs: false,
          siteName: 'Source',
          nodeId: 'source',
        } as Parameters<typeof exportBundle>[1])
        const { runId } = await importBundle(
          s.db,
          {
            ...set,
            manifest: { ...set.manifest, id: crypto.randomUUID() },
            nodes: set.nodes.map((n) => ({
              ...n,
              variants: n.variants.map((v) => ({ ...v, name: called })),
            })),
          } as ContentSet,
          { resolveAll: 'take-bundle', publish: true },
        )
        return runId as string
      }
      const [first, second] = [s.fresh('First'), s.fresh('Second')]
      await import1(first)
      const id = await import1(second)
      const revert = async (...which: string[]) => {
        const done = await way.run(['site', 'revert', ...which, '-o', 'json'])
        expect(done.code, done.err).toBe(0)
        return JSON.parse(done.out) as { runId: string; reverted: string }
      }
      const one = await revert(id)
      expect(await served(key)).toBe(first)
      await revert(one.runId)
      expect(await served(key)).toBe(second)
      expect((await revert('--last')).reverted).toBe(id)
      expect(await served(key)).toBe(first)
    })

    test('a change undone, put back and undone is undone', async () => {
      const { s } = way
      const [name, newer] = [s.fresh('Page'), s.fresh('Newer')]
      const key = await live(name)
      const here = await s.opened()
      await s.change('document', key, newer, here)
      await s.publishing(here)
      const last = async () =>
        (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
      for (const now of [name, newer, name]) {
        const change = await last()
        await undoneByCommand(way.run, change)
        expect(await served(key)).toBe(now)
        expect(await s.read(`${CHANGES}/${await last()}`)).toMatchObject({ undoes: { id: change } })
      }
    })
  })
