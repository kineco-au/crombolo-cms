/**
 * Story 979: an answer given to an import is kept, for a field, a name, a place, a whole item or
 * everything, the narrower one first, the same straight to Main and staged and published.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { contentImport } from '@crombolo/cli'
import { readBundle } from '@crombolo/server'
import { type CheckOptions, checkBundle, choicesFor, resolutionsFor } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { closeSites, importingSite, type TypeAlias, WAYS } from './support/import-ways.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

for (const way of WAYS)
  describe(`answers to an import, ${way} (story 979, ${dialectUnderTest})`, () => {
    /** An item as its file has it, then edited here, field by field. */
    const edited = async (type: TypeAlias = 'plain') => {
      const s = await importingSite(way)
      const key = await s.make(type, { name: 'File', title: 'File title', intro: 'File intro' })
      const file = await s.file()
      await s.save(key, { name: 'Here', title: 'Here title', intro: 'Here intro' })
      if (type !== 'photo') await s.publish(key)
      return { s, key, file }
    }
    const HERE = { name: 'Here', title: 'Here title', intro: 'Here intro' }
    const FILE = { name: 'File', title: 'File title', intro: 'File intro' }

    for (const type of ['plain', 'quote', 'photo'] as const) {
      test(`everything kept is as it was (${type})`, async () => {
        const { s, key, file } = await edited(type)
        await s.take(file, { resolveAll: 'keep-local' }, true)
        expect(await s.draft(key)).toEqual(HERE)
      })

      test(`one field, or a name, taken of an item kept whole (${type})`, async () => {
        const { s, key, file } = await edited(type)
        await s.take(file, {
          resolveAll: undefined,
          resolutions: { [key]: { '*': 'keep-local', title: 'take-bundle' } },
        })
        expect(await s.draft(key)).toEqual({ ...HERE, title: 'File title' })
        await s.take(file, {
          resolveAll: 'keep-local',
          resolutions: { [key]: { '@name': 'take-bundle' } },
        })
        expect(await s.draft(key)).toEqual({ ...HERE, title: 'File title', name: 'File' })
        if (type !== 'photo') expect(await s.served(key)).toEqual(await s.draft(key))
      })

      test(`one field, and a name, kept of an item taken whole (${type})`, async () => {
        const { s, key, file } = await edited(type)
        await s.take(file, {
          resolveAll: undefined,
          resolutions: {
            [key]: { '*': 'take-bundle', '@name': 'keep-local', intro: 'keep-local' },
          },
        })
        expect(await s.draft(key)).toEqual({ ...HERE, title: 'File title' })
      })
    }

    test('everything left out, but for one item', async () => {
      const { s, key, file } = await edited()
      const other = await s.make('plain', { name: 'Other', title: 'Here only' })
      await s.take(file, { resolveAll: 'skip', resolutions: { [key]: { '*': 'take-bundle' } } })
      expect(await s.draft(key)).toEqual(FILE)
      expect(await s.draft(other)).toEqual({ name: 'Other', title: 'Here only' })
    })

    test('nothing the file alone changed is taken from an item kept whole', async () => {
      const s = await importingSite(way)
      const key = await s.make('plain', { name: 'Item', title: 'First' })
      await s.take(await s.file(), {}, true)
      await s.save(key, { title: 'Second' })
      await s.publish(key)
      const file = await s.file()
      await s.save(key, { title: 'First' })
      await s.publish(key)
      await s.take(file, { resolveAll: 'keep-local' }, true)
      expect(await s.draft(key)).toEqual({ name: 'Item', title: 'First' })
    })

    test('a place kept, and one taken', async () => {
      const s = await importingSite(way)
      const [news, blog] = [
        await s.make('plain', { name: 'News' }),
        await s.make('plain', { name: 'Blog' }),
      ]
      const story = await s.make('plain', { name: 'Story', title: 'File' }, { parent: news })
      const file = await s.packageOf([news, story])
      await s.misplace(story, blog)
      await s.save(story, { title: 'Here' })
      await s.publish(story)
      await s.take(file, { resolutions: { [story]: { '@parent': 'keep-local' } } })
      expect(await s.names('plain', blog)).toEqual(['Story'])
      expect(await s.draft(story)).toEqual({ name: 'Story', title: 'File' })
      await s.take(file, {
        resolveAll: 'keep-local',
        resolutions: { [story]: { '@parent': 'take-bundle' } },
      })
      expect(await s.names('plain', news)).toEqual(['Story'])
    })

    test('a page kept whole stays unpublished', async () => {
      const s = await importingSite(way)
      const key = await s.make('plain', { name: 'Item', title: 'Text' })
      const file = await s.file()
      await s.unpublish(key)
      await s.take(file, { resolveAll: 'keep-local' }, true)
      expect(await s.live(key)).toEqual([])
    })

    test('one kept but for a field keeps who may see it, its times and that it is down', async () => {
      const s = await importingSite(way)
      const login = await s.make('plain', { name: 'Login' })
      const pages = [
        await s.make('plain', { name: 'Up', title: 'File' }),
        await s.make('plain', { name: 'Down', title: 'File' }),
      ]
      const [up, down] = pages as [string, string]
      for (const key of pages)
        await s.access.put(key, {
          loginNode: login,
          errorNode: login,
          memberGroups: ['Gold'],
          memberUserNames: [],
        })
      await s.schedule(up, new Date('2031-01-01T00:00:00Z'))
      const file = await s.file()
      for (const key of pages) {
        await s.access.remove(key)
        await s.save(key, { title: 'Here' })
        await s.publish(key)
      }
      const until = new Date('2032-02-02T00:00:00Z')
      await s.schedule(up, until)
      await s.unpublish(down)
      await s.take(file, {
        resolveAll: 'keep-local',
        resolutions: Object.fromEntries(pages.map((key) => [key, { title: 'take-bundle' }])),
      })
      for (const key of pages) {
        expect((await s.draft(key))?.title).toBe('File')
        expect(await s.access.ruleOf(key)).toBeNull()
      }
      expect((await s.served(up))?.title).toBe('File')
      expect(await s.live(down)).toEqual([])
      expect(
        (await s.times(up)).map((t) => new Date(t.unpublishTime as string).toISOString()),
      ).toEqual([until.toISOString()])
    })

    test('a replace leaves what an answer keeps, or leaves out', async () => {
      const s = await importingSite(way)
      const keys: string[] = []
      for (const name of ['Kept', 'Left', 'Field', 'Taken'])
        keys.push(await s.make('plain', { name, title: 'File' }))
      const [kept, left, field, taken] = keys as [string, string, string, string]
      const file = await s.file()
      for (const key of keys) {
        await s.save(key, { title: 'Here', intro: 'Here' })
        await s.publish(key)
      }
      await s.take(file, {
        replace: 'replace',
        resolutions: {
          [kept]: { '*': 'keep-local' },
          [left]: { '*': 'skip' },
          [field]: { intro: 'keep-local' },
        },
      })
      const here = { title: 'Here', intro: 'Here' }
      expect(await s.draft(kept)).toEqual({ name: 'Kept', ...here })
      expect(await s.draft(left)).toEqual({ name: 'Left', ...here })
      expect(await s.draft(field)).toEqual({ name: 'Field', title: 'File', intro: 'Here' })
      expect(await s.draft(taken)).toEqual({ name: 'Taken', title: 'File' })
    })

    test('an answer that names nothing in the file is refused by name', async () => {
      const { s, key, file } = await edited()
      const nobody = crypto.randomUUID()
      for (const [asked, named] of [
        [{ [nobody]: { '*': 'skip' } }, nobody],
        [{ [key]: { titel: 'keep-local' } }, `${key}/titel`],
        [{ [key]: { 'title@fr-FR': 'keep-local' } }, `${key}/title@fr-FR`],
      ] as const) {
        const result = await contentImport(s.h.server.config, {
          bundle: file,
          backupTaken: true,
          resolutions: asked as never,
          server: s.h.server,
          stage: async () => {
            throw new Error('It was staged.')
          },
        })
        expect(result.runId).toBeUndefined()
        expect(result.check.outstanding.map((f) => f.message).join('\n')).toContain(named)
      }
      expect(await s.draft(key)).toEqual(HERE)
    })
  })

