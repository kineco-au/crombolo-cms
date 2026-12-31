/**
 * Story 581: a change to media in languages taken to another site, a site staged as a change and
 * staged again, and each undone.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ContentSet } from '@crombolo/transfer'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { type BrochureType, DE, EN, FR, picture } from './support/media-languages.ts'
import { type MovingSite, movingSite } from './support/media-moves.ts'
import { undone } from './support/undone.ts'

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const open: MovingSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
afterAll(dropBesides, 120_000)
const site = async (...args: Parameters<typeof movingSite>) => {
  const s = await beside(() => movingSite(...args), open.length)
  open.push(s)
  return s
}
const VARIES: BrochureType = { varies: true }

/** An item made in English and German on one site by a workspace's merge, and the change it made. */
async function made(from: MovingSite) {
  const workspace = await from.workspace()
  const key = await from.create(
    { [EN]: 'Hours', [DE]: 'Zeiten' },
    [
      await from.file(EN, 'en.png', { body: picture(16, 8) }),
      await from.file(DE, 'de.png', { body: picture(8, 16) }),
      ...from.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
    ],
    { workspace },
  )
  await from.publish(workspace)
  return { key, change: await from.lastChange() }
}
/** An item saved in a workspace there, merged, and the change it made. */
async function changed(from: MovingSite, key: string, ...save: [names: never, values: unknown[]]) {
  const workspace = await from.workspace('Summer')
  await from.save(key, save[0], save[1], { workspace })
  await from.publish(workspace)
  return from.lastChange()
}
const undo = async (s: MovingSite) => {
  const { items } = await s.h.json<{ items: Array<{ id: string }> }>(CHANGES)
  await undone(s.h, items[0]?.id as string)
}

