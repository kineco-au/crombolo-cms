/**
 * Story 1290: work that puts files in place once its content is in does so only while it has its
 * lock, and says what became of it. Two publishes of one page are never both let through.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport } from '@crombolo/cli'
import { atStopPoints } from '@crombolo/core'
import { connect, type Db, Locks, WorkspaceRepository } from '@crombolo/data'
import { exportSite } from '@crombolo/server'
import {
  afterFailure,
  finishImports,
  importsToFinish,
} from '../packages/server/src/import-finish.ts'
import { fileSystemMediaStore } from '../packages/server/src/media-store.ts'
import { finishReverts, revertImport } from '../packages/server/src/revert-import.ts'
import { revertsToFinish } from '../packages/server/src/revert-progress.ts'
import { holdStaged, noteToPutLive, putHeldFilesLive } from '../packages/server/src/staged-media.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { closeLock } from './support/lost-lock.ts'
import { photo } from './support/photo.ts'
import { meanwhile } from './support/stopped-at.ts'
import { another, closeSites, site } from './support/waiting-workspaces.ts'

const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
  await closeSites()
})
const onPostgres = test.skipIf(dialectUnderTest !== 'postgres')
const TEMPLATE = 'components/content-types/contentPage.tsx'
const PART = 'components/parts/brought.tsx'

describe(`files put in place by work whose lock was lost (${dialectUnderTest}, story 1290)`, () => {
  /** A site whose template and a part of it changed since it was exported. */
  const ready = async () => {
    const { h, root, close } = await contentSite(
      {},
      { [PART]: 'export default () => <p>Theirs</p>\n' },
    )
    closing.push(close)
    const file = join(root, TEMPLATE)
    const image = join(h.server.config.mediaDir, await photo(h))
    const folder = mkdtempSync(join(process.cwd(), 'output', 'lost-'))
    closing.push(() => rmSync(folder, { recursive: true, force: true }))
    const bundle = join(folder, 'site.tgz')
    const theirs = readFileSync(file, 'utf8')
    await exportSite(h.server.db, h.server.config, { out: bundle })
    // The bundle brings it, and the site hasn't got it.
    rmSync(image)
    const ours = 'export default () => <main>Ours</main>\n'
    writeFileSync(file, ours)
    const part = join(root, PART)
    const brought = readFileSync(part, 'utf8')
    writeFileSync(part, ours)
    const other = await connect()
    closing.push(() => other.close())
    /** The lock goes, and another server has it, and writes the template unless told not to. */
    const lost = async (writes = true) => {
      expect(await closeLock(other, Locks.Schema)).toBe(1)
      await other.locks.withLock(Locks.Schema, async () => {
        if (writes) writeFileSync(file, 'another server’s')
      })
    }
    return {
      db: h.server.db as Db,
      config: h.server.config,
      image: () => existsSync(image),
      other,
      text: () => (existsSync(file) ? readFileSync(file, 'utf8') : undefined),
      partIn: () => readFileSync(part, 'utf8') === brought,
      ...{ theirs, ours, lost },
      brings: () =>
        contentImport(h.server.config, { bundle, replace: 'replace', backupTaken: true }),
    }
  }

  onPostgres(
    'an import whose content is in takes the lock again, puts them in and is done, but for one changed meanwhile',
    async () => {
      const { db, text, partIn, image, lost, brings } = await ready()
      const done = await meanwhile('import:committed', () => lost(), brings)
      expect(done.runId).toBeString()
      expect([text(), partIn(), image()]).toEqual(['another server’s', true, true])
      expect(done.problems.join()).toContain(TEMPLATE)
      expect(await importsToFinish(db)).toEqual([])
    },
    60_000,
  )

  onPostgres(
    'an import that can’t have it again puts none, says its content is in, and keeps all a finish needs',
    async () => {
      const { db, config, text, partIn, image, other, lost, brings } = await ready()
      const waits = Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
      closing.push(() => {
        if (waits === undefined) delete Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS
        else Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = waits
      })
      Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS = '1'
      const over = Promise.withResolvers<void>()
      let holding: Promise<void> | undefined
      const kept = async () => {
        await lost()
        holding = other.locks.withLock(Locks.Schema, () => over.promise)
        // It has the lock before the import asks for it again.
        await Bun.sleep(300)
      }
      await expect(meanwhile('import:committed', kept, brings)).rejects.toThrow(
        /^Import \S+ was cut short: its content is in, but some files are still missing\. Keep the folder \.crombolo\/transfer\/\S+: a server started with it will finish the import\.$/,
      )
      over.resolve()
      await holding
      expect([text(), partIn(), image()]).toEqual(['another server’s', false, true])
      expect(await importsToFinish(db)).toHaveLength(1)
      expect(await finishImports(db, config)).toHaveLength(1)
      expect([text(), partIn(), image()]).toEqual(['another server’s', true, true])
      expect(await importsToFinish(db)).toEqual([])
    },
    60_000,
  )

  test('an import that fails where the database can’t be asked takes nothing back', async () => {
    const { config } = await ready()
    const error = new Error('gone')
    const gone = {
      q: {
        selectFrom: () => {
          throw error
        },
      },
    } as unknown as Db
    expect(await afterFailure(gone, config, { dir: 'pending-1', committed: false }, error)).toEqual(
      { error },
    )
  })

  onPostgres(
    'an undo of an import puts none back, says its content is, and is finished later',
    async () => {
      const { db, config, text, theirs, ours, lost, brings } = await ready()
      const { runId } = await brings()
      await expect(
        meanwhile(
          'revert:committed',
          () => lost(false),
          () => revertImport(db, config, runId as string, { nodeId: 'test', force: true }),
        ),
      ).rejects.toThrow(
        /^The revert of import \S+ was cut short: the content is back, but some files aren’t yet\. The site will finish it/,
      )
      expect(text()).toBe(theirs)
      expect(await revertsToFinish(db)).toHaveLength(1)
      expect(await finishReverts(db, config)).toHaveLength(1)
      expect(text()).toBe(ours)
    },
    60_000,
  )

  onPostgres('a published media file isn’t put over what another server put there', async () => {
    const s = await site()
    const store = fileSystemMediaStore(join(s.root, 'media'))
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Sale', [[memo, 'Memo new']])
    const [file, bytes] = ['aa000001/one.png', (text: string) => new TextEncoder().encode(text)]
    await holdStaged(store, key, file, bytes('older'))
    const db = s.admin.server.db as Db
    const workspace = await new WorkspaceRepository(db).byKey(key)
    await noteToPutLive(db, workspace as NonNullable<typeof workspace>, [file])
    const other = await connect()
    closing.push(() => other.close())
    let once = true
    const slow = {
      ...store,
      get: async (at: string) => {
        const found = await store.get(at)
        if (once) {
          once = false
          expect(await closeLock(other, Locks.MediaTree)).toBe(1)
          await other.locks.withLock(Locks.MediaTree, () => store.put(file, bytes('newer')))
        }
        return found
      },
    }
    await expect(putHeldFilesLive(db, slow, key)).rejects.toMatchObject({
      contention: 'heldTooLong',
    })
    const now = async () => Buffer.from((await (await store.get(file))?.bytes()) ?? []).toString()
    expect(await now()).toBe('newer')
  })
})

