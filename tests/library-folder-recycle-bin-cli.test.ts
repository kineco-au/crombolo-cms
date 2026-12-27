/** Story 930: the Library's recycle bin from the command line, here and on a hosted site. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ObjectTypes } from '@crombolo/core'
import { FolderRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite, type Place } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

async function shelves(place: Place) {
  const ok = async (...args: string[]) => {
    const ran = await place.run('admin', ...args, '-o', 'json')
    expect(ran.code, ran.out + ran.err).toBe(0)
    return JSON.parse(ran.out)
  }
  const [shelf, box] = await place.inDb(async (db) => {
    const folders = new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)
    const made = await folders.create({ name: 'Shelf', parentKey: null })
    return [made.key, (await folders.create({ name: 'Box', parentKey: made.key })).key] as const
  })
  const make = async (name: string) =>
    (await ok('content', 'new', `library:/Shelf/Box/${name}`, '--type', 'menu')).key as string
  return { ok, shelf, box, winter: await make('Winter'), old: await make('Old') }
}

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  describe(`the Library's recycle bin ${where} (${dialectUnderTest}, story 930)`, () => {
    test('a folder deleted is listed, restored and moved out with what is in it', async () => {
      const { ok, shelf, box, winter, old } = await shelves(await place(cleanup, {}, false))
      const names = async (...flags: string[]) =>
        (await ok('recycle-bin', 'list', ...flags)).items.map(
          (i: { name: string; kind: string; from: { path: string } }) => [
            i.name,
            i.kind,
            i.from.path,
          ],
        )
      await ok('content', 'delete', old)
      await ok('content', 'delete', box)
      const both = [
        ['Box', 'library', 'library:/Shelf'],
        ['Old', 'library', null],
      ]
      expect((await names('--library')).sort()).toEqual(both)
      expect((await names()).sort()).toEqual(both)
      expect(await names('--content')).toEqual([])
      const back = await ok('recycle-bin', 'restore', 'library:/Shelf/Box')
      expect(back).toMatchObject({ item: { key: box, kind: 'library' }, to: { key: shelf } })
      const stands = async (key: string) => (await ok('content', 'show', key)).path
      expect(await stands(winter)).toBe('library:/Shelf/Box/Winter')
      expect(await names()).toEqual([['Old', 'library', 'library:/Shelf/Box']])

      await ok('content', 'delete', box)
      await ok('recycle-bin', 'restore', old, '--to', '/')
      expect(await stands(old)).toBe('library:/Old')
      await ok('content', 'move', box, '--to', 'library:/')
      expect(await stands(winter)).toBe('library:/Box/Winter')
      expect(await names('--library')).toEqual([])
    })
  })
