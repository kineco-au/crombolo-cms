/** Story 930: the Library's recycle bin from the command line, here and on a hosted site. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import { asMainWriter, FolderRepository, NodeRepository } from '@crombolo/data'
import { namedPath } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite, type Place } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** The path of an item out of the bin. */
const standing = (place: Place, key: string) =>
  place.inDb(async (db) => {
    const node = await new NodeRepository(db).byKey(key)
    return node?.trashed ? undefined : `library:/${await namedPath(db, key, 'library')}`
  })

/** Moved to the Library's bin in Main: from a workspace a folder of items is not deleted. */
const binned = (place: Place, key: string) =>
  place.inDb((db) =>
    asMainWriter({ goesAhead: true, silent: true, since: new Date() }, () =>
      new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element).toRecycleBin(
        key,
        SystemNodes.ElementRecycleBin,
      ),
    ),
  )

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
    test('a folder deleted is listed and restored with what is in it', async () => {
      const at = await place(cleanup, {}, false)
      const { ok, shelf, box, winter, old } = await shelves(at)
      const stands = (key: string) => standing(at, key)
      const names = async (...flags: string[]) =>
        (await ok('recycle-bin', 'list', ...flags)).items.map(
          (i: { name: string; kind: string; from: { path: string } }) => [
            i.name,
            i.kind,
            i.from.path,
          ],
        )
      await ok('content', 'delete', old)
      await binned(at, box)
      const both = [
        ['Box', 'library', 'library:/Shelf'],
        ['Old', 'library', null],
      ]
      expect((await names('--library')).sort()).toEqual(both)
      expect((await names()).sort()).toEqual(both)
      expect(await names('--content')).toEqual([])
      const back = await ok('recycle-bin', 'restore', 'library:/Shelf/Box')
      expect(back).toMatchObject({ item: { key: box, kind: 'library' }, to: { key: shelf } })
      expect(await stands(winter)).toBe('library:/Shelf/Box/Winter')
      expect(await names()).toEqual([['Old', 'library', 'library:/Shelf/Box']])

      await binned(at, box)
      await ok('recycle-bin', 'restore', old, '--to', '/')
      expect(await stands(old)).toBe('library:/Old')
      await ok('recycle-bin', 'restore', box, '--to', 'library:/')
      expect(await stands(winter)).toBe('library:/Box/Winter')
      expect(await names('--library')).toEqual([])
    })
  })

test('a hosted site from before this is told of, and lists pages and media as before', async () => {
  const { run, site } = await hostedSite(cleanup, {}, false)
  const asked: string[] = []
  site.between.before = (request) => void asked.push(new URL(request.url).search)
  site.between.after = (_request, answer) => {
    if (!answer.headers.get('content-type')?.includes('json')) return answer
    const headers = new Headers(answer.headers)
    headers.delete('content-length')
    return new Response(
      answer.body
        ?.pipeThrough(new TextDecoderStream())
        .pipeThrough(
          new TransformStream<string, string>({
            transform: (text, to) => to.enqueue(text.replace('"library-recycle-bin",', '')),
          }),
        )
        .pipeThrough(new TextEncoderStream()),
      { status: answer.status, headers },
    )
  }
  const refused = await run('admin', 'recycle-bin', 'list', '--library')
  expect(refused.code).not.toBe(0)
  expect(refused.err).toContain(
    'This site needs a newer crombolo to show the Library’s recycle bin',
  )
  const listed = await run('admin', 'recycle-bin', 'list', '-o', 'json')
  expect(listed.code, listed.err).toBe(0)
  expect(JSON.parse(listed.out).items).toEqual([])
  expect(asked.join()).not.toContain('kind=library')
})
