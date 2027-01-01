/** Story 1151: `crombolo recycle-bin restore` says which change it made, here and on a hosted site. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { undoneByCommand } from './support/undone.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  describe(`restored ${where} (${dialectUnderTest}, story 1151)`, () => {
    test('a page and a Library item, to where it was and to another place: a change of each, undone by its key', async () => {
      const at = await place(cleanup, {}, false)
      const ok = async (...args: string[]) => {
        const ran = await at.run('admin', ...args, '-o', 'json')
        expect(ran.code, ran.out + ran.err).toBe(0)
        return JSON.parse(ran.out)
      }
      const trashed = (key: string) =>
        at.inDb(async (db) => (await new NodeRepository(db).byKey(key))?.trashed)
      for (const [item, top] of [
        ['library:/Winter', 'library:/'],
        ['/Notice', '/'],
      ] as const) {
        const { key } = await ok(
          'content',
          'new',
          item,
          '--type',
          top === '/' ? 'contentPage' : 'menu',
        )
        const name = `Restore ${item.split('/').at(-1)}`
        await ok('content', 'delete', key)
        const plain = await at.run('admin', 'recycle-bin', 'restore', key)
        expect(plain.out + plain.err).toContain(`change ${name}`)
        expect(await trashed(key)).toBe(false)
        await ok('content', 'delete', key)
        const { change } = await ok('recycle-bin', 'restore', key, '--to', top)
        expect(change).toEqual({ id: expect.any(String), key: expect.any(String), name })
        const { items } = await ok('changes')
        expect(items[0]).toMatchObject({ id: change.id, name })
        await undoneByCommand((args) => at.run('admin', ...args), change.id, ['page-deleted'])
        expect(await trashed(key)).toBe(true)
      }
    })

    test('a page given another name has its own back once that is undone, and it says so (story 1312)', async () => {
      const at = await place(cleanup, {}, false)
      const ok = async (...args: string[]) => {
        const ran = await at.run('admin', ...args)
        expect(ran.code, ran.out + ran.err).toBe(0)
        return ran.out
      }
      const made = async () =>
        JSON.parse(await ok('content', 'new', '/Members', '--type', 'contentPage', '-o', 'json'))
          .key as string
      const named = (key: string) =>
        at.inDb(async (db) => (await new NodeRepository(db).byKey(key))?.text)
      const key = await made()
      await ok('content', 'delete', key)
      await made()
      const { change } = JSON.parse(
        await ok('recycle-bin', 'restore', key, '--to', '/', '-o', 'json'),
      )
      expect(await named(key)).toBe('Members (1)')
      const says = 'Has the name it had before: "Members".'
      expect(await ok('revert', change.id)).toContain(says)
      const undone = await undoneByCommand((args) => at.run('admin', ...args), change.id, [
        'page-deleted',
      ])
      expect(undone.left).toEqual([says])
      expect(await named(key)).toBe('Members')
    })
  })
