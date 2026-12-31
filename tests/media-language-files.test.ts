/**
 * Story 581: a file for each language: whose it is, what a save does to it, and when it goes.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createMediaOperations, type MediaOperationsOptions, systemActor } from '@crombolo/content'
import type { Db } from '@crombolo/data'
import { fileSystemMediaStore } from '@crombolo/server'
import { createMediaEventSink } from '../packages/server/src/content-events.ts'
import { createFileIntake } from '../packages/server/src/file-intake.ts'
import { MediaFileStore } from '../packages/server/src/media-files.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import {
  DE,
  EN,
  FR,
  type MediaLanguageSite,
  mediaLanguageSite,
  picture,
  WORKSPACES,
} from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async () => {
  const s = await mediaLanguageSite({ type: { varies: true } })
  open.push(s)
  return s
}
const NAMES = { [EN]: 'Hours', [DE]: 'Zeiten' }
const placed = (s: MediaLanguageSite) =>
  existsSync(join(s.root, 'media'))
    ? readdirSync(join(s.root, 'media'), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && !/\.(temp|deleted)/.test(entry.parentPath))
        .map((entry) => entry.name)
        .sort()
    : []

describe(`a file for each language (${dialectUnderTest})`, () => {
  test('each has its own file and facts, even of one name, or of another kind', async () => {
    const s = await site()
    const key = await s.create(NAMES, [
      await s.file(EN, 'hours.png', { body: picture(16, 8), focalPoint: { left: 0.1, top: 0.2 } }),
      await s.file(DE, 'hours.png', { body: picture(6, 4) }),
    ])
    const { values } = await s.held(key)
    expect(await s.src(key, EN)).not.toBe(await s.src(key, DE))
    expect([values[`umbracoWidth@${EN}`], values[`umbracoWidth@${DE}`]]).toEqual([16, 6])
    expect(values[`umbracoFile@${EN}`]).toMatchObject({ focalPoint: { left: 0.1, top: 0.2 } })
    expect(values[`umbracoFile@${DE}`]).toMatchObject({ focalPoint: null })
    await s.save(key, { [DE]: 'Zeiten' }, [
      await s.file(DE, 'zeiten.pdf', { body: new TextEncoder().encode('%PDF-1.4') }),
    ])
    const after = (await s.held(key)).values
    expect([after[`umbracoExtension@${EN}`], after[`umbracoExtension@${DE}`]]).toEqual([
      'png',
      'pdf',
    ])
    expect(after[`umbracoWidth@${DE}`]).toBeUndefined()
    const urls = await s.h.json<Array<{ urlInfos: unknown }>>(`${V1}/media/urls?id=${key}`)
    expect(urls[0]?.urlInfos).toEqual([
      { culture: EN, url: await s.src(key, EN) },
      { culture: DE, url: await s.src(key, DE) },
    ])
  })

  test('replacing, clearing or taking away one leaves the others', async () => {
    const s = await site()
    const key = await s.create({ ...NAMES, [FR]: 'Horaires' }, [
      await s.file(EN, 'hours.png'),
      await s.file(DE, 'hours.png'),
      await s.file(FR, 'hours.png'),
    ])
    const [en, de, fr] = [await s.src(key, EN), await s.src(key, DE), await s.src(key, FR)]
    await s.save(key, { [DE]: 'Zeiten' }, [await s.file(DE, 'neu.png')])
    const neu = await s.src(key, DE)
    expect([await s.served(de), await s.served(neu)]).toEqual([404, 200])
    await s.save(key, { [DE]: 'Zeiten' }, [])
    expect([await s.served(fr), await s.served(neu)]).toEqual([200, 404])
    await s.save(key, { [FR]: '' }, [])
    // Story 846: each stays for the versions that had it.
    expect([en, de, fr, neu].map(s.stored)).toEqual([true, true, true, true])
    expect((await s.held(key)).values[`umbracoFile@${EN}`]).toMatchObject({ src: en })
    expect(await s.served(en)).toBe(200)
    expect(await s.served(fr)).toBe(404)
  })

  test('one upload given to two languages is one file, shown until neither has it', async () => {
    const s = await site()
    const upload = await s.file(EN, 'hours.png')
    const key = await s.create(NAMES, [upload, { ...upload, culture: DE }])
    const src = await s.src(key, EN)
    expect(await s.src(key, DE)).toBe(src)
    await s.save(key, { [EN]: 'Hours' }, [await s.file(EN, 'new.png')])
    expect(await s.served(src)).toBe(200)
    await s.save(key, { [DE]: 'Zeiten' }, [])
    expect(await s.served(src)).toBe(404)
    expect(placed(s)).toEqual(['hours.png', 'new.png'])
  })

  test('a refused or failed save deletes nothing and leaves nothing behind', async () => {
    const s = await site()
    const refused = await s.tryCreate({ [DE]: 'Zeiten' }, [await s.file(DE, 'zeiten.png')])
    expect(refused.status).toBe(400)
    const key = await s.create(NAMES, [await s.file(EN, 'hours.png'), await s.file(DE, 'de.png')])
    const kept = placed(s)
    const missing = { ...(await s.file(EN, 'x.png')) }
    missing.value = { ...missing.value, temporaryFileId: crypto.randomUUID() }
    const failed = await s.trySave(key, NAMES, [await s.file(DE, 'neu.png'), missing])
    expect(failed.status).toBe(400)
    expect(placed(s)).toEqual(kept)
    // One of several refused leaves the rest as they were.
    const made = await Promise.all([
      s.tryCreate({ [EN]: 'A' }, [await s.file(EN, 'a.png')]),
      s.tryCreate({ [DE]: 'B' }, [await s.file(DE, 'b.png')]),
      s.tryCreate({ [EN]: 'C' }, [await s.file(EN, 'c.png')]),
    ])
    expect(made.map((response) => response.status)).toEqual([201, 400, 201])
    expect(placed(s)).toEqual([...kept, 'a.png', 'c.png'].sort())
  })

  test('a failed save takes its file back only where nothing was saved', async () => {
    const s = await site()
    const key = await s.create(NAMES, [await s.file(EN, 'en.png'), await s.file(DE, 'de.png')])
    const files = new MediaFileStore(fileSystemMediaStore(join(s.root, 'media')))
    const operations = (more: Partial<MediaOperationsOptions>) =>
      createMediaOperations({
        db: s.db,
        repository: {
          nodeState: s.h.server.schema.nodeState,
          valueIntake: createFileIntake(s.db, files),
        },
        events: createMediaEventSink({}),
        files,
        ...more,
      })
    const fails = () => {
      throw new Error('it failed')
    }
    const save = async (more: Partial<MediaOperationsOptions>, name: string) =>
      operations(more)
        .save(systemActor('test'), key, {
          contentTypeKey: await s.typeKey('brochure', 'media'),
          parentKey: null,
          variants: [{ culture: DE, segment: null, name: 'Zeiten' }],
          values: [await s.file(DE, name)],
        })
        .then(
          (result) => JSON.stringify(result),
          (error: Error) => error.message,
        )

    // In the transaction: nothing was saved, so nothing is left.
    const inside = { ...createMediaEventSink({}), record: async () => fails() }
    expect(await save({ events: inside }, 'inside.png')).toBe('it failed')
    expect(placed(s)).toEqual(['de.png', 'en.png'])

    // Once it is saved, whatever fails after leaves the item its file.
    for (const [name, more] of [
      ['told.png', { onChange: fails }],
      ['after.png', { events: { ...createMediaEventSink({}), afterCommit: fails } }],
    ] as const) {
      expect(await save(more, name)).toBe('it failed')
      const src = await s.src(key, DE)
      expect(src).toEndWith(name)
      expect(await s.served(src)).toBe(200)
    }

    // The connection lost as it committed: said to have failed, though it was saved.
    const lost: Db = new Proxy(s.db, {
      get: (db, name) => {
        const held = Reflect.get(db, name, db)
        if (name === 'transaction')
          return async (fn: Parameters<Db['transaction']>[0]) => {
            await db.transaction(fn)
            fails()
          }
        return typeof held === 'function' ? held.bind(db) : held
      },
    })
    expect(await save({ db: lost }, 'lost.png')).toBe('it failed')
    expect(await s.src(key, DE)).toEndWith('lost.png')
    expect(await s.served(await s.src(key, DE))).toBe(200)

    // Where that cannot be asked, the file is left.
    const kept = placed(s)
    const upload = await s.upload('unasked.png')
    await files
      .whole(
        async () => {
          await files.place(upload)
          throw new Error('it failed')
        },
        async () => fails(),
      )
      .catch(() => {})
    expect(placed(s)).toEqual([...kept, 'unasked.png'].sort())
  })

  test('two saves at once leave one file shown for each language', async () => {
    const s = await site()
    const key = await s.create(NAMES, [await s.file(EN, 'en.png'), await s.file(DE, 'de.png')])
    const [a, b, c] = [
      await s.file(EN, 'a.png'),
      await s.file(DE, 'b.png'),
      await s.file(EN, 'c.png'),
    ]
    await inMain(s.h, ({ workspace }) =>
      Promise.all([
        s.save(key, { [EN]: 'Hours' }, [a], { workspace }),
        s.save(key, { [DE]: 'Zeiten' }, [b], { workspace }),
        s.save(key, { [EN]: 'Hours' }, [c], { workspace }),
      ]),
    )
    expect(await s.src(key, EN)).toMatch(/[ac]\.png$/)
    expect(await s.src(key, DE)).toEndWith('b.png')
    // Of two in one change only the last goes live, so the other's file goes with the workspace.
    const shown = (await s.src(key, EN))?.split('/').at(-1) as string
    expect(placed(s)).toEqual([shown, 'b.png', 'de.png', 'en.png'].sort())
  })

  test('the bin keeps every file, and deleting or emptying it takes them all', async () => {
    const s = await site()
    const make = async (name: string) =>
      s.create(NAMES, [await s.file(EN, `${name}.png`), await s.file(DE, `${name}-de.png`)])
    const [one, two] = [await make('one'), await make('two')]
    await s.done(await s.h.put(`${V1}/media/${one}/move-to-recycle-bin`, {}))
    expect(placed(s)).toHaveLength(4)
    await s.done(await s.h.put(`${V1}/recycle-bin/media/${one}/restore`, { target: null }))
    expect(await s.served(await s.src(one, DE))).toBe(200)
    await s.done(await s.h.del(`${V1}/media/${one}`))
    expect(placed(s)).toEqual(['two-de.png', 'two.png'])
    await s.done(await s.h.put(`${V1}/media/${two}/move-to-recycle-bin`, {}))
    await s.done(await s.h.del(`${V1}/recycle-bin/media`))
    expect(placed(s)).toEqual([])
  })

  test('a file another item, or a workspace, still has is kept', async () => {
    const s = await site()
    const key = await s.create(NAMES, [await s.file(EN, 'en.png'), await s.file(DE, 'de.png')])
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    const copy = await s.create({ [EN]: 'Copy' }, [
      { alias: 'umbracoFile', culture: EN, segment: null, value: { src: de } },
    ])
    await s.save(key, { [DE]: 'Zeiten' }, [])
    expect(s.stored(de)).toBe(true)
    expect(await s.served(de)).toBe(200)
    await s.done(await s.h.del(`${V1}/media/${copy}`))
    expect([en, de].map(s.stored)).toEqual([true, true])
    expect(await s.served(de)).toBe(404)

    const spring = await s.workspace()
    await s.save(key, { [DE]: 'Frühling' }, [await s.file(DE, 'spring.png')], { workspace: spring })
    const theirs = await s.src(key, DE, { workspace: spring })
    await s.save(key, { [EN]: 'Hours' }, [await s.file(EN, 'en2.png')])
    // The workspace began from the first English file, and reads Main's until it changes it.
    expect(s.stored(theirs)).toBe(true)
    await s.save(key, { [DE]: 'Frühling' }, [await s.file(DE, 'spring2.png')], {
      workspace: spring,
    })
    expect(s.stored(theirs)).toBe(false)
    const second = await s.src(key, DE, { workspace: spring })
    await s.done(await s.send('DELETE', `${WORKSPACES}/${spring}`), 204)
    for (let n = 0; n < 50 && s.stored(second); n++) await Bun.sleep(20)
    expect(placed(s)).toEqual(['de.png', 'en.png', 'en2.png'])
  })

  test('a workspace that replaces the file leaves the one the site shows', async () => {
    const s = await site()
    const key = await s.create(NAMES, [await s.file(EN, 'en.png'), await s.file(DE, 'de.png')])
    const spring = await s.workspace()
    await s.save(key, { [DE]: 'Zeiten' }, [await s.file(DE, 'neu.png')], { workspace: spring })
    expect(s.stored(await s.src(key, DE))).toBe(true)
    expect(await s.served(await s.src(key, DE))).toBe(200)
  })
})
