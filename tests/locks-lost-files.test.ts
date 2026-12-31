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
import { finishImports, importsToFinish } from '../packages/server/src/import-finish.ts'
import { fileSystemMediaStore } from '../packages/server/src/media-store.ts'
import { finishReverts, revertImport } from '../packages/server/src/revert-import.ts'
import { revertsToFinish } from '../packages/server/src/revert-progress.ts'
import { holdStaged, noteToPutLive, putHeldFilesLive } from '../packages/server/src/staged-media.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { closeLock } from './support/lost-lock.ts'
import { meanwhile } from './support/stopped-at.ts'
import { another, closeSites, site } from './support/waiting-workspaces.ts'

const closing: Array<() => unknown> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
  await closeSites()
})
const onPostgres = test.skipIf(dialectUnderTest !== 'postgres')
const TEMPLATE = 'components/content-types/contentPage.tsx'

describe(`files put in place by work whose lock was lost (${dialectUnderTest}, story 1290)`, () => {
  /** A site whose template changed since it was exported. */
  const ready = async () => {
    const { h, root, close } = await contentSite()
    closing.push(close)
    const file = join(root, TEMPLATE)
    const folder = mkdtempSync(join(process.cwd(), 'output', 'lost-'))
    closing.push(() => rmSync(folder, { recursive: true, force: true }))
    const bundle = join(folder, 'site.tgz')
    const theirs = readFileSync(file, 'utf8')
    await exportSite(h.server.db, h.server.config, { out: bundle })
    const ours = 'export default () => <main>Ours</main>\n'
    writeFileSync(file, ours)
    const other = await connect()
    closing.push(() => other.close())
    /** The lock goes, and another server has it and writes the template. */
    const lost = async () => {
      expect(await closeLock(other, Locks.Schema)).toBe(1)
      await other.locks.withLock(Locks.Schema, async () => writeFileSync(file, 'another server’s'))
    }
    return {
      db: h.server.db as Db,
      config: h.server.config,
      text: () => (existsSync(file) ? readFileSync(file, 'utf8') : undefined),
      ...{ theirs, ours, lost },
      brings: () =>
        contentImport(h.server.config, { bundle, replace: 'replace', backupTaken: true }),
    }
  }

  onPostgres(
    'an import puts none, says its content is in, and is finished later',
    async () => {
      const { db, config, text, theirs, lost, brings } = await ready()
      await expect(meanwhile('import:committed', lost, brings)).rejects.toThrow(
        /^The import \S+ was cut short: its content is in, and not all of its files\. The site finishes it within a minute, or when it is next started\.$/,
      )
      expect(text()).toBe('another server’s')
      expect(await importsToFinish(db)).toHaveLength(1)
      expect(await finishImports(db, config)).toHaveLength(1)
      expect(text()).toBe(theirs)
      expect(await importsToFinish(db)).toEqual([])
    },
    60_000,
  )

  onPostgres(
    'an undo of an import puts none back, says its content is, and is finished later',
    async () => {
      const { db, config, text, ours, lost, brings } = await ready()
      const { runId } = await brings()
      await expect(
        meanwhile('revert:committed', lost, () =>
          revertImport(db, config, runId as string, { nodeId: 'test', force: true }),
        ),
      ).rejects.toThrow(
        /^Undoing the import \S+ was cut short: its content is back, and not all of its files\. The site finishes it/,
      )
      expect(text()).toBe('another server’s')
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
    await noteToPutLive(db, store, workspace as NonNullable<typeof workspace>)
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
  for (const lost of [false, true])
    test.skipIf(lost && dialectUnderTest !== 'postgres')(
      lost
        ? 'the first loses its lock: it is refused, and the second is published'
        : 'the first is slow: the second waits, and is refused with the conflict',
      async () => {
        const s = await site({ sqliteFile: 'site.sqlite' })
        const beside = await another(s.root, join(s.root, 'site.sqlite'))
        const memo = await s.page('note', 'Memo')
        const spring = await s.workspace('Spring', [[memo, 'Spring']])
        const summer = await s.workspace('Summer', [[memo, 'Summer']])
        const db = s.admin.server.db as Db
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
        if (lost) expect(await closeLock(db, Locks.MediaTree)).toBe(1)
        const second = s.merge(beside, summer)
        await Bun.sleep(1500)
        ended.resolve()
        const answers = [await publishing, await second]
        const said = await Promise.all(answers.map((answer) => answer.text()))
        expect(answers.map(({ status }) => status)).toEqual(lost ? [503, 200] : [200, 409])
        expect(said[lost ? 0 : 1]).toContain(
          lost ? 'This took too long, so nothing was changed' : 'Memo',
        )
      },
      60_000,
    )
})
