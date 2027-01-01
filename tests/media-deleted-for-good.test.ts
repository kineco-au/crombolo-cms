/**
 * Story 943: media deleted for good is a change, whose undo brings it back with its files, which
 * are kept for a time where nobody is served them.
 */

import { afterEach, describe, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  ChangeRepository,
  DocumentRepository,
  NodeRepository,
  WorkspaceRepository,
  writingIn,
} from '@crombolo/data'
import {
  type CromboloConfig,
  clearDeletedMedia,
  deletedMedia,
  fileSystemMediaStore,
  MediaFileStore,
} from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { publishedAsMade } from './support/in-main.ts'
import {
  DE,
  EN,
  type MediaLanguageSite,
  mediaLanguageSite,
  picture,
  WORKSPACES,
} from './support/media-languages.ts'
import { countingQueries } from './support/query-count.ts'
import { undone as published } from './support/undone.ts'

setDefaultTimeout(60_000)
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const DAY = 86_400_000
const GONE = 'Not back, as its file was deleted for good: "Front".'
const HISTORY = `${BACKOFFICE}/crombolo/api/media-history`

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

interface Listed {
  id: string
  madeBy: string | null
  closedAt: string | null
}

const SHELF = `import { mediaType } from '@crombolo/crombolo/schema'
import { brochure } from './brochure.type.ts'

export const shelf = mediaType({
  name: 'Shelf',
  allowAtRoot: true,
  get allowChildren() {
    return [shelf, brochure]
  },
  properties: {},
})
`

async function site(varies = false, config: Partial<CromboloConfig> = {}) {
  const s = await mediaLanguageSite({
    type: { varies },
    config,
    files: { 'components/media-types/shelf.type.ts': SHELF },
  })
  open.push(s)
  const shelf = async (name: string, parent?: string) =>
    s.create(name, [], { type: await s.typeKey('shelf', 'media'), ...(parent ? { parent } : {}) })
  const changes = async () => (await s.h.json<{ items: Listed[] }>(CHANGES)).items
  /** The change an act makes, apart from what the site's own types and items were made in. */
  const change = async (act: () => Promise<Response>) => {
    for (const { closedAt, madeBy } of await changes())
      if (!closedAt && madeBy) await new ChangeRepository(s.db).closeOpen(madeBy)
    const before = new Set((await changes()).map(({ id }) => id))
    await s.done(await act())
    const made = (await changes()).filter(({ id }) => !before.has(id))
    expect(made).toHaveLength(1)
    return made[0]?.id as string
  }
  const bin = async (key: string) =>
    s.done(await s.h.put(`${V1}/media/${key}/move-to-recycle-bin`, {}))
  const undo = (id: string, body: object = {}) => s.h.post(`${CHANGES}/${id}/revert`, body)
  /** Undone, and published where that is a change to publish. */
  const undone = (id: string) => published(s.h, id)
  const says = async (id: string) =>
    (await s.h.json(`${CHANGES}/${id}/revert`)) as { says: string[]; left: string[] }
  const node = (key: string) => new NodeRepository(s.db).byKey(key)
  const versions = async (key: string) =>
    (
      (await s.h.json(`${HISTORY}/${key}/history`)) as {
        versions: Array<{ id: string; before: { date: string } | null }>
      }
    ).versions.map(({ id: _, before, ...rest }) => ({ ...rest, before: before?.date }))
  const parentKey = async (key: string) => {
    const parent = await new NodeRepository(s.db).byId((await node(key))?.parentId ?? 0)
    return parent && parent.id > 0 ? parent.key : null
  }
  /** Nothing the store or the site has at an address. */
  const away = async (src: string) => {
    expect(s.stored(src)).toBe(false)
    expect(await s.served(src)).toBe(404)
    expect((await s.h.call(src)).status).toBe(404)
  }
  /** What the hourly job does, `days` from now. */
  const later = (days: number) => {
    const files = new MediaFileStore(s.h.server.config.mediaDir)
    const kept = deletedMedia(s.db, files, s.h.server.config.deletedMediaDays)
    return clearDeletedMedia({ ...kept, finish: async () => {} }, new Date(Date.now() + days * DAY))
  }
  return {
    ...s,
    later,
    shelf,
    changes,
    change,
    bin,
    undo,
    undone,
    says,
    node,
    versions,
    parentKey,
    away,
  }
}

