/** Story 961: emptying the media bin deletes only what is in it when it gets there. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createMediaOperations,
  MEDIA_JOBS,
  type MediaOperations,
  mediaJobHandlers,
  systemActor,
} from '@crombolo/content'
import { type Db, NodeRepository } from '@crombolo/data'
import { emptyBin } from '@crombolo/server/content-commands'
import { createMediaEventSink } from '../packages/server/src/content-events.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer } from './support/harness.ts'
import { mediaMaker } from './support/media-commands.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const actor = systemActor('editor')
let h: Harness
let root: string
let make: ReturnType<typeof mediaMaker>

const fileOf = (src: string) => join(root, src)

/** `db`, with `then` run once as the lock on media is next asked for. */
function beforeLock(db: Db, then: () => Promise<unknown>): Db {
  let done = false
  const locks = new Proxy(db.locks, {
    get: (target, name) =>
      name === 'withLock'
        ? async (id: never, fn: () => Promise<unknown>) => {
            if (!done) {
              done = true
              await then()
            }
            return target.withLock(id, fn)
          }
        : Reflect.get(target, name).bind(target),
  })
  return new Proxy(db, {
    get: (target, name) => {
      if (name === 'locks') return locks
      const value = Reflect.get(target, name)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

const operationsOn = (
  db: Db = h.server.db,
  remove: (path: string) => Promise<void> = async (path) => rmSync(fileOf(path), { force: true }),
  emptyBinChunk?: number,
) =>
  createMediaOperations({
    db,
    repository: { nodeState: h.server.schema.nodeState },
    events: createMediaEventSink({}),
    files: { remove },
    emptyBinChunk,
  })

const restore = async (key: string, to?: string | null) =>
  expect(await operationsOn().restore(actor, key, to)).toEqual({ ok: true })
const bin = async (...keys: string[]) =>
  expect((await operationsOn().trashMany(actor, keys)).ok).toBe(true)
const node = (key: string) => new NodeRepository(h.server.db).byKey(key)

/** As the job empties a large bin, `then` run after the first part. */
const emptiedByJob = (operations: MediaOperations, then?: () => Promise<unknown>) => {
  let done = false
  return operations.emptyBin(actor, {
    inline: true,
    progress: async () => {
      if (!done) await then?.()
      done = true
    },
  })
}

const stays = async (item: { key: string; src: string }, parent: string | null) => {
  const now = await node(item.key)
  expect(now?.trashed).toBe(false)
  const above = parent ? (await node(parent))?.id : -1
  expect(now?.parentId).toBe(above)
  expect(existsSync(fileOf(item.src))).toBe(true)
}
const gone = async (item: { key: string; src: string }) => {
  expect(await node(item.key)).toBeUndefined()
  expect(existsSync(fileOf(item.src))).toBe(false)
}

/** A folder, which the bin has first, and the file in it. */
const firstToGo = async () => {
  const aside = await make.folder('Aside')
  return [aside, await make.file('First', aside)] as const
}

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'media-bin-restored-'))
  mkdirSync(join(root, 'schema'), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
  h = await signedInServer({
    config: { schemaDir: join(root, 'schema'), mediaDir: join(root, 'media') },
  })
  make = mediaMaker(h)
}, 120_000)

beforeEach(async () => {
  await emptiedByJob(operationsOn())
})

afterAll(async () => {
  await h?.db.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

/** Everything emptying a bin is started by, `then` run once it has read what is in it. */
const WAYS: Array<[string, (then: () => Promise<unknown>) => Promise<unknown>]> = [
  ['a part at a time', (then) => emptiedByJob(operationsOn(), then)],
  [
    'a part at a time, as a part is chosen',
    (then) => emptiedByJob(operationsOn(beforeLock(h.server.db, then))),
  ],
  ['at once', (then) => operationsOn(beforeLock(h.server.db, then)).emptyBin(actor)],
]

for (const [way, empty] of WAYS)
  describe(`the media bin emptied ${way} (${dialectUnderTest}, story 961)`, () => {
    test('an item restored meanwhile stays, with its file, and the rest goes', async () => {
      const [aside, first] = await firstToGo()
      const [kept, last] = [await make.file('Kept'), await make.file('Last')]
      await bin(aside, kept.key, last.key)
      await empty(() => restore(kept.key))
      await stays(kept, null)
      await gone(first)
      await gone(last)
    })

    test('a folder restored meanwhile stays, with all below it', async () => {
      const [aside, first] = await firstToGo()
      const folder = await make.folder('Folder')
      const inner = await make.folder('Inner', folder)
      const child = await make.file('Child', folder)
      const deep = await make.file('Deep', inner)
      await bin(aside, folder)
      await empty(() => restore(folder))
      await stays(child, folder)
      await stays(deep, inner)
      await gone(first)
    })

    test('one restored out of a binned folder stays, and the folder goes', async () => {
      const [aside, first] = await firstToGo()
      const folder = await make.folder('Folder')
      const child = await make.file('Child', folder)
      const other = await make.file('Other', folder)
      await bin(aside, folder)
      await empty(() => restore(child.key, null))
      await stays(child, null)
      await gone(first)
      await gone(other)
      expect(await node(folder)).toBeUndefined()
    })
  })

test(`a folder too large for one part, restored between two, stays with what is left (${dialectUnderTest}, story 961)`, async () => {
  const folder = await make.folder('Folder')
  const files = [await make.file('One', folder), await make.file('Two', folder)] as const
  await bin(folder)
  await emptiedByJob(operationsOn(h.server.db, undefined, 1), () => restore(folder))
  await gone(files[0])
  await stays(files[1], folder)
  expect((await node(folder))?.trashed).toBe(false)
})

describe(`one item deleted from the media bin (${dialectUnderTest}, story 961)`, () => {
  test('restored as it is deleted, it stays', async () => {
    const kept = await make.file('Kept')
    await bin(kept.key)
    const operations = operationsOn(beforeLock(h.server.db, () => restore(kept.key)))
    const answer = await operations.delete(actor, kept.key, { fromBin: true })
    expect(answer).toMatchObject({ ok: false, reason: 'The media item is not in the recycle bin' })
    await stays(kept, null)
  })

  test('crombolo recycle-bin empty passes over one restored since it was listed', async () => {
    const [kept, other, late] = [
      await make.file('Kept'),
      await make.file('Other'),
      await make.file('Late'),
    ]
    await bin(kept.key, other.key, late.key)
    await restore(kept.key)
    const site = {
      db: h.server.db,
      media: async () => operationsOn(beforeLock(h.server.db, () => restore(late.key))),
    }
    const asked = { withSite: (run: (s: unknown) => unknown) => run(site), actor: () => actor }
    const items = [kept, late, other].map(({ key }) => ({ key, kind: 'media' as const }))
    expect(await emptyBin(asked as never, { items })).toEqual({ deleted: [other.key] })
    await stays(kept, null)
    await stays(late, null)
    await gone(other)
  })
})

describe(`a job stopped before the files it deleted were (${dialectUnderTest}, story 961)`, () => {
  /** Runs a job on a server that stops as it comes to delete its first file. */
  const stopped = async (name: string, payload: Record<string, unknown>) => {
    let arrive = () => {}
    const arrived = new Promise<void>((resolve) => {
      arrive = resolve
    })
    const operations = operationsOn(h.server.db, () => {
      arrive()
      return new Promise<void>(() => {})
    })
    run(operations, name, payload).catch(() => {})
    await arrived
  }
  const run = (operations: MediaOperations, name: string, payload: Record<string, unknown>) =>
    (mediaJobHandlers(operations).get(name) as (p: never, c: never) => Promise<void>)(
      { ...payload, by: { name: 'editor', userKey: null } } as never,
      { job: { progress: async () => {} } } as never,
    )

  test('emptying the bin: they are deleted when it goes on', async () => {
    const [one, two] = [await make.file('One'), await make.file('Two')]
    await bin(one.key, two.key)
    await stopped(MEDIA_JOBS.emptyBin, {})
    await run(operationsOn(), MEDIA_JOBS.emptyBin, {})
    await gone(one)
    await gone(two)
  })

  test('deleting a folder: they are deleted when it goes on, and it is done', async () => {
    const folder = await make.folder('Folder')
    const child = await make.file('Child', folder)
    await bin(folder)
    await stopped(MEDIA_JOBS.delete, { key: folder, fromBin: true })
    await run(operationsOn(), MEDIA_JOBS.delete, { key: folder, fromBin: true })
    await gone(child)
  })
})
