/**
 * Story 846: what leaves a site carries each item's current file alone, and an import that
 * replaces a file keeps the one before.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { DE, EN, picture } from './support/media-languages.ts'
import { type MovingSite, movingSite } from './support/media-moves.ts'
import { undone } from './support/undone.ts'

const VARIES = { varies: true }
const open: MovingSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async () => {
  const s = await movingSite(VARIES)
  open.push(s)
  return s
}
/** An item whose German file was replaced. */
const replaced = async (s: MovingSite) => {
  const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
    await s.file(EN, 'en.png'),
    await s.file(DE, 'old-de.png', { body: picture(5, 5) }),
  ])
  const old = await s.src(key, DE)
  await s.save(key, { [DE]: 'Zeiten' }, [await s.file(DE, 'new-de.png', { body: picture(6, 6) })])
  return { key, old }
}
const names = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.png'))
const versionsOf = async (s: MovingSite, key: string) => {
  const rows = await s.db.q
    .selectFrom('content_version as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .select('v.id')
    .where('n.unique_id', '=', key)
    .execute()
  return rows.length
}

/** Two sites at once, each with a database of its own. */
const between = test.skipIf(dialectUnderTest !== 'sqlite')

describe(`what leaves a site (${dialectUnderTest})`, () => {
  test('a selection and a whole site carry the current files alone', async () => {
    const s = await site()
    const { key, old } = await replaced(s)
    expect(s.stored(old)).toBe(true)
    for (const dir of [
      s.written(await s.mediaBundle([key])),
      await s.unpacked(await s.siteFile()),
    ]) {
      const listed = JSON.stringify(await Bun.file(join(dir, 'media.json')).json())
      expect(listed).toContain('new-de.png')
      expect(listed).not.toContain('old-de.png')
      expect(names(dir).some((path) => path.includes('old-de'))).toBe(false)
    }
  })

  between(
    'staged into another site it arrives as one version, with the current files',
    async () => {
      const [from, to] = [await site(), await site()]
      const { key } = await replaced(from)
      const staged = await to.stage(await from.unpacked(await from.siteFile()))
      expect(staged.status, JSON.stringify(staged.body)).toBe(200)
      await to.publish(staged.body.workspace as string)
      expect(await to.src(key, DE)).toEndWith('new-de.png')
      expect(names(join(to.root, 'media')).some((path) => path.includes('old-de'))).toBe(false)
      expect(await versionsOf(to, key)).toBe(1)
    },
  )

  between(
    'an import that replaces a file keeps the one before, and undoing it puts it back',
    async () => {
      const [from, to] = [await site(), await site()]
      const key = await from.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
        await from.file(EN, 'en.png'),
        await from.file(DE, 'old-de.png', { body: picture(5, 5) }),
      ])
      await to.bring(from.written(await from.mediaBundle([key])))
      const was = await to.src(key, DE)
      await from.save(key, { [DE]: 'Zeiten' }, [
        await from.file(DE, 'new-de.png', { body: picture(6, 6) }),
      ])
      await to.bring(from.written(await from.mediaBundle([key])))
      expect(await to.src(key, DE)).toEndWith('new-de.png')
      expect(to.stored(was)).toBe(true)
      expect(await to.served(was)).toBe(404)
      const { items } = await to.h.json<{ items: Array<{ id: string }> }>(
        `${BACKOFFICE}/crombolo/api/changes`,
      )
      await undone(to.h, String(items[0]?.id))
      const back = await to.src(key, DE)
      expect(back).toEndWith('old-de.png')
      expect(existsSync(join(to.root, 'media', ...back.replace('/media/', '').split('/')))).toBe(
        true,
      )
      expect(await to.served(back)).toBe(200)
    },
  )
})
