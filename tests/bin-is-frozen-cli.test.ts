/** Story 1150: the commands refuse to change what is in the recycle bin, here and on a hosted site. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ObjectTypes } from '@crombolo/core'
import { FolderRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Cleanup, folderSite, hostedSite } from './support/one-language-sites.ts'

setDefaultTimeout(300_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const BINNED = '"Top" is in the recycle bin. Restore it first.'
const WITH = '"Within" was deleted with "Top".'

for (const [where, place] of [
  ['in this folder', folderSite],
  ['with --profile', hostedSite],
] as const)
  describe(`commands on what is in the recycle bin ${where} (${dialectUnderTest}, story 1150)`, () => {
    test('each says what to restore, and changes nothing', async () => {
      const at = await place(cleanup, {}, false)
      const ok = async (...args: string[]) => {
        const ran = await at.run('admin', ...args, '-o', 'json')
        expect(ran.code, args.join(' ') + ran.out + ran.err).toBe(0)
        return JSON.parse(ran.out)
      }
      const page = async (path: string) =>
        (await ok('content', 'new', path, '--type', 'contentPage')).key as string
      const [top, within, home] = [
        await page('/Top'),
        await page('/Top/Within'),
        await page('/Home'),
      ]
      const [shelf, box] = await at.inDb(async (db) => {
        const folders = new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)
        const made = await folders.create({ name: 'Top', parentKey: null })
        return [
          made.key,
          (await folders.create({ name: 'Within', parentKey: made.key })).key,
        ] as const
      })
      const media = (await ok('media', 'folder', 'new', '/Top/Within')).key as string
      const listed = (await ok('media', 'list')).items as Array<{ key: string; name: string }>
      const mediaTop = listed.find((item) => item.name === 'Top')?.key as string
      await ok('content', 'delete', top)
      await ok('content', 'delete', shelf)
      await ok('media', 'delete', mediaTop)
      const before = await ok('recycle-bin', 'list')

      const wrong: Record<string, string> = {}
      const refused = async (says: string, ...args: string[]) => {
        const ran = await at.run('admin', ...args)
        if (ran.code === 0 || !(ran.out + ran.err).replace(/\s+/g, ' ').includes(says))
          wrong[args.join(' ')] = `${ran.code} ${ran.out}${ran.err}`
      }
      for (const [key, says] of [
        [top, BINNED],
        [within, `${WITH} Restore "Top" first.`],
      ] as const) {
        await refused(says, 'content', 'update', key, '--name', 'Changed')
        await refused(says, 'content', 'update', key, '--name', 'Changed', '--dry-run')
        await refused(says, 'content', 'publish', key)
        await refused(says, 'content', 'unpublish', key)
        await refused(says, 'content', 'move', key, '--to', '/')
        await refused(says, 'content', 'move', home, key, '--to', '/', '--dry-run')
        await refused(says, 'content', 'access', 'clear', key)
        // Its file is this folder's alone.
        if (place === folderSite)
          await refused(says, 'domains', 'set', key, '--host', 'bin.example.com')
      }
      for (const [key, says] of [
        [shelf, BINNED],
        [box, `${WITH} Restore "Top" first.`],
      ] as const) {
        await refused(says, 'content', 'update', key, '--name', 'Changed')
        await refused(says, 'content', 'move', key, '--to', 'library:/')
        await refused(says, 'content', 'move', key, '--to', 'library:/', '--dry-run')
      }
      for (const [key, says] of [
        [mediaTop, BINNED],
        [media, `${WITH} Restore "Top" first.`],
      ] as const) {
        // A hosted site's answer names the command in the same sentence.
        const told =
          place === folderSite
            ? says
            : `${says.slice(0, -1)}: \`crombolo recycle-bin restore\` brings it back.`
        await refused(told, 'media', 'update', key, '--name', 'Changed')
        await refused(says, 'media', 'move', key, '--to', '/')
        await refused(told, 'media', 'access', 'set', key, '--inherit')
      }
      for (const key of [within, box, media])
        await refused(WITH, 'recycle-bin', 'restore', key, '--to', '/')
      expect(wrong).toEqual({})
      expect(await ok('recycle-bin', 'list')).toEqual(before)
      expect(await ok('recycle-bin', 'restore', top)).toMatchObject({ item: { key: top } })
    })
  })
