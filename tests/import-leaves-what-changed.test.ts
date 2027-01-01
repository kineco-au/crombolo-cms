/** Story 1022: an import, and undoing one, leave what was changed since, whatever kind of item it is. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { contentImport, importStager } from '@crombolo/cli'
import { revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { asAnEarlierRelease } from './support/earlier-release.ts'
import { closeSites, importingSite } from './support/import-ways.ts'
import { takenOut } from './support/out-of-the-bin.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

const TYPES = ['plain', 'album', 'quote'] as const
type Site = Awaited<ReturnType<typeof importingSite>>

const undo = (s: Site, run: string | undefined, options = {}) =>
  revertRun(s.db, run as string, { nodeId: 'test', mayOpen: 'everyone', ...options })

describe(`an import and its undo leave what was changed since (story 1022, ${dialectUnderTest})`, () => {
  for (const type of TYPES) {
    /** An item that came with an import, and that import. */
    const brought = async () => {
      const s = await importingSite('straight to Main')
      const key = await s.make(type, { name: 'Item', title: 'File' })
      const file = await s.packageOf([key])
      await s.remove(key)
      const { runId } = await s.take(file)
      return { s, key, file, runId }
    }

    test(`a name given since the last import was undone is asked about (${type})`, async () => {
      const { s, key, file, runId } = await brought()
      expect((await undo(s, runId)).runId).toBeTruthy()
      await takenOut(
        s.db,
        { plain: 'document', album: 'media', quote: 'element' }[type] as 'document',
        key,
        null,
      )
      await s.save(key, { name: 'Renamed' })
      if (type !== 'album') await s.publish(key)
      expect((await s.asks(file)).map((f) => f.propertyAlias)).toEqual(['@name'])
      expect(await s.draft(key)).toEqual({ name: 'Renamed', title: 'File' })
      await s.take(file)
      expect((await s.draft(key))?.name).toBe('Item')
    })

    test(`one moved since stops the undo, and stays where it is (${type})`, async () => {
      const { s, key, runId } = await brought()
      const place = await s.place(type, 'Elsewhere')
      await s.move(key, place)
      const refused = await undo(s, runId)
      expect(refused.runId).toBeUndefined()
      // A move is a change of its own, which is undone first.
      expect(refused.check.outstanding.map((f) => f.code)).toContain('later-run')
      expect(await s.names(type, place)).toEqual(['Item'])
    })

    test(`one an earlier release moved since is asked about, and left where it is (${type})`, async () => {
      // Those releases kept a page's move as a change of its own too.
      if (type === 'plain') return
      const { s, key, runId } = await brought()
      const place = await s.place(type, 'Elsewhere')
      await asAnEarlierRelease(s.h, () => s.move(key, place))
      const refused = await undo(s, runId)
      expect(refused.runId).toBeUndefined()
      expect(refused.check.outstanding).toHaveLength(1)
      expect(refused.check.outstanding[0]?.message).toContain('"Item" was moved since the import')
      expect((await undo(s, runId, { resolutions: { [key]: 'skip' } })).runId).toBeTruthy()
      expect(await s.names(type, place)).toEqual(['Item'])
    })

    test(`one moved with what it is in is not binned out of it (${type})`, async () => {
      if (type === 'quote') return
      const s = await importingSite('straight to Main')
      const holder = await s.make(type, { name: 'Holder' })
      const inside = await s.make(type, { name: 'Inside', title: 'File' }, { parent: holder })
      const file = await s.packageOf([holder, inside])
      await s.remove(inside)
      await s.remove(holder)
      const { runId } = await s.take(file)
      const place = await s.place(type, 'Elsewhere')
      // Media moved by hand was in no change before 0.118.0.
      await asAnEarlierRelease(s.h, () => s.move(holder, place))
      const refused = await undo(s, runId)
      expect(refused.runId).toBeUndefined()
      if (type === 'plain') return
      expect(refused.check.outstanding.map((f) => f.subjectName)).toEqual(['Holder'])
      expect((await undo(s, runId, { resolutions: { [holder]: 'skip' } })).runId).toBeTruthy()
      expect(await s.names(type, holder)).toEqual(['Inside'])
    })

    test(`one an import put somewhere else to begin with is not one moved (${type})`, async () => {
      const s = await importingSite('straight to Main')
      const key = await s.make(type, { name: 'Item' })
      const file = await s.packageOf([key])
      await s.remove(key)
      const place = await s.place(type, 'Place')
      const { runId } = await s.take(file, { under: place })
      expect(await s.names(type, place)).toEqual(['Item'])
      expect((await undo(s, runId)).runId).toBeTruthy()
      expect(await s.names(type, place)).toEqual([])
    })

    test(`into a workspace, what is in the bin is named though nothing else is brought (${type})`, async () => {
      const s = await importingSite('staged and published')
      const key = await s.make(type, { name: 'Item' })
      const file = await s.packageOf([key])
      await s.bin(key)
      const result = await s.take(file, {}, true)
      expect(result.notes?.join()).toContain('"Item" is in the recycle bin here')
    })
  }

  test('two imports of one package in a day have a workspace each', async () => {
    const s = await importingSite('staged and published')
    const keys = [await s.make('plain', { name: 'One' }), await s.make('plain', { name: 'Two' })]
    const files = [await s.packageOf([keys[0] as string]), await s.packageOf([keys[1] as string])]
    for (const key of keys) await s.remove(key)
    const staged = async (bundle: string | undefined) => {
      const stager = importStager(s.h.server.config, { server: s.h.server })
      const result = await contentImport(s.h.server.config, {
        bundle: bundle as string,
        publish: true,
        backupTaken: true,
        stage: stager.stage,
        server: s.h.server,
      }).finally(() => stager.close())
      return result.staged?.workspace as { key: string; name: string }
    }
    const [first, second] = [await staged(files[0]), await staged(files[1])]
    expect(second.key).not.toBe(first.key)
    expect(second.name).toBe(`${first.name} (2)`)
  })
})