/** A media store on disk whose next copy to `at` stops partway, as with a server that is stopped. */
function stopping(dir: string, at: 'kept' | 'served') {
  const store = fileSystemMediaStore(dir)
  let stops = true
  return {
    ...store,
    async put(key: string, body: Uint8Array | Blob, options?: { contentType?: string }) {
      if (!stops || key.startsWith('.deleted/') !== (at === 'kept'))
        return store.put(key, body, options)
      stops = false
      const bytes = body instanceof Blob ? await body.bytes() : body
      await store.put(key, bytes.slice(0, 5), options)
      throw new Error('stopped')
    },
  }
}

describe(`a file copied when the server stopped (${dialectUnderTest}, story 943)`, () => {
  const src = '/media/ab12cd34/front.bin'
  const whole = 'the whole of the file'
  async function stopped(at: 'kept' | 'served') {
    const s = await site()
    const dir = s.h.server.config.mediaDir
    const files = new MediaFileStore(dir)
    await files.store.put('ab12cd34/front.bin', new TextEncoder().encode(whole))
    const broken = deletedMedia(s.db, new MediaFileStore(stopping(dir, at)), 30)
    const media = deletedMedia(s.db, files, 30)
    const read = async () => {
      const file = await files.open(src)
      return file && new TextDecoder().decode(await file.bytes())
    }
    return { broken, media, read }
  }

  test('away: the rest is copied the next time, and it comes back whole', async () => {
    const { broken, media, read } = await stopped('kept')
    await expect(broken.hold([src])).rejects.toThrow('stopped')
    await media.hold([src])
    expect(await read()).toBeUndefined()
    await media.bringBack([src])
    expect(await read()).toBe(whole)
  })

  test('away, then undone: the file still there is left whole, and is kept whole after', async () => {
    const { broken, media, read } = await stopped('kept')
    await expect(broken.hold([src])).rejects.toThrow('stopped')
    await media.bringBack([src])
    expect(await read()).toBe(whole)
    await media.putAway([src])
    expect(await read()).toBeUndefined()
    await media.bringBack([src])
    expect(await read()).toBe(whole)
  })

  test('back: the rest is copied the next time', async () => {
    const { broken, media, read } = await stopped('served')
    await media.hold([src])
    await expect(broken.bringBack([src])).rejects.toThrow('stopped')
    await media.bringBack([src])
    expect(await read()).toBe(whole)
  })

  test('back, then taken away again: what is kept stays whole', async () => {
    const { broken, media, read } = await stopped('served')
    await media.hold([src])
    await expect(broken.bringBack([src])).rejects.toThrow('stopped')
    await media.hold([src])
    expect(await read()).toBeUndefined()
    await media.bringBack([src])
    expect(await read()).toBe(whole)
  })
})

