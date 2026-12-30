/** Story 1134: `site revert --resolve dictionary=skip` keeps words whose nesting was changed since. */
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { DictionaryRepository } from '@crombolo/data'
import { type Cleanup, folderSite } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

test('site revert keeps one moved since into what goes back into it', async () => {
  const place = await folderSite(cleanup, {}, false)
  const run = async (...args: string[]) => {
    const ran = await place.run('admin', 'site', ...args, '-o', 'json')
    expect(ran.code, ran.out + ran.err).toBe(0)
  }
  const keys = { Above: crypto.randomUUID(), Below: crypto.randomUUID(), In: crypto.randomUUID() }
  const words = () =>
    place.inDb(async (db) => {
      const all = await new DictionaryRepository(db).all()
      const nameOf = (key: string | null) => all.find((item) => item.key === key)?.name ?? null
      return Object.fromEntries(
        all
          .filter(({ name }) => name in keys)
          .map((item) => [
            item.name,
            [nameOf(item.parentKey), item.translations.map((t) => t.translation).join()],
          ]),
      )
    })
  const move = (name: keyof typeof keys, to: keyof typeof keys | null) =>
    place.inDb(async (db) =>
      expect(await new DictionaryRepository(db).move(keys[name], to && keys[to])).toBe('Success'),
    )
  for (const [name, parent] of [
    ['Above', null],
    ['Below', null],
    ['In', 'Below'],
  ] as const)
    await place.inDb(async (db) =>
      expect(
        await new DictionaryRepository(db).create({
          key: keys[name],
          name,
          parentKey: parent && keys[parent],
          translations: [{ isoCode: 'en-US', translation: `The words of ${name}` }],
        }),
      ).toBe('Success'),
    )
  const file = join(place.here.dir, 'site-file.tgz')
  await run('export', '--out', file)
  await move('Below', 'Above')
  await run('import', file, '--replace')
  expect((await words()).Below?.[0]).toBeNull()

  await move('Above', 'Below')
  const since = await words()
  await run('revert', '--last', '--resolve', 'dictionary=skip')
  expect(await words()).toEqual(since)
  expect(since).toEqual({
    Above: ['Below', 'The words of Above'],
    Below: [null, 'The words of Below'],
    In: ['Below', 'The words of In'],
  })
})
