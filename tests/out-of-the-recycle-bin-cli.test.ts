/** Story 919: a page deleted and restored from the command line is a draft in every language. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { DE, EN } from './support/two-languages.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  describe(`deleted and restored ${where} (${dialectUnderTest})`, () => {
    test('one language published is live alone', async () => {
      const { run } = await place(cleanup, {}, false)
      const ok = async (...args: string[]) => {
        const ran = await run('admin', ...args, '-o', 'json')
        expect(ran.code, ran.out + ran.err).toBe(0)
        return JSON.parse(ran.out)
      }
      const page = await ok('content', 'show', `/Bulletin ${EN}`)
      const states = async () =>
        Object.fromEntries(
          (
            (await ok('content', 'show', page.key)).variants as Array<{
              culture: string
              state: string
            }>
          ).map((v) => [v.culture, v.state]),
        )
      expect(await states()).toEqual({ [EN]: 'Published', [DE]: 'Published' })
      await ok('content', 'delete', page.key)
      await ok('recycle-bin', 'restore', page.key)
      expect(await states()).toEqual({ [EN]: 'Draft', [DE]: 'Draft' })
      await ok('content', 'publish', page.key, '--culture', EN)
      expect(await states()).toEqual({ [EN]: 'Published', [DE]: 'Draft' })
    })
  })