describe(`media deleted for good (${dialectUnderTest}, story 943)`, () => {
  test('many files are kept, and those not there forgotten, a batch at a time', async () => {
    const s = await site()
    const files = new MediaFileStore(s.h.server.config.mediaDir)
    const media = deletedMedia(s.db, files, 30)
    const srcs = Array.from({ length: 60 }, (_, n) => `/media/many${n}/front.bin`)
    const there = srcs.filter((_, n) => n % 2 === 0)
    for (const src of there)
      await files.store.put(src.replace('/media/', ''), new TextEncoder().encode(src))
    const { count } = await countingQueries(s.db, () => media.hold(srcs))
    expect(count.reads + count.writes).toBeLessThan(srcs.length / 3)
    expect(await media.kept()).toBe(there.length)
    for (const src of srcs) expect(await files.holds(src)).toBe(false)
    await media.bringBack(srcs)
    for (const src of srcs) expect(await files.holds(src)).toBe(there.includes(src))
  })

  test('one item: its undo brings back its files, versions and names, where it was', async () => {
    const s = await site(true)
    const folder = await s.shelf('Shop')
    const names = { [EN]: 'Front', [DE]: 'Fassade' }
    const key = await s.create(
      names,
      [await s.file(EN, 'old.png', { body: picture(20, 10) }), await s.file(DE, 'alt.png')],
      { parent: folder },
    )
    const first = [await s.src(key, EN), await s.src(key, DE)]
    await s.save(key, names, [
      await s.file(EN, 'new.png', { body: picture(30, 12) }),
      ...s.text('altText', { [EN]: 'The front', [DE]: 'Die Fassade' }),
    ])
    const files = [await s.src(key, EN), ...first]
    const [held, history] = [await s.held(key), await s.versions(key)]
    expect(history).toHaveLength(2)

    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    expect(await s.node(key)).toBeUndefined()
    for (const src of files) await s.away(src)

    await s.undone(change)
    expect(await s.held(key)).toEqual(held)
    expect(await s.parentKey(key)).toBe(folder)
    // The newest is the publish's own; those before it are as they were.
    const back = await s.versions(key)
    expect(back).toHaveLength(history.length)
    // The first is of the change that made it again.
    const apart = (all: object[]) => all.slice(1).map((one) => ({ ...one, change: undefined }))
    expect(apart(back)).toEqual(apart(history))
    for (const src of files) expect(s.stored(src)).toBe(true)
    expect(await s.served(files[0] as string)).toBe(200)
    expect(await s.served(files[1] as string)).toBe(404)
  })

  test.each(['where it was', 'in the recycle bin'])(
    'its files are asked for and put back with no transaction open, %s (story 1314)',
    async (where) => {
      const s = await site()
      const key = await s.create('Front', [await s.file(null, 'front.png')])
      const src = await s.src(key)
      const bin = where === 'in the recycle bin'
      // Moved there in no change, as media was until 0.118.0.
      if (bin) await new DocumentRepository(s.db, { kind: 'media' }).moveToRecycleBin(key)
      const id = await s.change(() => s.h.del(`${V1}/${bin ? 'recycle-bin/' : ''}media/${key}`))
      await s.away(src)
      const open = { bringBack: [] as boolean[], holds: [] as boolean[] }
      const spies = (['bringBack', 'holds'] as const).map((name) => {
        const was = MediaFileStore.prototype[name] as (...asked: unknown[]) => Promise<boolean>
        return spyOn(MediaFileStore.prototype, name).mockImplementation(function (
          this: MediaFileStore,
          ...asked: unknown[]
        ) {
          open[name].push(writingIn(s.db) !== undefined)
          return was.apply(this, asked)
        })
      })
      try {
        await s.undone(id)
      } finally {
        for (const spy of spies) spy.mockRestore()
      }
      for (const asked of Object.values(open)) expect([...new Set(asked)]).toEqual([false])
      expect((await s.node(key))?.trashed).toBe(bin)
      expect(s.stored(src)).toBe(true)
    },
  )

  test('a folder: all below it comes back, with who may see it', async () => {
    const s = await site()
    const folder = await s.shelf('Shop')
    const inner = await s.shelf('Inner', folder)
    const key = await s.create('Front', [await s.file(null, 'front.png')], { parent: inner })
    const access = `${BACKOFFICE}/crombolo/api/media-access/${inner}`
    await s.done(
      await s.h.put(access, {
        rule: {
          publicRead: false,
          groups: [],
          members: [],
          newRead: null,
          newWrite: null,
          memberTypes: [],
          memberMaxBytes: null,
        },
      }),
    )
    const rule = ((await s.h.json(access)) as { rule: unknown }).rule
    const src = await s.src(key)
    expect(await s.served(src)).toBe(404)
    const change = await s.change(() => s.h.del(`${V1}/media/${folder}`))
    await s.away(src)
    await s.undone(change)
    expect([await s.parentKey(key), await s.parentKey(inner)]).toEqual([inner, folder])
    expect([s.stored(src), await s.served(src)]).toEqual([true, 404])
    expect(((await s.h.json(access)) as { rule: unknown }).rule).toEqual(rule)
  })

  test('from the recycle bin: it is back in the bin, by itself or emptied as one change', async () => {
    const s = await site()
    const folder = await s.shelf('Shop')
    const inside = await s.create('Inside', [await s.file(null, 'inside.png')], { parent: folder })
    const alone = await s.create('Alone', [await s.file(null, 'alone.png')])
    const files = [await s.src(inside), await s.src(alone)]
    // Moved there in no change, as media was until 0.118.0.
    const media = new DocumentRepository(s.db, { kind: 'media' })
    for (const key of [folder, alone]) await media.moveToRecycleBin(key)
    const one = await s.change(() => s.h.del(`${V1}/recycle-bin/media/${alone}`))
    await s.away(files[1] as string)
    await s.undone(one)
    expect((await s.node(alone))?.trashed).toBe(true)

    const all = await s.change(() => s.h.del(`${V1}/recycle-bin/media`))
    for (const src of files) await s.away(src)
    await s.undone(all)
    for (const key of [folder, inside, alone]) expect((await s.node(key))?.trashed).toBe(true)
    expect(await s.parentKey(inside)).toBe(folder)
    for (const src of files) expect(s.stored(src)).toBe(true)
    await s.done(await s.h.put(`${V1}/recycle-bin/media/${alone}/restore`, { target: null }))
    expect(await s.served(files[1] as string)).toBe(200)
  })

  test('undone in a workspace: it is there, and in Main once published', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const src = await s.src(key)
    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    const made = await (await s.done(await s.undo(change, { inWorkspace: true }))).json()
    const workspace = (made as { undoWorkspace: { key: string } }).undoWorkspace.key
    expect(await s.src(key, null, { workspace })).toBe(src)
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, {}))
    expect(await s.served(src)).toBe(200)
  })

  test('deleted by a publish: its file is kept the same way, and comes back', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const src = await s.src(key)
    const workspace = await s.workspace()
    await s.done(await s.send('DELETE', `${V1}/media/${key}`, undefined, { workspace }))
    const change = await s.change(() =>
      s.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: ['page-deleted'] }),
    )
    await s.away(src)
    await s.undone(change)
    expect(await s.served(src)).toBe(200)
  })

  test('one whose file has gone says so before anything is done', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    rmSync(join(s.root, 'media', '.deleted'), { recursive: true })
    expect((await s.says(change)).says).toContain(GONE)
    const refused = await s.undo(change)
    expect([refused.status, ((await refused.json()) as { message: string }).message]).toEqual([
      409,
      GONE,
    ])
  })

  test('one changed in its undo has that as its newest version, over all those it had', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'old.png')])
    await s.save(key, 'Front', [await s.file(null, 'new.png')])
    const history = await s.versions(key)
    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    const made = (await (await s.done(await s.undo(change))).json()) as {
      change: { key: string }
      left: string[]
    }
    expect(made.left).toEqual([])
    const { id } = (await new WorkspaceRepository(s.db).byKey(made.change.key)) as { id: number }
    await new DocumentRepository(s.db, {
      kind: 'media',
      nodeState: s.h.server.schema.nodeState,
    })
      .inWorkspace(id)
      .rename(key, [{ culture: null, name: 'Side' }])
    await publishedAsMade(s.h, made.change.key)
    expect((await s.node(key))?.text).toBe('Side')
    const back = await s.versions(key)
    expect(back).toHaveLength(history.length)
    // The first is of the change that made it again.
    const apart = (all: object[]) => all.slice(1).map((one) => ({ ...one, change: undefined }))
    expect(apart(back)).toEqual(apart(history))
  })

  test('files go once their time is up, and those an undo brought back do not', async () => {
    const s = await site()
    const [front, other] = [
      await s.create('Front', [await s.file(null, 'front.png')]),
      await s.create('Other', [await s.file(null, 'other.png')]),
    ]
    const back = await s.src(other)
    const change = await s.change(() => s.h.del(`${V1}/media/${front}`))
    const undone = await s.change(() => s.h.del(`${V1}/media/${other}`))
    await s.undone(undone)
    expect(await s.later(29)).toBe(0)
    expect((await s.says(change)).says).not.toContain(GONE)
    expect(await s.later(31)).toBe(2)
    expect((await s.says(change)).says).toContain(GONE)
    expect(await s.served(back)).toBe(200)
  })

  test('a file an undo put back and never finished is taken away again', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const src = await s.src(key)
    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    const files = new MediaFileStore(s.h.server.config.mediaDir)
    await deletedMedia(s.db, files, 30).bringBack([src])
    expect(s.stored(src)).toBe(true)
    await s.later(1)
    await s.away(src)
    await s.undone(change)
    expect(await s.served(src)).toBe(200)
  })

  test('kept for no days, they go at once', async () => {
    const s = await site(false, { deletedMediaDays: 0 })
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    expect(existsSync(join(s.root, 'media', '.deleted'))).toBe(false)
    expect((await s.says(change)).says).toContain(GONE)
  })

  test('files publishes left before 0.117.0 are kept from the upgrade on, those in use are not', async () => {
    const s = await site()
    const [front, other] = [
      await s.create('Front', [await s.file(null, 'front.png')]),
      await s.create('Other', [await s.file(null, 'other.png')]),
    ]
    const files = [await s.src(front), await s.src(other)] as const
    const was = files.map((src) => readFileSync(join(s.root, src)))
    const change = await s.change(() => s.h.del(`${V1}/media/${front}`))
    await s.undone(await s.change(() => s.h.del(`${V1}/media/${other}`)))
    // As such a release leaves it: the file where it was, and nothing said of it.
    await s.db.q.deleteFrom('key_value').where('key', 'like', 'Crombolo.MediaFile%').execute()
    rmSync(join(s.root, 'media', '.deleted'), { recursive: true })
    mkdirSync(dirname(join(s.root, files[0])), { recursive: true })
    writeFileSync(join(s.root, files[0]), was[0] as Uint8Array)
    expect(await s.later(0)).toBe(0)
    await s.away(files[0])
    expect(await s.served(files[1])).toBe(200)
    await s.undone(change)
    expect(await s.served(files[0])).toBe(200)
  })
})
