/**
 * Story 581: a site or a selection of it in a bundle, with every language's file, names and
 * values: there and back, from a release before, and to a site whose types or languages differ.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ImportStagingRefused } from '@crombolo/server'
import { type ContentSet, loadBundle } from '@crombolo/transfer'
import { inItsLanguages } from '../packages/server/src/change-transfer.ts'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { type BrochureType, DE, EN, FR, picture } from './support/media-languages.ts'
import { type MovingSite, movingSite } from './support/media-moves.ts'
import { publishedAs, undone } from './support/undone.ts'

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

/** A brochure in English and German, a file and words of its own in each. */
const brochure = async (s: MovingSite) =>
  s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
    await s.file(EN, 'en.png', {
      body: picture(16, 8),
      focalPoint: { left: 0.2, top: 0.3 },
    }),
    await s.file(DE, 'de.png', { body: picture(8, 16) }),
    ...s.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
    ...s.text('credit', 'Ada'),
  ])

/** The bundle as a release before 0.113.0 wrote it: one name, one file, for no language. */
const before = (set: ContentSet): ContentSet => ({
  manifest: {
    ...set.manifest,
    dependencies: {
      ...set.manifest.dependencies,
      schema: { ...set.manifest.dependencies.schema, languages: [] },
    },
    blobs: set.manifest.blobs
      .filter((blob) => blob.culture === EN)
      .map(({ culture: _, ...blob }) => blob),
  },
  nodes: set.nodes.map((node) => ({
    ...node,
    variants: node.variants.filter((v) => v.culture === EN).map((v) => ({ ...v, culture: null })),
    values: node.values.flatMap((v) =>
      v.culture === null ? [v] : v.culture === EN ? [{ ...v, culture: null }] : [],
    ),
  })),
})

/** Why nothing was staged. */
const refusedAs = async (bringing: Promise<unknown>): Promise<string> => {
  const error = await bringing.then(() => undefined).catch((thrown: unknown) => thrown)
  expect(error).toBeInstanceOf(ImportStagingRefused)
  return ((error as ImportStagingRefused).items ?? []).join()
}

test('an item held once for every language is compared as each language reads it', () => {
  const value = (culture: string | null, value: unknown) => ({
    alias: 'width',
    culture,
    segment: null,
    value,
  })
  const state = (...values: ReturnType<typeof value>[]) => ({
    name: 'Hours',
    values,
    published: false,
  })
  const cases: Array<[ReturnType<typeof state>, ReturnType<typeof state>, unknown[]]> = [
    [
      state(value(null, 16)),
      state(value('en-US', 16), value('de-DE', 16)),
      [value('en-US', 16), value('de-DE', 16)],
    ],
    [
      state(value(null, 16)),
      state(value('en-US', 16), value('de-DE', 9)),
      [value('en-US', 16), value('de-DE', 16)],
    ],
    [state(value(null, 16)), state(value(null, 16)), [value(null, 16)]],
    [state(value('en-US', 16)), state(value('en-US', 16), value('de-DE', 9)), [value('en-US', 16)]],
    [state(value(null, 16)), state(), [value(null, 16)]],
  ]
  for (const [found, now, values] of cases)
    expect(inItsLanguages(found, now)).toEqual({ ...found, values } as never)
})

