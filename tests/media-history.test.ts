/**
 * Story 846: a media item's earlier files stay with its versions, which can be compared,
 * restored and deleted for good; each goes once nothing names it.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DbDate, NodeRepository, UserGroupRepository } from '@crombolo/data'
import {
  fileSystemMediaStore,
  MediaFileStore,
  mediaStorage,
  removeUnneededMedia,
} from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import {
  DE,
  EN,
  FR,
  type MediaLanguageSite,
  mediaLanguageSite,
  picture,
  WORKSPACES,
} from './support/media-languages.ts'

const API = `${BACKOFFICE}/crombolo/api/media-history`
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

interface Version {
  id: string
  draft: boolean
  by: { name: string } | null
  changes: Array<{ name: string; culture: string | null }>
  files: Array<{ culture: string | null; src: string; name: string; kept: boolean }>
}
interface Row {
  name: string
  culture: string | null
  from: unknown
  to: unknown
  same: boolean
}

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

async function site(varies = false) {
  const s = await mediaLanguageSite({ type: { varies } })
  open.push(s)
  type Where = { workspace?: string; as?: Harness }
  const ask = (method: string, path: string, body?: unknown, where: Where = {}) =>
    s.send(method, `${API}/${path}`, body, where)
  const history = async (key: string, where: Where & { show?: string } = {}) =>
    (await (
      await s.done(
        await ask(
          'GET',
          `${key}/history${where.show ? `?show=${where.show}` : ''}`,
          undefined,
          where,
        ),
      )
    ).json()) as { versions: Version[]; may: { restore: boolean; delete: boolean } }
  const restore = (key: string, id: string | undefined, body: unknown = {}, where: Where = {}) =>
    ask('POST', `${key}/versions/${id}/rollback`, body, where)
  const remove = (key: string, id: string | undefined, where: Where = {}) =>
    ask('DELETE', `${key}/versions/${id}`, undefined, where)
  const compare = async (key: string, query: string) =>
    (
      (await (await s.done(await ask('GET', `${key}/compare?${query}`))).json()) as { rows: Row[] }
    ).rows.filter((row) => !row.same)
  /** The status a visitor, and the administrator, are answered with. */
  const seen = async (src: string) => [await s.served(src), (await s.h.call(src)).status]
  /** As a file replaced before its versions kept it. */
  const lose = async (src: string) => {
    await s.db.q.deleteFrom('media_file').where('url', '=', src).execute()
    rmSync(join(s.root, 'media', ...src.replace(/^\/media\//, '').split('/')))
  }
  /** A save of its words alone, its file sent back as it is. */
  const words = async (key: string, altText: string, where: Where = {}) => {
    const file = (await s.read(key, where)).values.find((v) => v.alias === 'umbracoFile')
    await s.save(key, 'Shop', [file, ...s.text('altText', altText)], where)
  }
  return { ...s, words, ask, history, restore, remove, compare, seen, lose }
}

/** An item given a first file, then a second. */
async function replaced(s: Awaited<ReturnType<typeof site>>) {
  const key = await s.create('Shop', [
    await s.file(null, 'old.png', {
      body: picture(20, 10),
      crops: [
        { alias: 'wide', width: 9, height: 3, coordinates: { x1: 0, y1: 0, x2: 0.5, y2: 0 } },
      ],
      focalPoint: { left: 0.25, top: 0.75 },
    }),
    ...s.text('altText', 'The old front'),
  ])
  const old = await s.src(key)
  await s.save(key, 'Store', [
    await s.file(null, 'new.png', { body: picture(30, 12) }),
    ...s.text('altText', 'The new front'),
  ])
  return { key, old, now: await s.src(key) }
}

describe(`media history (${dialectUnderTest})`, () => {
  test('a file replaced stays for its version, open to who may open the item alone', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    expect([s.stored(old), s.stored(now)]).toEqual([true, true])
    expect(await s.seen(old)).toEqual([404, 200])
    expect(await s.seen(`${old}?width=5`)).toEqual([404, 200])
    expect((await s.h.call(old)).headers.get('cache-control')).toContain('no-store')
    expect(await s.seen(now)).toEqual([200, 200])

    const { versions, may } = await s.history(key)
    expect(may).toEqual({ restore: true, delete: true })
    expect(versions.map((v) => v.files.map((f) => [f.name, f.kept]))).toEqual([
      [['new.png', true]],
      [['old.png', true]],
    ])
    expect(versions[0]?.by?.name).toBeTruthy()
    expect(versions[0]?.changes.map((c) => c.name)).toEqual(
      expect.arrayContaining(['File', 'Crops', 'Focal point', 'Alternative text', 'Name']),
    )
    expect(versions[0]?.changes.some((c) => /Width|Size/.test(c.name))).toBe(false)
  })

  test('two versions compare by file, crops, focal point and words', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    const { versions } = await s.history(key)
    const rows = await s.compare(key, `from=${versions[1]?.id}`)
    expect(Object.fromEntries(rows.map((r) => [r.name, [r.from, r.to]]))).toEqual({
      Name: ['Shop', 'Store'],
      File: [
        { src: old, name: 'old.png', kept: true },
        { src: now, name: 'new.png', kept: true },
      ],
      Crops: ['wide', null],
      'Focal point': ['25%, 75%', null],
      'Alternative text': ['The old front', 'The new front'],
    })
  })

  test('a version restored brings back its file, crops, focal point, facts, name and words', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    const { versions } = await s.history(key)
    await s.done(await s.restore(key, versions[1]?.id))
    const { names, values } = await s.held(key)
    expect(names).toEqual({ all: 'Shop' })
    expect(values).toMatchObject({
      umbracoFile: { src: old, focalPoint: { left: 0.25, top: 0.75 } },
      umbracoWidth: 20,
      altText: 'The old front',
    })
    expect((values.umbracoFile as { crops: unknown[] }).crops).toHaveLength(1)
    expect([await s.seen(old), await s.seen(now)]).toEqual([
      [200, 200],
      [404, 200],
    ])
  })

  test('a file cleared is kept too, and one item keeps another’s file from going', async () => {
    const s = await site()
    const { key, old } = await replaced(s)
    await s.save(key, 'Store', [
      { alias: 'umbracoFile', culture: null, segment: null, value: null },
    ])
    expect(s.stored(old)).toBe(true)
    // A second item is given the same address, as an import may.
    const other = await s.create('Other', [await s.file(null, 'other.png')])
    const node = await s.db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', other)
      .executeTakeFirstOrThrow()
    await s.db.q
      .updateTable('content')
      .set({ file_url: old })
      .where('node_id', '=', Number(node.id))
      .execute()
    expect(await s.served(old)).toBe(200)
    await s.done(await s.send('DELETE', `${V1}/media/${key}`))
    expect(s.stored(old)).toBe(true)
  })

  test('deleting the item for good takes every version’s file', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    await s.done(await s.send('PUT', `${V1}/media/${key}/move-to-recycle-bin`, {}))
    expect([await s.seen(old), await s.seen(now)]).toEqual([
      [404, 200],
      [404, 200],
    ])
    const { versions, may } = await s.history(key)
    expect(may).toEqual({ restore: false, delete: false })
    expect((await s.restore(key, versions[1]?.id)).status).toBe(409)
    expect((await s.remove(key, versions[1]?.id)).status).toBe(409)
    await s.done(await s.send('DELETE', `${V1}/recycle-bin/media/${key}`))
    expect([s.stored(old), s.stored(now)]).toEqual([false, false])
  })

  test('one language is restored alone, and all of them together', async () => {
    const s = await site(true)
    const key = await s.create({ [EN]: 'Shop', [DE]: 'Laden' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    await s.save(key, { [EN]: 'Store', [DE]: 'Neu', [FR]: 'Magasin' }, [
      await s.file(EN, 'en2.png'),
      await s.file(DE, 'de2.png'),
      await s.file(FR, 'fr.png'),
    ])
    const [en2, fr] = [await s.src(key, EN), await s.src(key, FR)]
    const german = await s.history(key, { show: DE })
    expect(german.versions.map((v) => v.files.map((f) => f.name))).toEqual([
      ['de2.png'],
      ['de.png'],
    ])
    const first = german.versions[1]?.id
    await s.done(await s.restore(key, first, { cultures: [DE] }))
    expect([await s.src(key, EN), await s.src(key, DE), await s.src(key, FR)]).toEqual([
      en2,
      de,
      fr,
    ])
    const refused = await s.restore(key, first, { cultures: [FR] })
    expect([refused.status, await refused.json()]).toEqual([
      400,
      { message: `It was not in ${FR} then.` },
    ])
    await s.done(await s.restore(key, first))
    expect((await s.held(key)).names).toEqual({ [EN]: 'Shop', [DE]: 'Laden' })
    expect([await s.src(key, EN), await s.src(key, DE)]).toEqual([en, de])
    expect([s.stored(en2), s.stored(fr)]).toEqual([true, true])
    expect(await s.seen(fr)).toEqual([404, 200])
  })

  test('someone limited to German restores German, and not every language', async () => {
    const s = await site(true)
    const key = await s.create({ [EN]: 'Shop', [DE]: 'Laden' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const de = await s.src(key, DE)
    await s.save(key, { [EN]: 'Store', [DE]: 'Neu' }, [
      await s.file(EN, 'en2.png'),
      await s.file(DE, 'de2.png'),
    ])
    const groups = new UserGroupRepository(s.db)
    const editor = await groups.byAlias('editor')
    if (!editor) throw new Error('no editor group')
    await groups.save({ ...editor, hasAccessToAllLanguages: false, languages: [DE] })
    const as = await signInAsGroup(s.h, 'editor', 'dora@example.com')
    const first = (await s.history(key, { as })).versions[1]?.id
    expect((await s.restore(key, first, {}, { as })).status).toBe(403)
    await s.done(await s.restore(key, first, { cultures: [DE] }, { as }))
    expect(await s.src(key, DE)).toBe(de)
  })

  test('a file replaced before versions kept theirs is no longer kept, and its words come back', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    await s.lose(old)
    const { versions } = await s.history(key)
    expect(versions[1]?.files).toEqual([{ culture: null, src: old, name: 'old.png', kept: false }])
    const plan = (await (
      await s.done(await s.ask('GET', `${key}/versions/${versions[1]?.id}/plan`))
    ).json()) as { notRestored: Array<{ reason: string }> }
    expect(plan.notRestored.map((n) => n.reason)).toEqual(['file-gone'])
    await s.done(await s.restore(key, versions[1]?.id))
    const { names, values } = await s.held(key)
    expect([names.all, values.altText, values.umbracoWidth]).toEqual(['Shop', 'The old front', 30])
    expect(await s.src(key)).toBe(now)
    expect(await s.served(now)).toBe(200)
  })

  test('one earlier version is deleted for good, with a file only it had', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    await s.words(key, 'Third')
    const before = (await s.history(key)).versions
    expect(before).toHaveLength(3)
    const goes = async (id: string | undefined) =>
      (
        (await (await s.done(await s.ask('GET', `${key}/versions/${id}`))).json()) as {
          files: Array<{ src: string; goes: boolean }>
        }
      ).files
    expect(await goes(before[1]?.id)).toEqual([{ src: now, goes: false }])
    expect(await goes(before[2]?.id)).toEqual([{ src: old, goes: true }])
    const held = await s.held(key)

    expect((await s.remove(key, before[0]?.id)).status).toBe(409)
    expect(await (await s.done(await s.remove(key, before[1]?.id))).json()).toMatchObject({
      removed: [],
    })
    expect(await s.held(key)).toEqual(held)
    expect(s.stored(now)).toBe(true)
    expect(await (await s.done(await s.remove(key, before[2]?.id))).json()).toMatchObject({
      removed: [old],
    })
    expect([s.stored(old), await s.served(old)]).toEqual([false, 404])
    expect((await s.history(key)).versions.map((v) => v.id)).toEqual([before[0]?.id as string])
    expect(await s.held(key)).toEqual(held)
    expect((await s.remove(key, before[2]?.id)).status).toBe(404)
  })

  test('a file two versions had stays until both are deleted', async () => {
    const s = await site()
    const { key, old } = await replaced(s)
    await s.done(await s.restore(key, (await s.history(key)).versions[1]?.id))
    await s.save(key, 'Third', [await s.file(null, 'third.png')])
    const { versions } = await s.history(key)
    expect(versions).toHaveLength(4)
    expect(await (await s.done(await s.remove(key, versions[3]?.id))).json()).toMatchObject({
      removed: [],
    })
    expect(s.stored(old)).toBe(true)
    expect(await (await s.done(await s.remove(key, versions[1]?.id))).json()).toMatchObject({
      removed: [old],
    })
    expect(s.stored(old)).toBe(false)
  })

  test('someone who may not delete the item, or not open it, deletes and sees no version', async () => {
    const s = await site()
    const { key, old } = await replaced(s)
    const { versions } = await s.history(key)
    const writer = await signInAsGroup(s.h, 'writer')
    const answers = [
      (await s.ask('GET', `${key}/history`, undefined, { as: writer })).status,
      (await s.remove(key, versions[1]?.id, { as: writer })).status,
      (await writer.call(old)).status,
    ]
    // Writers have no Media section.
    expect(answers).toEqual([404, 404, 404])
    expect(s.stored(old)).toBe(true)
  })

  test('undoing a workspace puts its file back; a version deleted since says so', async () => {
    const s = await site()
    const key = await s.create('Shop', [await s.file(null, 'old.png')])
    const old = await s.src(key)
    const workspace = await s.workspace()
    await s.save(key, 'Shop', [await s.file(null, 'new.png')], { workspace })
    const theirs = await s.src(key, null, { workspace })
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, {}))
    expect([await s.served(old), await s.served(theirs)]).toEqual([404, 200])
    const { items } = await s.h.json<{ items: Array<{ id: string }> }>(CHANGES)
    const revert = () => s.send('POST', `${CHANGES}/${items[0]?.id}/revert`, {})
    const { versions } = await s.history(key)
    const first = versions.find((v) => v.files[0]?.src === old)
    await s.done(await s.remove(key, first?.id))
    const refused = await revert()
    expect(refused.status, await refused.clone().text()).toBeGreaterThanOrEqual(400)
    expect(await refused.text()).toContain('was deleted')
    expect(await s.src(key)).toBe(theirs)
  })

  test('an open workspace holds the version and the file it started from', async () => {
    const s = await site()
    const key = await s.create('Shop', [await s.file(null, 'old.png')])
    const old = await s.src(key)
    const workspace = await s.workspace()
    await s.words(key, 'Spring', { workspace })
    await s.save(key, 'Shop', [await s.file(null, 'new.png')])
    expect(await s.src(key, null, { workspace })).toBe(old)
    const first = (await s.history(key)).versions.at(-1)
    const refused = await s.remove(key, first?.id)
    expect([refused.status, ((await refused.json()) as { message: string }).message]).toEqual([
      409,
      'Spring started from this version. Publish or discard it first.',
    ])
    expect(s.stored(old)).toBe(true)
    const there = await s.history(key, { workspace })
    expect(there.may.delete).toBe(false)
    expect((await s.remove(key, first?.id, { workspace })).status).toBe(400)
    // Restored there, Main stays as it is.
    await s.save(key, 'Shop', [await s.file(null, 'theirs.png')], { workspace })
    const theirs = await s.src(key, null, { workspace })
    const own = (await s.history(key, { workspace })).versions[0]
    expect(own?.files).toEqual([{ culture: null, src: theirs, name: 'theirs.png', kept: true }])
    await s.done(await s.restore(key, first?.id, {}, { workspace }))
    expect(await s.src(key, null, { workspace })).toBe(old)
    // A workspace keeps its current file alone.
    expect(s.stored(theirs)).toBe(false)
    const after = (await s.history(key, { workspace })).versions
    expect(after.find((v) => v.id === own?.id)?.files[0]?.kept).toBe(false)
    expect(await s.src(key)).not.toBe(old)
  })

  test('version clean-up takes the files of the versions it removes, and no other', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    await s.save(key, 'Store', [await s.file(null, 'third.png')])
    const { versions } = await s.history(key)
    const kept = versions.map((v) => v.id)
    const year = 365 * 86_400_000
    for (const [n, id] of kept.entries())
      await s.db.q
        .updateTable('content_version')
        .set({
          version_date: DbDate.toDb(new Date(Date.now() - year - n * 1000)) as never,
        })
        .where('id', '=', Number(id))
        .execute()
    await s.db.q
      .updateTable('content_version')
      .set({ prevent_cleanup: s.db.dialect.boolValue(true) as never })
      .where('id', '=', Number(kept[1]))
      .execute()
    // What a change recorded stays, to be compared and undone (story 592).
    expect((await s.h.server.jobs.runVersionCleanup(new Date())).versionsDeleted).toBe(0)
    expect(s.stored(old)).toBe(true)
    // Versions from before changes were recorded.
    await s.db.q.deleteFrom('content_transfer_change').where('node_key', '=', key).execute()
    const done = await s.h.server.jobs.runVersionCleanup(new Date())
    expect(done.versionsDeleted).toBe(1)
    expect([s.stored(old), s.stored(now), s.stored(await s.src(key))]).toEqual([false, true, true])
    expect((await s.history(key)).versions.map((v) => v.id)).toEqual([
      kept[0] as string,
      kept[1] as string,
    ])
  })

  test('files no version names go in batches, and what earlier versions keep is counted', async () => {
    const s = await site()
    const { key, old, now } = await replaced(s)
    const node = await new NodeRepository(s.db).byKey(key)
    const at = (src: string) => join(s.root, 'media', ...src.replace(/^\/media\//, '').split('/'))
    const stray = Array.from({ length: 450 }, (_, n) => `/media/stray${n}/a.png`)
    for (const src of stray) {
      mkdirSync(dirname(at(src)), { recursive: true })
      writeFileSync(at(src), 'x')
    }
    for (let n = 0; n < stray.length; n += 100)
      await s.db.q
        .insertInto('media_file')
        .values(stray.slice(n, n + 100).map((url) => ({ url, node_id: node?.id as number })))
        .execute()
    const files = new MediaFileStore(fileSystemMediaStore(join(s.root, 'media')))
    const size = readFileSync(at(old)).length
    expect(await mediaStorage(s.db, files)).toEqual({
      earlier: { files: 451, bytes: 450 + size },
    })
    expect(await removeUnneededMedia(s.db, files)).toBe(450)
    expect(stray.filter((src) => s.stored(src))).toEqual([])
    expect([s.stored(old), s.stored(now)]).toEqual([true, true])
    expect(await mediaStorage(s.db, files)).toEqual({ earlier: { files: 1, bytes: size } })
    expect(await removeUnneededMedia(s.db, files)).toBe(0)
  })
})
