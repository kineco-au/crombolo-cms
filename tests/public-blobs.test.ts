/** Story 1221: the bytes of a public file are kept while anything names them, and go once nothing does. */
import { afterEach, describe, expect, test } from 'bun:test'
import { publicLine, readPublicLine } from '@crombolo/core'
import {
  type BlobUse,
  bytesToLetGo,
  ChangeRepository,
  type Db,
  lostTexts,
  PublicBlobRepository,
  UNNAMED_KEPT_MS,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const open: Db[] = []
afterEach(async () => {
  for (const db of open.splice(0)) await db.close()
})

const NOW = new Date('2026-12-31T12:00:00Z')
const LATER = () => new Date(Date.now() + UNNAMED_KEPT_MS + 60_000)
const LOGO = { sha256: 'a'.repeat(64), size: 5_000_000_000 }
const FONT = { sha256: 'b'.repeat(64), size: 0 }

describe('the line that stands for a public file', () => {
  test.each([LOGO, FONT])('says its bytes, and is read back: %p', (bytes) => {
    expect(readPublicLine(publicLine(bytes))).toEqual(bytes)
  })

  test.each([
    '',
    'body { color: red }\n',
    publicLine(LOGO).trimEnd(),
    `${publicLine(LOGO)}\n`,
    publicLine(LOGO).toUpperCase(),
    publicLine({ ...LOGO, sha256: 'a' }),
    publicLine({ ...LOGO, size: -1 }),
    publicLine({ ...LOGO, size: 1.5 }),
  ])('nothing else is one: %p', (text) => {
    expect(readPublicLine(text)).toBeUndefined()
  })
})

describe('which bytes go', () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms)
  const cases: Array<[string, Partial<BlobUse>, boolean]> = [
    ['nothing names them, for over a day', {}, true],
    ['nothing names them, for less', { storedAt: ago(UNNAMED_KEPT_MS - 1) }, false],
    ['a workspace names them', { inWorkspace: true }, false],
    ['a change names them', { inChange: true }, false],
    ['both do', { inWorkspace: true, inChange: true }, false],
  ]
  test.each(cases)('%s', (_, use, goes) => {
    const one = {
      hash: 'h',
      storedAt: ago(UNNAMED_KEPT_MS + 1),
      inWorkspace: false,
      inChange: false,
      ...use,
    }
    expect(bytesToLetGo([one], NOW)).toEqual(goes ? ['h'] : [])
  })
})

describe(`bytes kept for a site (${dialectUnderTest})`, () => {
  async function site() {
    const db = await migratedDb()
    open.push(db)
    const { id } = await new WorkspaceRepository(db).open({
      name: 'Spring sale',
      ownerKey: crypto.randomUUID(),
      quiet: true,
    })
    return { db, id, blobs: new PublicBlobRepository(db), files: new WorkspaceFileRepository(db) }
  }

  test('a workspace holds a public file as any other, by the line that names it', async () => {
    const { db, id, blobs, files } = await site()
    await blobs.keep(LOGO, '.public/a/1')
    await files.write(id, 'public/logo.png', publicLine(LOGO))
    expect(await files.changes(id)).toEqual([
      { path: 'public/logo.png', class: null, base: null, now: publicLine(LOGO) },
    ])
    expect(await lostTexts(db)).toEqual([])
    const texts = await db.q.selectFrom('file_blob').select('text').execute()
    expect(texts.filter(({ text }) => readPublicLine(text))).toEqual([])
  })

  test('one named before its bytes come is no lost text, and takes them when they do', async () => {
    const { db, id, blobs, files } = await site()
    await files.rebase(id, 'public/logo.png', publicLine(LOGO), publicLine(FONT))
    expect(await files.changes(id)).toMatchObject([
      { base: publicLine(LOGO), now: publicLine(FONT) },
    ])
    expect(await lostTexts(db)).toEqual([])
    expect(await blobs.find(LOGO)).toBeUndefined()
    expect((await blobs.held([LOGO])).size).toBe(0)
    expect(await blobs.keep(LOGO, '.public/a/1')).toBe('.public/a/1')
    expect(await blobs.find(LOGO)).toEqual({ ...LOGO, storedAs: '.public/a/1' })
  })

  test('the same bytes are kept once, under the first key', async () => {
    const { blobs } = await site()
    expect(await blobs.keep(LOGO, '.public/a/1')).toBe('.public/a/1')
    expect(await blobs.keep(LOGO, '.public/a/2')).toBe('.public/a/1')
    expect(await blobs.held([LOGO, FONT])).toEqual(
      new Map([[LOGO.sha256, { ...LOGO, storedAs: '.public/a/1' }]]),
    )
  })

  test('they go once nothing names them and they have been here a day', async () => {
    const { db, id, blobs, files } = await site()
    await blobs.keep(LOGO, '.public/a/1')
    await blobs.keep(FONT, '.public/b/1')
    await files.write(id, 'public/logo.png', publicLine(LOGO))
    expect(await blobs.letGo()).toEqual([])
    expect(await blobs.letGo(LATER())).toEqual(['.public/b/1'])
    await db.q.deleteFrom('workspace_file').where('workspace_id', '=', id).execute()
    expect(await blobs.letGo()).toEqual([])
    expect(await blobs.letGo(LATER())).toEqual(['.public/a/1'])
    expect(await blobs.find(LOGO)).toBeUndefined()
  })

  test('what a published change replaced stays, for its undo', async () => {
    const { db, blobs } = await site()
    await blobs.keep(LOGO, '.public/a/1')
    await blobs.keep(FONT, '.public/b/1')
    const changes = new ChangeRepository(db)
    const id = await changes.begin({ kind: 'edit', name: 'A picture', madeBy: null })
    await changes.item(id, {
      path: 'public/logo.png',
      kind: 'file-changed',
      class: 'none',
      before: publicLine(LOGO),
      after: publicLine(FONT),
    })
    expect(await blobs.letGo(LATER())).toEqual([])
  })
})
