/**
 * Story 581: a media item's files in each language among a site's content files, read,
 * written and applied: `bottle.jpg`, `bottle.de-DE.jpg` and `bottle.jpg.ts`.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { NodeRepository } from '@crombolo/data'
import { definitionPlaces, loadSchemaDirectory } from '@crombolo/schema'
import { compileSeed, exportSeed, MediaFileStore, mediaStoreFor, seedKey } from '@crombolo/server'
import type { BundleFile, BundleNode } from '@crombolo/transfer'
import { beside, dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import { type BrochureType, DE, EN, FR, picture } from './support/media-languages.ts'
import { type MovingSite, movingSite } from './support/media-moves.ts'

const open: MovingSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
afterAll(dropBesides, 120_000)
const site = async (type: BrochureType = { varies: true }, languages?: never) => {
  const s = await beside(() => movingSite(type, languages), open.length)
  open.push(s)
  const media = join(s.root, 'content', 'media')
  const put = (files: Record<string, string | Uint8Array>) => {
    for (const [path, held] of Object.entries(files)) {
      mkdirSync(dirname(join(media, path)), { recursive: true })
      writeFileSync(join(media, path), held)
    }
  }
  const compile = () => compileSeed(s.db, s.config)
  const apply = async (options: Parameters<typeof s.bring>[1] = {}) => {
    const build = await compile()
    expect(build.findings).toEqual([])
    const result = await s.bring(s.written(build.files as BundleFile[]), options)
    expect([result.problems, result.check.outstanding]).toEqual([[], []])
    return result
  }
  const writeOut = async (dir = s.root, over = false) => {
    if (!over) rmSync(join(dir, 'content'), { recursive: true, force: true })
    await exportSeed(s.db, dir, {
      pages: [],
      media: true,
      typescript: definitionPlaces(
        loadSchemaDirectory(join(s.root, 'schema'), { componentsDir: join(s.root, 'components') }),
        { schemaDir: join(s.root, 'schema'), componentsDir: join(s.root, 'components') },
      ),
      files: new MediaFileStore(await mediaStoreFor(s.config)),
    })
    const root = join(dir, 'content', 'media')
    return existsSync(root) ? readdirSync(root, { recursive: true, encoding: 'utf8' }).sort() : []
  }
  return { ...s, media, put, compile, apply, writeOut }
}
type Site = Awaited<ReturnType<typeof site>>
const sidecar = (body: string) =>
  `import { media } from '@crombolo/crombolo/content'
import { brochure } from '../../components/media-types/brochure.type.ts'

export default media(brochure, ${body})
`

const node = (build: { set?: { nodes: BundleNode[] } | undefined }, path: string) =>
  build.set?.nodes.find((n) => n.key === seedKey(`media/${path}`)) as BundleNode
const files = (n: BundleNode) =>
  Object.fromEntries(
    n.values.flatMap((v) =>
      v.property === 'umbracoFile'
        ? [[v.culture ?? 'all', ((v.value as { src: string }).src ?? v.value).split('/').at(-1)]]
        : [],
    ),
  )
const names = (n: BundleNode) =>
  Object.fromEntries(n.variants.map((v) => [v.culture ?? 'all', v.name]))

describe(`media in languages as content files (${dialectUnderTest})`, () => {
  test('written out again once it was renamed, its files in each language are under the new name alone', async () => {
    const s = await site()
    const key: string = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'bottle.png', { body: picture(16, 8) }),
      await s.file(DE, 'flasche.png', { body: picture(8, 16) }),
    ])
    await s.writeOut()
    // What an earlier export wrote, under another name.
    for (const path of ['bottle.de-DE.png', 'bottle.png']) {
      s.put({ [path.replace('bottle', 'old')]: readFileSync(join(s.media, path)) })
      rmSync(join(s.media, path))
    }
    rmSync(join(s.media, 'bottle.png.ts'))
    s.put({ 'old.png.ts': sidecar(`{ key: '${key}' }`) })
    const now = ['bottle.de-DE.png', 'bottle.png', 'bottle.png.ts'].sort()
    expect(await s.writeOut(s.root, true)).toEqual(now)
  })

  test('written out and applied to another site, each language is as it was, and again unchanged', async () => {
    const [from, to] = [await site(), await site()]
    const key: string = await from.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await from.file(EN, 'bottle.png', {
        body: picture(16, 8),
        focalPoint: { left: 0.25, top: 0.5 },
      }),
      await from.file(DE, 'flasche.png', {
        body: picture(8, 16),
        focalPoint: { left: 0.75, top: 0.5 },
      }),
      ...from.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
      ...from.text('credit', 'Ada'),
    ])
    await from.done(
      await from.h.put(`/umbraco/management/api/v1/language/${EN}`, {
        name: 'English',
        isDefault: true,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
    const german = await from.create({ [DE]: 'Nur' }, [
      await from.file(DE, 'nur.png', { body: picture(4, 4) }),
    ])
    const listed = await from.writeOut()
    expect(listed).toEqual(
      ['bottle.de-DE.png', 'bottle.png', 'bottle.png.ts', 'nur.de-DE.png', 'nur.png.ts'].sort(),
    )
    for (const path of listed) to.put({ [path]: readFileSync(join(from.media, path)) })
    await to.apply()
    expect(await to.whole(key)).toEqual(await from.whole(key))
    expect(await to.whole(german)).toEqual(await from.whole(german))
    expect((await to.apply()).check.counts).toMatchObject({ update: 0, create: 0 })
    // And out of that one, the same files again.
    expect(await to.writeOut()).toEqual(listed)
    expect(readFileSync(join(to.media, 'bottle.de-DE.png'))).toEqual(
      readFileSync(join(from.media, 'bottle.de-DE.png')),
    )
  }, 40_000)

  test('where another language is the default, a file is still the language it was', async () => {
    const [from, to] = [await site(), await site()]
    await to.done(
      await to.h.put(`/umbraco/management/api/v1/language/${DE}`, {
        name: 'German',
        isDefault: true,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
    const key = await from.create({ [EN]: 'Hours' }, [await from.file(EN, 'hours.png')])
    for (const path of await from.writeOut())
      to.put({ [path]: readFileSync(join(from.media, path)) })
    await to.apply()
    expect(await to.whole(key)).toEqual(await from.whole(key))
  }, 40_000)

  test('names taken from the files where no sidecar gives them, and values under a language', async () => {
    const s = await site()
    s.put({
      'cove.png': picture(8, 8),
      'cove.de-DE.png': picture(4, 8),
      'cove.png.ts': sidecar(`{
  name: 'The cove',
  focalPoint: { left: 0.1, top: 0.2 },
  values: { altText: 'A cove', 'de-DE': { altText: 'Eine Bucht' } },
}`),
      'only.fr-fr.png': picture(3, 3),
      'only.png.ts': sidecar('{}'),
    })
    const build = await s.compile()
    expect(build.findings).toEqual([])
    const cove = node(build, 'cove.png')
    expect(names(cove)).toEqual({ [EN]: 'The cove', [DE]: 'The cove' })
    expect(files(cove)).toEqual({ [EN]: 'cove.png', [DE]: 'cove.de-DE.png' })
    const only = node(build, 'only.png')
    expect([names(only), files(only)]).toEqual([{ [FR]: 'only.png' }, { [FR]: 'only.fr-fr.png' }])
    expect(build.set?.manifest.blobs.map((b) => b.culture ?? '').sort()).toEqual([DE, EN, FR])
    await s.apply()
    const { values } = await s.whole(cove.key)
    expect([values[`altText@${EN}`], values[`altText@${DE}`]]).toEqual(['A cove', 'Eine Bucht'])
  })

  test('a language taken from or added to the files between two applies', async () => {
    const s = await site()
    s.put({
      'cove.png': picture(8, 8),
      'cove.de-DE.png': picture(4, 8),
      'cove.png.ts': sidecar('{}'),
    })
    const key = seedKey('media/cove.png')
    await s.apply()
    const german = await s.hash(await s.src(key, DE))
    // An apply never deletes, a language no more than an item.
    rmSync(join(s.media, 'cove.de-DE.png'))
    await s.apply()
    expect((await s.held(key)).names).toEqual({ [EN]: 'cove.png', [DE]: 'cove.png' })
    expect(await s.hash(await s.src(key, DE))).toBe(german)
    s.put({ 'cove.fr-FR.png': picture(5, 5), 'cove.de-DE.png': picture(6, 6) })
    // German is here and not from the last apply: whose it is to be is asked, as of any value.
    await s.apply({ resolveAll: 'take-bundle' })
    expect(Object.keys((await s.held(key)).names).sort()).toEqual([DE, EN, FR])
    expect(await s.hash(await s.src(key, DE))).not.toBe(german)
  }, 40_000)

  test('what cannot be told is a finding, naming the file', async () => {
    const s = await site({ varies: true }, [DE] as never)
    s.put({
      'cove.png': picture(8, 8),
      'cove.png.ts': sidecar('{}'),
      'cove.fr-FR.png': picture(8, 8),
      'cove.zh-Hant-TW.png': picture(8, 8),
      'cove.de-DE.png': picture(8, 8),
      'cove.de-DE.gif': picture(8, 8),
      'two.png': picture(8, 8),
      'two.png.ts': sidecar('{}'),
      'two.gif': picture(8, 8),
      'two.gif.ts': sidecar('{}'),
      'two.de-DE.jpg': picture(8, 8),
      'gone.png.ts': sidecar('{}'),
    })
    const { findings } = await s.compile()
    expect(findings.map((f) => [f.file, f.code]).sort()).toEqual([
      ['content/media/cove.de-DE.png', 'duplicate-language'],
      ['content/media/cove.fr-FR.png', 'language-missing'],
      ['content/media/cove.zh-Hant-TW.png', 'language-missing'],
      ['content/media/gone.png.ts', 'orphan-sidecar'],
      ['content/media/two.de-DE.jpg', 'which-item'],
    ])
  })

  test('a file name that only looks like a language’s is its own item', async () => {
    const s = await site()
    s.put({
      'jquery.min.png': picture(8, 8),
      'jquery.png': picture(8, 8),
      'jquery.png.ts': sidecar('{}'),
      // One with a sidecar of its own, as an export always writes.
      'cove.png': picture(8, 8),
      'cove.png.ts': sidecar('{}'),
      'cove.de-DE.png': picture(8, 8),
      'cove.de-DE.png.ts': sidecar('{}'),
    })
    const build = await s.compile()
    expect(build.findings).toEqual([])
    expect(build.counts.media).toBe(4)
    expect(files(node(build, 'cove.png'))).toEqual({ all: 'cove.png' })

    const plain = await site({ varies: false })
    plain.put({
      'cove.png': picture(8, 8),
      'cove.png.ts': sidecar('{}'),
      'cove.de-DE.png': picture(8, 8),
    })
    const as = await plain.compile()
    expect([as.findings, as.counts.media]).toEqual([[], 2])
  })

  test('items that would share a language’s file name are written apart', async () => {
    const [from, to] = [await site(), await site()]
    const keys = [
      await from.create({ [EN]: 'One', [DE]: 'Eins' }, [
        await from.file(EN, 'cove.png', { body: picture(1, 2) }),
        await from.file(DE, 'cove.png', { body: picture(2, 1) }),
      ]),
      await from.create({ [EN]: 'Two' }, [
        await from.file(EN, 'cove.de-DE.png', { body: picture(3, 1) }),
      ]),
      await from.create({ [EN]: 'Three', [DE]: 'Drei' }, [
        await from.file(EN, 'cove.png', { body: picture(3, 2) }),
      ]),
    ]
    const listed = await from.writeOut()
    for (const path of listed) to.put({ [path]: readFileSync(join(from.media, path)) })
    await to.apply()
    for (const key of keys) expect(await to.whole(key)).toEqual(await from.whole(key))
  }, 40_000)

  test('media in no language is written as it was', async () => {
    const s = await site({ varies: false })
    const key = await s.create('Hours', [
      await s.file(null, 'hours.png', { focalPoint: { left: 0.5, top: 0.25 } }),
    ])
    expect(await s.writeOut()).toEqual(['hours.png', 'hours.png.ts'])
    const text = readFileSync(join(s.media, 'hours.png.ts'), 'utf8')
    expect(text).toContain("name: 'Hours'")
    expect(text).toMatch(/focalPoint: \{ left: 0\.5, top: 0\.25 \}/)
    expect((await new NodeRepository(s.db).byKey(key))?.text).toBe('Hours')
  })
})

export type { Site }