describe(`what a check advises (story 979, ${dialectUnderTest})`, () => {
  test('a move refused here goes on with the answer advised', async () => {
    const s = await importingSite('straight to Main')
    const news = await s.make('plain', { name: 'News' })
    const story = await s.make('plain', { name: 'Story' })
    await s.take(await s.packageOf([news, story]))
    const { set } = readBundle(await s.packageOf([news, story]), s.h.server.config.siteDir)
    const moved = {
      ...set,
      nodes: set.nodes.map((n) => (n.key === story ? { ...n, parent: news } : n)),
    }
    const typesAfter = new Map([['plain', { name: 'Plain', allowAtRoot: true, allowChildren: [] }]])
    const check = (resolutions: CheckOptions['resolutions'] = {}) =>
      checkBundle(s.db, moved, { typesAfter, resolutions })
    const refused = (await check()).outstanding
    expect(refused.map((f) => f.code)).toEqual(['move-refused'])
    expect(resolutionsFor('move-refused').join()).toContain('/@parent=keep-local')
    expect(choicesFor(refused[0] as (typeof refused)[number])).toContainEqual({
      handle: '@parent',
      resolution: 'keep-local',
    })
    expect((await check({ [story]: { '@parent': 'keep-local' } })).outstanding).toEqual([])
  })

  test('a value that points at nothing goes on with each answer advised', async () => {
    const s = await importingSite('straight to Main')
    const item = await s.make('plain', { name: 'Item', title: 'Text' })
    const { set } = readBundle(await s.packageOf([item]), s.h.server.config.siteDir)
    await s.save(item, { title: 'Here' })
    const missing = crypto.randomUUID()
    const pointing = {
      manifest: {
        ...set.manifest,
        dependencies: {
          ...set.manifest.dependencies,
          expected: [{ key: missing, objectType: '', name: 'Gone', why: 'referenced by a value' }],
        },
      },
      nodes: set.nodes.map((n) => ({
        ...n,
        values: n.values.map((v) => ({ ...v, references: [missing] })),
      })),
    }
    const check = (resolutions: CheckOptions['resolutions'] = {}) =>
      checkBundle(s.db, pointing, { resolutions })
    const refused = (await check()).outstanding
    expect(refused.map((f) => f.code).sort()).toEqual([
      'local-edit',
      'missing-dependency',
      'unresolved-reference',
    ])
    const choices = choicesFor(refused.find((f) => f.code === 'unresolved-reference') as never)
    expect(choices.map((c) => c.resolution)).toEqual(['take-bundle', 'skip'])
    for (const { handle, resolution } of [
      ...choices,
      { handle: 'title', resolution: 'keep-local' as const },
    ])
      expect((await check({ [item]: { [handle]: resolution } })).outstanding).toEqual([])
  })
})