describe(`media in languages in a bundle (${dialectUnderTest})`, () => {
  test('a selection arrives with each language’s file, names and words, and comes back unchanged', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const key = await brochure(from)
    const dir = from.written(await from.mediaBundle([key]))
    const listed = JSON.parse(readFileSync(join(dir, 'media.json'), 'utf8')) as {
      files: Array<{ culture?: string; key: string }>
    }
    expect(listed.files.map((file) => file.culture).sort()).toEqual([DE, EN])
    expect(from.manifest(dir)?.formatVersion).toBe(11)
    const result = await to.bring(dir)
    expect(result.problems).toEqual([])
    expect(result.staged?.publishedToMain).toBeTruthy()
    expect(await to.whole(key)).toEqual(await from.whole(key))
    expect(await to.served(await to.src(key, DE))).toBe(200)
    const again = await to.bring(to.written(await to.mediaBundle([key])))
    expect(again.check.counts).toMatchObject({ unchanged: 1, update: 0, create: 0 })
  })

  test('a whole site does, open and sealed, as an addition and as a replacement', async () => {
    const from = await site(VARIES)
    const key = await brochure(from)
    const there = await from.whole(key)
    const passphrase = 'a passphrase long enough to use'
    const files = [
      { file: await from.siteFile(), options: { replaceFiles: true } },
      {
        file: await from.siteFile({ sealContent: true, passphrase }),
        options: { replaceFiles: true, passphrase },
      },
    ]
    for (const { file, options } of files) {
      const to = await site(VARIES, [DE])
      const added = await to.bring(await to.unpacked(file), options)
      expect([added.problems, added.check.outstanding]).toEqual([[], []])
      expect(await to.whole(key)).toEqual(there)
    }
    const to = await site({ varies: false }, [DE])
    const old = await to.create('Hours', [await to.file(null, 'old.png')])
    const replaced = await to.bring(await to.unpacked(files[0]?.file as string), {
      replace: 'replace',
    })
    expect([replaced.problems, replaced.check.outstanding]).toEqual([[], []])
    expect(await to.whole(key)).toEqual(there)
    expect(await to.read(old)).toMatchObject({ isTrashed: true })
  }, 40_000)

  test('a language there that a replacement lacks is taken away, and an addition leaves it', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const key = await brochure(from)
    await to.bring(from.written(await from.mediaBundle([key])))
    await to.save(key, { [FR]: 'Heures' }, [await to.file(FR, 'fr.png')])
    await from.save(key, { [EN]: 'Times' }, from.text('altText', { [EN]: 'Times' }))
    await to.bring(from.written(await from.mediaBundle([key])), { resolveAll: 'take-bundle' })
    expect((await to.held(key)).names).toEqual({ [EN]: 'Times', [DE]: 'Zeiten', [FR]: 'Heures' })
    const result = await to.bring(await to.unpacked(await from.siteFile()), {
      replace: 'replace',
    })
    expect(result.problems).toEqual([])
    expect((await to.held(key)).names).toEqual({ [EN]: 'Times', [DE]: 'Zeiten' })
    expect(await to.whole(key)).toEqual(await from.whole(key))
  }, 40_000)

  test('one from before 0.113.0 is the default language’s, its hash and format as they were', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const key = await brochure(from)
    const dir = from.written(await from.mediaBundle([key], before))
    expect(from.manifest(dir)?.formatVersion).toBe(10)
    expect(readFileSync(join(dir, 'media.json'), 'utf8')).not.toContain('culture')
    const result = await to.bring(dir)
    expect([result.problems, result.check.outstanding]).toEqual([[], []])
    const { names, values } = await to.whole(key)
    expect(names).toEqual({ [EN]: 'Hours' })
    expect(values[`altText@${EN}`]).toBe('Open')
    expect(values.credit).toBe('Ada')
    const there = await from.whole(key)
    expect(values[`umbracoFile@${EN}`]).toEqual(there.values[`umbracoFile@${EN}`])
    const again = await to.bring(dir)
    expect(again.check.counts).toMatchObject({ unchanged: 1, update: 0 })
  })

  test('media in no language is written as it was, whatever another site has', async () => {
    const [from, to] = [await site({ varies: false }), await site({ varies: false })]
    const key = await from.create('Hours', [await from.file(null, 'one.png')])
    const dir = from.written(await from.mediaBundle([key]))
    expect(from.manifest(dir)?.formatVersion).toBe(10)
    expect(readFileSync(join(dir, 'media.json'), 'utf8')).not.toContain('culture')
    await to.bring(dir)
    expect(await to.whole(key)).toEqual(await from.whole(key))
  })

  test('a site whose type does not vary refuses several languages, and takes one alone', async () => {
    const [from, to] = [await site(VARIES), await site({ varies: false })]
    const key = await brochure(from)
    const dir = from.written(await from.mediaBundle([key]))
    expect(await refusedAs(to.bring(dir, { resolveAll: 'take-bundle' }))).toContain(
      `is in ${DE}, ${EN}, and its media type does not vary by language here`,
    )
    const only = await from.create({ [EN]: 'Only' }, [await from.file(EN, 'only.png')])
    const taken = await to.bring(from.written(await from.mediaBundle([only])))
    expect([taken.problems, taken.check.outstanding]).toEqual([[], []])
    const { names, values } = await to.whole(only)
    expect(Object.keys(names)).toEqual(['all'])
    expect(Object.keys(values)).toContain('umbracoFile')
  })

  test('a language the site lacks is refused, naming it, and another default changes nothing', async () => {
    const from = await site(VARIES)
    const key = await brochure(from)
    const dir = from.written(await from.mediaBundle([key]))
    const lacking = await site(VARIES, [FR])
    expect(await refusedAs(lacking.bring(dir))).toContain(
      `is in ${DE}, a language this site does not have`,
    )
    const other = await site(VARIES)
    await other.done(
      await other.h.put(`/umbraco/management/api/v1/language/${DE}`, {
        name: 'German',
        isDefault: true,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
    await other.bring(dir)
    expect(await other.whole(key)).toEqual(await from.whole(key))
  })

  test('one language’s file missing is said, and one damaged on the way is refused', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const key = await brochure(from)
    const german = (await from.src(key, DE)).replace(/^\/media\//, '')
    const without = from.written(await from.mediaBundle([key], undefined, [german]))
    await expect(to.bring(without)).rejects.toThrow(german)
    const dir = from.written(await from.mediaBundle([key]))
    writeFileSync(join(dir, 'media', ...german.split('/')), 'not it')
    expect(loadBundle(dir).problems.length).toBeGreaterThan(0)
    await expect(to.bring(dir)).rejects.toThrow()
    expect((await to.send('GET', `/umbraco/management/api/v1/media/${key}`)).status).toBe(404)
  })

  test('an import undone takes away the language it added, and puts back the file it replaced', async () => {
    const [from, to] = [await site(VARIES), await site(VARIES)]
    const key = await from.create({ [EN]: 'Hours' }, [await from.file(EN, 'en.png')])
    await to.bring(from.written(await from.mediaBundle([key])))
    const was = await to.whole(key)
    await from.save(key, { [EN]: 'Times', [DE]: 'Zeiten' }, [
      await from.file(EN, 'new.png', { body: picture(4, 4) }),
      await from.file(DE, 'de.png'),
    ])
    const run = await to.bring(from.written(await from.mediaBundle([key])))
    expect(await to.whole(key)).toEqual(await from.whole(key))
    const taken = await publishedAs(to.h, run.staged?.workspace?.key as string)
    expect((await undone(to.h, taken)).left).toEqual([])
    expect(await to.whole(key)).toEqual(was)
  })
})
