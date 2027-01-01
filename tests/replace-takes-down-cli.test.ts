/**
 * Story 836 from the command line: `site import` says what it unpublishes before it starts, in
 * words and in JSON, and a revert of its change puts it back.
 */
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { asMainWriter, currentSchemaState, type Db, DocumentRepository } from '@crombolo/data'
import { type Cleanup, folderSite } from './support/one-language-sites.ts'
import { undoneByCommand } from './support/undone.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

test('site import names what it unpublishes, and a revert publishes it again (story 836)', async () => {
  const place = await folderSite(cleanup, {}, false)
  const pages = async (db: Db) => {
    const { version, revision } = await currentSchemaState(db)
    return new DocumentRepository(db, { nodeState: { version, revision } })
  }
  const key = await place.inDb(async (db) => {
    const rows = await db.q
      .selectFrom('node as n')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .select('n.unique_id')
      .where('n.node_object_type', '=', ObjectTypes.Document)
      .where('d.published', '=', db.dialect.boolValue(true) as boolean)
      .execute()
    expect(rows.length).toBeGreaterThan(0)
    return String(rows[0]?.unique_id)
  })
  const writing = <T>(work: (db: Db) => Promise<T>) =>
    place.inDb((db) =>
      asMainWriter({ goesAhead: true, silent: true, since: new Date() }, () => work(db)),
    )
  const live = () =>
    place.inDb(
      async (db) =>
        ((await (await pages(db)).eventMarkers(key))?.served ?? []).filter(
          (s) => s.eventId !== null,
        ).length,
    )
  const before = await live()
  const file = join(place.here.dir, 'site-file.tgz')

  await writing(async (db) => (await pages(db)).unpublish(key, null))
  const made = await place.run('admin', 'site', 'export', '--out', file)
  expect(made.code, made.err).toBe(0)
  await writing(async (db) => (await pages(db)).publish(key, null))
  expect(await live()).toBe(before)

  const asked = await place.run('admin', 'site', 'import', file)
  expect(asked.code).not.toBe(0)
  expect(asked.out).toMatch(
    /unpublishes 1 page\(s\) or Library item\(s\), as the file has them:\n {4}Bulletin/,
  )
  expect(await live()).toBe(before)

  const done = await place.run('admin', 'site', 'import', file, '--replace', '-o', 'json')
  expect(done.code, done.err).toBe(0)
  const said = JSON.parse(done.out)
  expect((said.data ?? said).takesDown).toEqual([
    { key, kind: 'document', name: expect.stringContaining('Bulletin'), cultures: null },
  ])
  expect((said.data ?? said).staysLive).toEqual([])
  expect(await live()).toBe(0)

  const { items } = JSON.parse((await place.run('admin', 'changes', '-o', 'json')).out)
  await undoneByCommand((args) => place.run('admin', ...args), items[0].id)
  expect(await live()).toBe(before)
})
