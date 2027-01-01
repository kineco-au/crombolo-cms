/**
 * Story 960: the media files a published change brings are all live in the end, whatever else runs
 * and wherever its server stops.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { connect, Locks, WorkspaceRepository } from '@crombolo/data'
import { createDiagnosticsPort, encodePng } from '@crombolo/server'
import { fileSystemMediaStore } from '../packages/server/src/media-store.ts'
import {
  holdStaged,
  stagedKey,
  stagedKeys,
  sweepStaged,
} from '../packages/server/src/staged-media.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { make, releaseCall } from './support/releases.ts'
import { meanwhile, stoppedAt } from './support/stopped-at.ts'
import { another, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const FILES = ['aa000001/one.png', 'aa000001/two.png', 'aa000001/three.png']

/** "Sale", with a page changed and three files held for it, one of them in place of a live one. */
async function ready(type = 'note') {
  const s = await site({ sqliteFile: 'site.sqlite' })
  const store = fileSystemMediaStore(join(s.root, 'media'))
  const memo = await s.page(type, 'Memo')
  const news = await s.page('note', 'News')
  const key = await s.workspace('Sale', [[memo, 'Memo new']])
  const bytes = (text: string) => new TextEncoder().encode(text)
  await store.put(FILES[2] as string, bytes('three before'))
  for (const file of FILES) await holdStaged(store, key, file, bytes(`${file} new`))
  const live = async () => {
    const out: Array<string | undefined> = []
    for (const file of FILES) {
      const found = await store.get(file)
      out.push(found && Buffer.from(await found.bytes()).toString())
    }
    return out
  }
  return { s, store, memo, news, key, live, file: join(s.root, 'site.sqlite') }
}
type Ready = Awaited<ReturnType<typeof ready>>

const ALL = FILES.map((file) => `${file} new`)
const NONE = [undefined, undefined, 'three before']