describe(`two publishes of one page (${dialectUnderTest}, story 1290)`, () => {
  /** Publishes one page from two workspaces, the first still writing when the second begins. */
  const both = async (lost: boolean) => {
    const s = await site({ sqliteFile: 'site.sqlite' })
    // SQLite's wait stops the whole process, and here that is the first one's too.
    const beside =
      dialectUnderTest === 'postgres' ? await another(s.root, join(s.root, 'site.sqlite')) : s.admin
    const memo = await s.page('note', 'Memo')
    const spring = await s.workspace('Spring', [[memo, 'Spring']])
    const summer = await s.workspace('Summer', [[memo, 'Summer']])
    const ended = Promise.withResolvers<void>()
    let first = true
    closing.push(
      atStopPoints(async (at) => {
        if (at !== 'publish:all-written' || !first) return
        first = false
        await ended.promise
      }),
    )
    const publishing = s.merge(s.admin, spring)
    while (first) await Bun.sleep(20)
    if (lost) expect(await closeLock(s.admin.server.db as Db, Locks.MediaTree)).toBe(1)
    const second = s.merge(beside, summer)
    await Bun.sleep(1500)
    ended.resolve()
    const answers = [await publishing, await second]
    return {
      statuses: answers.map(({ status }) => status),
      said: await Promise.all(answers.map((answer) => answer.text())),
    }
  }

  test('the first is slow: the second waits, and is refused with the conflict', async () => {
    const { statuses, said } = await both(false)
    expect(statuses).toEqual([200, 409])
    expect(said[1]).toContain('Memo')
  }, 60_000)

  onPostgres(
    'the first loses its lock: it is refused, and the second is published',
    async () => {
      const { statuses, said } = await both(true)
      expect(statuses).toEqual([503, 200])
      expect(said[0]).toContain('This took too long, so nothing was changed')
    },
    60_000,
  )
})
