/** Story 944: `crombolo recycle-bin empty` empties the Library's bin, here and on a hosted site. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import { asMainWriter, FolderRepository, NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { type Cleanup, folderSite, hostedSite, type Place } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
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

/** A folder with an item in it, and an item beside it. */
async function library(place: Place) {
  const ok = async (...args: string[]) => {
    const ran = await place.run('admin', ...args, '-o', 'json')
    expect(ran.code, ran.out + ran.err).toBe(0)
    return JSON.parse(ran.out)
  }
  const box = await place.inDb(async (db) => {
    const folders = new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)
    return (await folders.create({ name: 'Box', parentKey: null })).key
  })
  const make = async (path: string) =>
    (await ok('content', 'new', path, '--type', 'menu')).key as string
  const [winter, old] = [await make('library:/Box/Winter'), await make('library:/Old')]
  /** Whether each is in the bin; undefined where it is gone for good. */
  const trashed = (...keys: string[]) =>
    place.inDb(async (db) => {
      const nodes = new NodeRepository(db)
      return Promise.all(keys.map(async (key) => (await nodes.byKey(key))?.trashed))
    })
  return { ok, box, winter, old, trashed }
}

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  describe(`the Library's bin emptied ${where} (${dialectUnderTest}, story 944)`, () => {
    test('with --library, as pages and media are', async () => {
      const at = await place(cleanup, {}, false)
      const { ok, box, winter, old, trashed } = await library(at)
      await ok('content', 'delete', old)
      await binned(at, box)
      const empty = (...flags: string[]) => ok('recycle-bin', 'empty', '--library', ...flags)
      const young = await empty('--older-than', '1', '--yes')
      expect(young).toMatchObject({ items: [], kept: 2, changed: false })
      const dry = await empty('--dry-run')
      expect(dry.changed).toBe(false)
      expect(dry.items.map((i: { name: string; kind: string }) => [i.name, i.kind]).sort()).toEqual(
        [
          ['Box', 'library'],
          ['Old', 'library'],
        ],
      )
      expect(await trashed(old, box, winter)).toEqual([true, true, true])
      expect(await empty('--yes')).toMatchObject({ kept: 0, changed: true })
      expect(await trashed(old, box, winter)).toEqual([undefined, undefined, undefined])
    })

    test('without a kind named, and its undo brings back what went', async () => {
      const at = await place(cleanup, {}, false)
      const { ok, box, winter, old, trashed } = await library(at)
      if ('site' in at) {
        const gone = `${V1}/element/folder/${box}/move-to-recycle-bin`
        expect((await at.site.h.put(gone, {})).status).toBe(200)
      } else await binned(at, box)
      const [change] = (await ok('changes')).items as Array<{ id: string }>
      await ok('content', 'delete', old)
      const other = await ok('recycle-bin', 'empty', '--media', '--yes')
      expect(other).toMatchObject({ items: [], changed: false })
      expect((await ok('recycle-bin', 'empty', '--yes')).items).toHaveLength(2)
      expect(await trashed(old, box, winter)).toEqual([undefined, undefined, undefined])
      if (where === 'in this folder') return
      expect((await ok('revert', change?.id as string, '--yes')).reverted).toBe(true)
      expect(await trashed(old, box, winter)).toEqual([undefined, false, false])
    })
  })

test('someone who may not empty the Library’s is told that it stays', async () => {
  const at = await hostedSite(cleanup, {}, false)
  const { ok, old, trashed } = await library(at)
  await ok('content', 'delete', old)
  const pages = await at.site.person('pages', {
    sections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Umb.Section.Media'],
  })
  const plain = await at.site.runAs(pages, 'recycle-bin', 'empty', '--yes')
  expect(plain.code, plain.err).toBe(0)
  expect(plain.out + plain.err).toContain('the Library’s recycle bin, which you may not empty')
  expect(plain.out + plain.err).not.toContain('The recycle bin has nothing to delete')
  const named = await at.site.runAs(pages, 'recycle-bin', 'empty', '--library', '--yes')
  expect(named.code).not.toBe(0)
  expect(named.err).toContain('You may not delete Library items for good.')
  expect(await trashed(old)).toEqual([true])
})

test('a hosted site from before this is left as it is, and says why', async () => {
  const { run, site } = await hostedSite(cleanup, {}, false)
  site.between.after = (_request, answer) => {
    if (!answer.headers.get('content-type')?.includes('json')) return answer
    const headers = new Headers(answer.headers)
    headers.delete('content-length')
    return new Response(
      answer.body
        ?.pipeThrough(new TextDecoderStream())
        .pipeThrough(
          new TransformStream<string, string>({
            transform: (text, to) => to.enqueue(text.replace('"recycle-bin-empty-library",', '')),
          }),
        )
        .pipeThrough(new TextEncoderStream()),
      { status: answer.status, headers },
    )
  }
  for (const flags of [[], ['--library']]) {
    const refused = await run('admin', 'recycle-bin', 'empty', ...flags, '--yes')
    expect(refused.code).not.toBe(0)
    expect(refused.err).toContain(
      'This site needs a newer crombolo to empty the Library’s recycle bin',
    )
  }
  for (const kind of ['--content', '--media']) {
    const done = await run('admin', 'recycle-bin', 'empty', kind, '--yes')
    expect(done.code, done.err).toBe(0)
  }
})