describe(`media in languages carried by a change (${dialectUnderTest})`, () => {
  test('one made there arrives whole; a language added, changed and taken away follows', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const { key, change } = await made(from)
    await to.done(await to.take(change))
    expect(await to.whole(key)).toEqual(await from.whole(key))
    expect(await to.served(await to.src(key, DE))).toBe(200)

    const french = await changed(from, key, { [FR]: 'Heures' } as never, [
      await from.file(FR, 'fr.png', { body: picture(4, 4) }),
    ])
    await to.done(await to.take(french))
    expect(await to.whole(key)).toEqual(await from.whole(key))
    expect((await to.held(key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten', [FR]: 'Heures' })

    await undo(to)
    expect((await to.held(key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    expect(await to.src(key, FR)).toBe('')
    // Brought again it is here already: what has it back is the undo undone.
    await undo(to)
    expect(await to.whole(key)).toEqual(await from.whole(key))

    const without = await changed(from, key, { [DE]: '' } as never, [])
    await to.done(await to.take(without))
    expect((await to.held(key)).names).toEqual({ [EN]: 'Hours', [FR]: 'Heures' })
    expect(await to.whole(key)).toEqual(await from.whole(key))
  }, 40_000)

  test('a language the target changed since is a conflict, and the others arrive', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const { key, change } = await made(from)
    await to.done(await to.take(change))
    await to.save(key, { [EN]: 'Mine' }, to.text('altText', { [EN]: 'Mine' }))
    const german = await changed(from, key, { [DE]: 'Neu' } as never, [
      await from.file(DE, 'neu.png', { body: picture(4, 4) }),
    ])
    await to.done(await to.take(german))
    expect((await to.held(key)).names).toEqual({ [EN]: 'Mine', [DE]: 'Neu' })
    const both = await changed(from, key, { [EN]: 'Theirs' } as never, [])
    const refused = await to.take(both)
    expect(refused.status).toBe(409)
    expect((await to.held(key)).names).toEqual({ [EN]: 'Mine', [DE]: 'Neu' })
  }, 40_000)

  test('a target whose type does not vary, or that lacks a language, refuses it and is unchanged', async () => {
    const from = await site(VARIES)
    const { key, change } = await made(from)
    for (const [to, says] of [
      [await site({ varies: false }), 'does not vary by language here'],
      [await site(VARIES, [FR]), `is in ${DE}, a language this site does not have`],
    ] as const) {
      const refused = await to.take(change)
      const body = await refused.text()
      expect([refused.status, body.includes(says)], body).toEqual([409, true])
      expect((await to.send('GET', `/umbraco/management/api/v1/media/${key}`)).status).toBe(404)
    }
  }, 40_000)

  test('a change to media in no language is the default language’s where the type varies', async () => {
    const [from, to] = [await site({ varies: false }), await site(VARIES)]
    const workspace = await from.workspace()
    const key = await from.create('Hours', [await from.file(null, 'one.png')], { workspace })
    await from.publish(workspace)
    await to.done(await to.take(await from.lastChange()))
    expect((await to.held(key)).names).toEqual({ [EN]: 'Hours' })
    expect(await to.hash(await to.src(key, EN))).toBe(await from.hash(await from.src(key)))
    await to.save(key, { [DE]: 'Zeiten' }, [await to.file(DE, 'de.png')])
    const newer = await changed(from, key, 'Times' as never, [
      await from.file(null, 'two.png', { body: picture(4, 4) }),
    ])
    await to.done(await to.take(newer))
    expect((await to.held(key)).names).toEqual({ [EN]: 'Times', [DE]: 'Zeiten' })
    expect(await to.hash(await to.src(key, EN))).toBe(await from.hash(await from.src(key)))
  }, 40_000)
})

describe(`media in languages in a site staged as a change (${dialectUnderTest})`, () => {
  const packed = async (s: MovingSite, key: string, change?: (set: ContentSet) => ContentSet) =>
    s.written(await s.mediaBundle([key], change))

  test('staged, staged again with an edit kept, and published', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const { key } = await made(from)
    const query = 'source=there&into=Spring&keep-edits=true'
    const first = await to.stage(await packed(from, key), `${query}&base=now`)
    expect([first.status, first.body.conflicts]).toEqual([200, []])
    const workspace = first.body.workspace as string
    await to.editable(workspace)
    expect(await to.whole(key, workspace)).toEqual(await from.whole(key))

    await to.save(key, { [EN]: 'Mine' }, to.text('altText', { [EN]: 'Mine' }), { workspace })
    await from.save(key, { [DE]: 'Neu', [FR]: 'Heures' }, [
      await from.file(DE, 'neu.png', { body: picture(4, 4) }),
      await from.file(FR, 'fr.png', { body: picture(5, 5) }),
    ])
    const again = await to.stage(await packed(from, key), `${query}&base=now`)
    expect([again.status, again.body.conflicts], JSON.stringify(again.body)).toEqual([200, []])
    expect(again.body.workspace).toBe(workspace)
    expect(again.body.kept?.map((k) => k.key)).toEqual([key])
    const there = await from.whole(key)
    const here = await to.whole(key, workspace)
    expect(here.names).toEqual({ [EN]: 'Mine', [DE]: 'Neu', [FR]: 'Heures' })
    expect(here.values[`altText@${EN}`]).toBe('Mine')
    for (const culture of [DE, FR])
      expect(here.values[`umbracoFile@${culture}`]).toEqual(there.values[`umbracoFile@${culture}`])

    await from.save(key, { [FR]: '' }, [])
    const third = await to.stage(await packed(from, key), `${query}&base=now`)
    expect([third.status, third.body.conflicts], JSON.stringify(third.body)).toEqual([200, []])
    expect((await to.whole(key, workspace)).names).toEqual({ [EN]: 'Mine', [DE]: 'Neu' })

    await to.publish(workspace)
    expect((await to.whole(key)).names).toEqual({ [EN]: 'Mine', [DE]: 'Neu' })
    expect(await to.served(await to.src(key, DE))).toBe(200)
  }, 60_000)

  test('a language changed on both sides is a conflict that leaves the workspace as it was', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const { key } = await made(from)
    const query = 'source=there&into=Spring&keep-edits=true&base=now'
    const { workspace } = (await to.stage(await packed(from, key), query)).body
    await to.editable(workspace as string)
    const mine = await to.file(DE, 'mine.png', { body: picture(3, 3) })
    await to.save(key, { [DE]: 'Meine' }, [mine], { workspace: workspace as string })
    const was = await to.whole(key, workspace as string)
    await from.save(key, { [DE]: 'Neu' }, [await from.file(DE, 'neu.png')])
    const refused = await to.stage(await packed(from, key), query)
    expect(refused.status).toBe(409)
    expect(refused.body.conflicts.length).toBeGreaterThan(0)
    expect(await to.whole(key, workspace as string)).toEqual(was)
  }, 60_000)

  test('a whole site whose type varies, staged where it does not, brings the type with its media', async () => {
    const [from, to] = [await site(VARIES), await site({ varies: false }, [DE, FR])]
    const { key } = await made(from)
    const own = await to.create('Ours', [await to.file(null, 'ours.png')])
    const dir = await to.unpacked(await from.siteFile())
    const staged = await to.stage(dir)
    expect([staged.status, staged.body.conflicts], JSON.stringify(staged.body)).toEqual([200, []])
    await to.publish(staged.body.workspace as string)
    await to.h.server.poll()
    expect(await to.whole(key)).toEqual(await from.whole(key))
    expect((await to.held(own)).names).toEqual({ [EN]: 'Ours' })
    expect(await to.served(await to.src(own, EN))).toBe(200)
  }, 60_000)

  test('one that would lose a language is refused, and nothing is staged', async () => {
    const [from, to] = [await site(VARIES), await site({ varies: false })]
    const { key } = await made(from)
    const dir = await packed(from, key)
    expect(readFileSync(join(dir, 'media.json'), 'utf8')).toContain(DE)
    const refused = await to.stage(dir)
    expect(refused.status, JSON.stringify(refused.body)).toBe(409)
    expect(refused.body.conflicts.map((c) => c.says).join()).toContain('does not vary')
    expect(refused.body.workspace).toBeNull()
  }, 40_000)
})
