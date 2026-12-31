/** Story 943: media deleted for good from the command line, here and on a hosted site. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NodeRepository } from '@crombolo/data'
import { encodePng } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'
import { undoneByCommand } from './support/undone.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  test(`media is deleted, undone and deleted permanently ${where} (${dialectUnderTest})`, async () => {
    const at = await place(cleanup, {}, false)
    const pictures = mkdtempSync(join(tmpdir(), 'deleted-media-'))
    cleanup.push(() => rmSync(pictures, { recursive: true, force: true }))
    const ok = async (...args: string[]) => {
      const ran = await at.run('admin', ...args, '-o', 'json')
      expect(ran.code, ran.out + ran.err).toBe(0)
      return JSON.parse(ran.out)
    }
    const add = async (name: string, shade: number) => {
      const file = join(pictures, name)
      writeFileSync(file, encodePng({ width: 4, height: 4, data: new Uint8Array(64).fill(shade) }))
      await ok('media', 'import', file)
      const found = (await ok('media', 'find', '--name', name)).items as Array<{ key: string }>
      return found[0]?.key as string
    }
    const trashed = (key: string) =>
      at.inDb(async (db) => (await new NodeRepository(db).byKey(key))?.trashed)
    const [front, back] = [await add('front.png', 40), await add('back.png', 90)]
    const listed = async () =>
      ((await ok('changes')).items as Array<{ id: string }>).map(({ id }) => id)
    const newest = async (act: () => Promise<unknown>) => {
      const before = new Set(await listed())
      await act()
      return (await listed()).filter((id) => !before.has(id))
    }

    const deleted = async (key: string) =>
      (await newest(() => ok('media', 'delete', key)))[0] as string
    const undone = [await deleted(front), await deleted(back)]
    // Emptying the bin adds no change: undoing what put them in it brings them back.
    expect(await newest(() => ok('recycle-bin', 'empty', '--media', '--yes'))).toEqual([])
    expect([await trashed(front), await trashed(back)]).toEqual([undefined, undefined])
    for (const change of undone.reverse())
      await undoneByCommand((args) => at.run('admin', ...args), change)
    expect([await trashed(front), await trashed(back)]).toEqual([false, false])

    const [gone] = [await deleted(front), await deleted(back)]
    const permanently = ['recycle-bin', 'empty', '--media', '--permanently']
    const dry = await ok(...permanently, '--dry-run')
    expect([dry.items.length, dry.changed]).toEqual([2, false])
    await ok(...permanently, '--yes')
    const refused = await at.run('admin', 'revert', gone as string, '--yes')
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).toContain('its file was deleted for good')

    // What was deleted before, and is kept, goes too.
    const later = await add('later.png', 130)
    const kept = await deleted(later)
    await ok('recycle-bin', 'empty', '--media', '--yes')
    expect(await ok(...permanently, '--yes')).toMatchObject({ items: [], files: 1, changed: true })
    expect((await at.run('admin', 'revert', kept, '--yes')).code).not.toBe(0)
    const nothing = await ok(...permanently, '--yes')
    expect(nothing).toMatchObject({ items: [], files: 0, changed: false })
  })

describe('--permanently', () => {
  test('is for media alone', async () => {
    const { run } = await hostedSite(cleanup, {}, false)
    const ran = await run('admin', 'recycle-bin', 'empty', '--permanently', '--yes')
    expect(ran.code).not.toBe(0)
    expect(ran.err).toContain('--media')
  })
})