/** An image in Main, by its file's key. */
async function image({ admin, call, ok }: Site) {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', id)
  const data = new Uint8Array(16).fill(200)
  const png = encodePng({ width: 2, height: 2, data }) as Uint8Array<ArrayBuffer>
  form.set('File', new File([png], 'photo.png'))
  await ok(await admin.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
  const made = await ok(
    await call(admin, 'POST', `${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: null,
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
        },
      ],
      variants: [{ culture: null, segment: null, name: 'Photo' }],
    }),
    201,
  )
  const media = await admin.json<{ values: Array<{ value: { src?: string } }> }>(
    `${V1}/media/${made.headers.get('umb-generated-resource')}`,
  )
  return media.values.find((v) => v.value?.src)?.value.src?.replace('/media/', '') as string
}

const elsewhere = (all: Ready) => another(all.s.root, all.file)

/** Another workspace opened, changed and published by a server. */
async function publishAnother(all: Ready, by: Harness) {
  const { s, news } = all
  const made = await s.ok(await s.call(by, 'POST', WORKSPACES, { name: 'Other' }), 201)
  const { key } = (await made.json()) as { key: string }
  await s.ok(await s.edit(news, 'News new', key, by))
  await s.ok(await s.merge(by, key))
}

describe(`a published change's media files (${dialectUnderTest}, story 960)`, () => {
  test('another publish while they are put live takes none of them', async () => {
    const all = await ready()
    const beside = await elsewhere(all)
    const answer = await meanwhile(
      'publish:media-file-live',
      () => publishAnother(all, beside),
      () => all.s.merge(all.s.people.editor, all.key),
    )
    await all.s.ok(answer)
    expect(await all.live()).toEqual(ALL)
    expect(await stagedKeys(all.store, all.key)).toEqual([])
  }, 90_000)

  for (const [point, nth] of [
    ['publish:committed', 1],
    ['publish:media-file-live', 1],
    ['publish:media-file-live', 3],
  ] as const)
    test(`a server stopped at ${point}, time ${nth}: they are live once another starts`, async () => {
      const all = await ready()
      await stoppedAt(point, () => all.s.merge(all.s.people.editor, all.key), nth)
      if (point === 'publish:committed') expect(await all.live()).toEqual(NONE)
      await elsewhere(all)
      expect(await all.live()).toEqual(ALL)
      expect(await stagedKeys(all.store, all.key)).toEqual([])
    }, 90_000)

  test('a server that runs already puts them live, and a publish there first loses none', async () => {
    const all = await ready()
    const beside = await elsewhere(all)
    await stoppedAt('publish:committed', () => all.s.merge(all.s.people.editor, all.key))
    await publishAnother(all, beside)
    await beside.server.runScheduledWorkspaces()
    expect(await all.live()).toEqual(ALL)
  }, 90_000)

  test('scheduled', async () => {
    const all = await ready()
    const { s, key } = all
    const at = new Date(Date.now() + 3 * 3_600_000)
    await s.ok(await s.merge(s.people.editor, key, { at: at.toISOString() }))
    const due = new Date(at.getTime() + 1000)
    await stoppedAt('publish:committed', () => s.admin.server.runScheduledWorkspaces(due))
    await elsewhere(all)
    expect(await all.live()).toEqual(ALL)
  }, 90_000)

  test('approved', async () => {
    const all = await ready('policy')
    const { s, key } = all
    await s.send(key)
    await stoppedAt('publish:committed', () => s.approve(s.people.legal, key))
    await elsewhere(all)
    expect(await all.live()).toEqual(ALL)
  }, 90_000)

  test('in a release', async () => {
    const all = await ready()
    const { s, key, news } = all
    const second = await s.workspace('Spring', [[news, 'News new']])
    const release = await make(s, s.people.editor, 'January', [key, second])
    await stoppedAt('publish:committed', () =>
      releaseCall(s, s.people.editor, 'POST', `${release.key}/publish`, {}),
    )
    await elsewhere(all)
    expect(await all.live()).toEqual(ALL)
  }, 90_000)

  test('one that can’t be found is an error in the health check until its item has a file', async () => {
    const all = await ready()
    const media = async () => {
      const port = createDiagnosticsPort({
        config: all.s.admin.server.config,
        db: all.s.db,
        media: all.store,
      })
      const found = await port.run('Media')
      return (found ?? []).flatMap((c) => c.results ?? []).filter((r) => r?.resultType === 'Error')
    }
    const lost = await image(all.s)
    await holdStaged(all.store, all.key, lost, new TextEncoder().encode('new'))
    await all.s.ok(
      await meanwhile(
        'publish:committed',
        () => all.store.delete(stagedKey(all.key, lost)),
        () => all.s.merge(all.s.people.editor, all.key),
      ),
    )
    expect(await all.live()).toEqual(ALL)
    const [said, ...more] = await media()
    expect(more).toEqual([])
    expect(said?.message).toContain(lost)
    expect(said?.message).toContain('Sale')
    await all.store.put(lost, new TextEncoder().encode('found'))
    expect(await media()).toEqual([])
  }, 90_000)

  test('those of a discarded workspace go', async () => {
    const all = await ready()
    const { s, key } = all
    expect((await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`)).status).toBeLessThan(
      300,
    )
    await publishAnother(all, s.admin)
    expect(await stagedKeys(all.store, key)).toEqual([])
    expect(await all.live()).toEqual(NONE)
  }, 90_000)

  test('another server takes none that a staging not yet committed holds', async () => {
    const all = await ready()
    const { s, store } = all
    // The other server holds none of the locks this one does.
    const outside = AsyncLocalStorage.snapshot()
    const beside = await connect(
      dialectUnderTest === 'postgres'
        ? { dialect: 'postgres', lockTimeoutMs: 300 }
        : { dialect: 'sqlite', file: all.file, lockTimeoutMs: 300 },
    )
    try {
      const ownerKey = await s.keyOf(s.people.editor)
      const opened = await s.db.locks.withLock(Locks.MediaTree, async () => {
        // As a staging does: its files are held before its transaction (story 1314).
        const key = crypto.randomUUID()
        await holdStaged(store, key, 'bb000001/new.png', new TextEncoder().encode('new'))
        return s.db.transaction(async (tx) => {
          const made = await new WorkspaceRepository(tx).open({
            name: 'Staged again',
            ownerKey,
            key,
          })
          await outside(() => sweepStaged(beside, store))
          return made
        })
      })
      expect(await stagedKeys(store, opened.key)).toEqual(['bb000001/new.png'])
    } finally {
      await beside.close()
    }
  }, 90_000)
})
