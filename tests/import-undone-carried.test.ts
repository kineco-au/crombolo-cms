/**
 * Story 1082: an import, its undo and another import of the same bundle are each a change of their
 * own, which a second site takes, files and all.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ChangeRepository, ServedChangeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { noteRevert, revertFinished } from '../packages/server/src/revert-progress.ts'
import { dialectUnderTest } from './support/db.ts'
import { giveAdminsInstallCode, ORIGIN } from './support/harness.ts'
import { FILES_BUNDLE, filesImported, undoneIn } from './support/operation-mixed.ts'
import { changesOf } from './support/operation-site.ts'
import { type TwoCopies, twoCopies } from './support/two-copies.ts'
import type { OperationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

let copies: TwoCopies | undefined
afterEach(async () => {
  await copies?.close()
  copies = undefined
})

const BEFORE = 'body { color: black; }\n'
const FILES = ['css/site.css', 'components/parts/imported.tsx', 'scripts/site.js']
const filesOf = (s: OperationsSite) =>
  FILES.map((path) => {
    const at = join(s.root, path)
    return existsSync(at) ? readFileSync(at, 'utf8') : null
  })

async function begun() {
  copies = await twoCopies()
  const { first, second, carried } = copies
  await giveAdminsInstallCode(second.h)
  const last = async () => (await changesOf(first))[0] as string
  /** Does it on the first, which the second takes with nothing said. */
  const both = async (act: () => Promise<Response>) => {
    const [taken, ...more] = await carried(act)
    expect(more).toEqual([])
    expect(taken).toMatchObject({ status: 200, conflicts: [] })
    expect(filesOf(second)).toEqual(filesOf(first))
    return taken?.change as NonNullable<typeof taken>['change']
  }
  const bundle = (id: string) =>
    first.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/changes/${id}/bundle`, {
        headers: { cookie: first.h.cookie() },
      }),
    )
  return { first, second, last, both, bundle, imported: () => both(() => filesImported(first)) }
}

describe(`an import undone, taken by another site (${dialectUnderTest}, story 1082)`, () => {
  test('an import, its undo, and the same bundle again are each taken, files and all', async () => {
    const { first, second, last, both, imported } = await begun()
    const came = await imported()
    const [css, component] = filesOf(second)
    expect(css).toContain('blue')
    expect(component).toContain('Imported')

    const undone = await both(async () => undoneIn(first, await last()))
    expect(filesOf(second).slice(0, 2)).toEqual([BEFORE, null])

    const again = await imported()
    expect(filesOf(second)[1]).toBe(component as string)

    const keys = [came, undone, again].map(({ key }) => key)
    expect(new Set(keys).size).toBe(3)
    expect(came.key).toBe(FILES_BUNDLE)
    const listed = await new ChangeRepository(first.db).heldKeys()
    expect(listed).toEqual(expect.arrayContaining(keys))
    for (const s of [first, second])
      expect(await new ChangeRepository(s.db).held(keys)).toEqual(new Set(keys))
  })

  test('what follows another import needs only that the bundle was imported', async () => {
    const { first, last, both, imported } = await begun()
    await imported()
    await both(async () => undoneIn(first, await last()))
    await imported()
    const saved = await both(() =>
      first.send('PUT', `/stylesheet/${encodeURIComponent('/site.css')}`, { content: 'a {}\n' }),
    )
    expect(saved.depends).toEqual([FILES_BUNDLE])
  })

  test('a file saved since stays on both, and so does another file', async () => {
    const { first, second, last, both, imported } = await begun()
    await imported()
    const run = await last()
    const saved = (path: string, content: string) =>
      both(() => first.send('PUT', path, { content }))
    await saved(`/stylesheet/${encodeURIComponent('/site.css')}`, 'mine {}\n')
    await saved(`/script/${encodeURIComponent('/site.js')}`, 'mine()\n')
    await both(() => undoneIn(first, run))
    expect(filesOf(second)).toEqual(['mine {}\n', null, 'mine()\n'])
  })

  test('an undo from an earlier release has a key of its own too', async () => {
    const { first, second, last, both, imported } = await begun()
    await imported()
    const undone = await both(async () => {
      const answer = await undoneIn(first, await last())
      await first.db.q
        .updateTable('content_transfer_run')
        .set({ change_key: null })
        .where('id', '=', await last())
        .execute()
      return answer
    })
    expect(undone.key).toBe(await last())
    expect(filesOf(second).slice(0, 2)).toEqual([BEFORE, null])
    const changes = new ChangeRepository(first.db)
    expect(await changes.held([undone.key])).toEqual(new Set([undone.key]))
    expect(await changes.heldKeys()).toContain(undone.key)
  })

  test('one still being finished, and one from before files were recorded, are refused', async () => {
    const { first, last, imported, bundle } = await begun()
    await imported()
    const of = await last()
    expect((await undoneIn(first, of)).ok).toBe(true)
    const run = await last()
    const code = async () => ((await (await bundle(run)).json()) as { code: string }).code
    await noteRevert(first.db, { run, of, at: '2026-12-31', keepWords: false, folder: true })
    expect(await code()).toBe('undo-not-finished')
    await revertFinished(first.db, run)
    expect((await bundle(run)).status).toBe(200)
    await first.db.q
      .updateTable('content_transfer_run')
      .set({ tree_hash: null })
      .where('id', '=', run)
      .execute()
    expect(await code()).toBe('bundle-before-files')
  })

  test('reported by its bundle’s id, each import of it is served', async () => {
    const { first, last, both, imported } = await begun()
    await imported()
    await both(async () => undoneIn(first, await last()))
    await imported()
    const served = new ServedChangeRepository(first.db)
    await served.report(FILES_BUNDLE, null)
    expect((await served.newest())?.key).toBe(FILES_BUNDLE)
    const of = (await served.fileVersions(['components/parts/imported'])).map((v) => v.bundleId)
    expect(new Set(of)).toEqual(new Set([FILES_BUNDLE]))
  })
})
