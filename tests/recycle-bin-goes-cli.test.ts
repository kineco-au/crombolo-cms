/** Story 1152: `crombolo recycle-bin list` says when each goes, and `upgrade check` what will go. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { binExpiresFrom, binExpiryBegins, binExpiryEnds } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { changedInTheBin } from './support/out-of-the-bin.ts'

setDefaultTimeout(300_000)

const DAY = 86_400_000
const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  describe(`when it goes from the recycle bin ${where} (${dialectUnderTest}, story 1152)`, () => {
    test('the list says when, emptying answers as before, and an upgrade check what will go', async () => {
      const at = await place(cleanup, {}, false)
      const ok = async (...args: string[]) => {
        const ran = await at.run('admin', ...args)
        expect(ran.code, ran.out + ran.err).toBe(0)
        return ran.out
      }
      const json = async (...args: string[]) => JSON.parse(await ok(...args, '-o', 'json'))
      const { key } = await json('content', 'new', '/Notice', '--type', 'contentPage')
      await ok('content', 'delete', key)

      await at.inDb((db) => binExpiryBegins(db, new Date()))
      const [item] = (await json('recycle-bin', 'list')).items
      expect(item.key).toBe(key)
      const days = (new Date(item.goesAt).getTime() - Date.now()) / DAY
      expect(days).toBeGreaterThan(29.9)
      expect(days).toBeLessThan(30.1)
      expect(await ok('recycle-bin', 'list')).toContain('goes in 30 days')

      if (place === folderSite) {
        expect((await json('upgrade', 'check')).recycleBin).toBeNull()
        await at.inDb(binExpiryEnds)
        expect((await json('recycle-bin', 'list')).items[0].goesAt).toBeNull()
        expect(await ok('recycle-bin', 'list')).not.toContain('goes')
        const { recycleBin } = await json('upgrade', 'check')
        expect(recycleBin).toEqual({ items: 1, changed: 0, from: expect.any(String) })
        expect(await ok('upgrade', 'check')).toContain('1 item is in the recycle bin')
        expect(await ok('upgrade', 'check')).not.toContain('changed while in the recycle bin')
        await at.inDb((db) => changedInTheBin(db, 'document', key, 'Newer'))
        expect((await json('upgrade', 'check')).recycleBin).toMatchObject({ items: 1, changed: 1 })
        expect(await ok('upgrade', 'check')).toContain(
          '1 item was changed while in the recycle bin. If you restore it, you get the changed version.',
        )
        expect(await at.inDb(binExpiresFrom)).toBeUndefined()
      }

      await ok('recycle-bin', 'empty', '--yes')
      expect((await json('recycle-bin', 'list')).items).toEqual([])
    })
  })
