/**
 * Story 023's exit, through the API: an image uploaded to Media, picked on a page
 * and published, renders as a resized crop the media route serves. Plus the
 * gallery form, rich text links and images, and the Image Cropper's crops.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository, queryFor } from '@crombolo/data'
import { PublishedCache } from '@crombolo/render'
import { siteMediaTypeFiles } from '@crombolo/schema'
import { createPublishedContentSource, decodePng, encodePng } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const ARTICLE = `import {
  imageMediaPicker,
  multipleMediaPicker,
  pageType,
  richtext,
} from '@crombolo/crombolo/schema'
import { coverCropper } from '../../components/data-types/coverCropper.type.ts'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  get allowChildren() {
    return [article]
  },
  properties: {
    hero: { type: imageMediaPicker, name: 'Hero' },
    gallery: { type: multipleMediaPicker, name: 'Gallery' },
    body: { type: richtext, name: 'Body' },
    cover: { type: coverCropper, name: 'Cover' },
  },
})
`

const COVER_CROPPER = `import { dataType } from '@crombolo/crombolo/schema'

export const coverCropper = dataType({
  name: 'Cover cropper',
  editor: 'Umbraco.ImageCropper',
  editorUi: 'Umb.PropertyEditorUi.ImageCropper',
  config: { crops: [{ alias: 'thumb', width: 4, height: 4 }] },
})
`

const VIEW = `export default async function Article({ model }) {
  const hero = await model.value('hero')
  const gallery = await model.media('gallery')
  return (
    <main>
      <img class="hero" src={hero?.cropUrl({ width: 4, height: 4 })} alt={hero?.name} />
      <ul>{gallery.map((m) => <li>{m.name}={m.url}</li>)}</ul>
      <div class="body">{model.html('body')}</div>
      <img class="cover" src={model.value('cover')?.cropUrl('thumb')} />
    </main>
  )
}
`

/** 16×8: red on the left half, green on the right. */
const halves = () => {
  const data = new Uint8Array(16 * 8 * 4)
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 16; x++)
      data.set(x < 8 ? [255, 0, 0, 255] : [0, 255, 0, 255], (y * 16 + x) * 4)
  return encodePng({ width: 16, height: 8, data }) as Uint8Array<ArrayBuffer>
}

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'media-render-'))
  dirs.push(root)
  writeFiles(root, {
    ...siteMediaTypeFiles(),
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/article.type.ts': ARTICLE,
    'components/content-types/article.tsx': VIEW,
    'components/data-types/coverCropper.type.ts': COVER_CROPPER,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      deliveryApi: { enabled: true },
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('article'))?.key as string

  const upload = async (name: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([halves()], name))
    await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
    return id
  }
  const image = async (name: string, focalPoint: { left: number; top: number } | null = null) => {
    const response = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: null,
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '', temporaryFileId: await upload(`${name}.png`), crops: [], focalPoint },
        },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    const key = response.headers.get('umb-generated-resource') as string
    const media = await h.json<{ values: Array<{ alias: string; value: { src: string } }> }>(
      `${V1}/media/${key}`,
    )
    return { key, src: media.values.find((v) => v.alias === 'umbracoFile')?.value.src as string }
  }
  const page = async (name: string, values: Record<string, unknown>) => {
    const response = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: Object.entries(values).map(([alias, value]) => ({
        alias,
        culture: null,
        segment: null,
        value,
      })),
      variants: [{ culture: null, segment: null, name }],
    })
    if (response.status !== 201)
      throw new Error(`create ${response.status}: ${await response.text()}`)
    const key = response.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    return key
  }
  return { h, image, page, upload }
}

const pick = (mediaKey: string, extra: Record<string, unknown> = {}) => ({
  key: crypto.randomUUID(),
  mediaKey,
  mediaTypeAlias: 'Image',
  crops: [],
  focalPoint: null,
  ...extra,
})

describe('media on pages', () => {
  test('a picked image renders as a resized crop around its focal point, which the media route serves', async () => {
    aboutMain('1119')
    const { h, image, page, upload } = await site()
    // The focal point is on the green half
    const hero = await image('Hero', { left: 0.9, top: 0.5 })
    const other = await image('Other')
    const about = await page('About', {})
    await page('Home', {
      hero: [pick(hero.key)],
      gallery: [pick(other.key), pick(hero.key)],
      body: {
        markup: `<p><a href="/{localLink:${about}}" type="document">About</a> <a href="/{localLink:${crypto.randomUUID()}}" type="document">Gone</a> <img src="${hero.src}" alt="hero" /></p>`,
        blocks: null,
      },
      cover: {
        src: '',
        temporaryFileId: await upload('cover.png'),
        crops: [
          { alias: 'thumb', width: 4, height: 4, coordinates: { x1: 0, y1: 0, x2: 0.5, y2: 0 } },
        ],
        focalPoint: null,
      },
    })

    // About was created first, so it is the site root; Home is a second root
    const home = await (await h.call('/home')).text()
    const heroUrl = /class="hero" src="([^"]+)"/.exec(home)?.[1]?.replaceAll('&amp;', '&') as string
    // With the media item's update date as the cache buster (story 199).
    expect(heroUrl).toMatch(
      new RegExp(`^${hero.src}\\?rxy=0\\.9%2C0\\.5&width=4&height=4&rnd=[0-9a-z]+$`),
    )
    expect(home).toContain('alt="Hero"')
    expect(home).toContain(`<li>Other=${other.src}</li><li>Hero=${hero.src}</li>`)
    // Rich text: local links resolve, a dead one goes nowhere, images stay
    expect(home).toContain('<a href="/" type="document">About</a>')
    expect(home).toContain('<a href="#" type="document">Gone</a>')
    expect(home).toContain(`<img src="${hero.src}" alt="hero" />`)

    // The crop the page asked for: 4×4, from the green side
    const served = await h.call(heroUrl)
    expect(served.status).toBe(200)
    const pixels = decodePng(new Uint8Array(await served.arrayBuffer()))
    expect([pixels.width, pixels.height]).toEqual([4, 4])
    expect(Array.from(pixels.data.subarray(0, 3)).map((c) => Math.round(c / 16))).toEqual([
      0, 16, 0,
    ])

    // The cropper's named crop: the stored coordinates trim the right half, so it is red
    const coverUrl = /class="cover" src="([^"]+)"/
      .exec(home)?.[1]
      ?.replaceAll('&amp;', '&') as string
    expect(coverUrl).toMatch(/\?cc=0%2C0%2C0\.5%2C0&width=4&height=4&rnd=[0-9a-z]+$/)
    const cover = decodePng(new Uint8Array(await (await h.call(coverUrl)).arrayBuffer()))
    expect(Array.from(cover.data.subarray(0, 3)).map((c) => Math.round(c / 16))).toEqual([16, 0, 0])

    // Trashed media drops out of the page
    await h.put(`${V1}/media/${other.key}/move-to-recycle-bin`, {})
    expect(await (await h.call('/home')).text()).toContain(`<ul><li>Hero=${hero.src}</li></ul>`)
  })
})

describe('crops in the Delivery API', () => {
  test('a pick’s own crop and focal point win over the media’s; a cropper gives its own', async () => {
    const { h, page, upload } = await site()
    const made = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: null,
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: {
            src: '',
            temporaryFileId: await upload('hero.png'),
            crops: [
              {
                alias: 'thumb',
                width: 4,
                height: 4,
                coordinates: { x1: 0.1, y1: 0, x2: 0, y2: 0 },
              },
              { alias: 'wide', width: 8, height: 2, coordinates: null },
            ],
            focalPoint: { left: 0.2, top: 0.3 },
          },
        },
      ],
      variants: [{ culture: null, segment: null, name: 'Hero' }],
    })
    expect(made.status).toBe(201)
    const hero = made.headers.get('umb-generated-resource') as string
    const own = { x1: 0, y1: 0, x2: 0.5, y2: 0 }
    const key = await page('Home', {
      hero: [
        pick(hero, {
          crops: [{ alias: 'thumb', width: 4, height: 4, coordinates: own }],
          focalPoint: { left: 0.9, top: 0.5 },
        }),
      ],
      gallery: [pick(hero)],
      cover: {
        src: '',
        temporaryFileId: await upload('cover.png'),
        crops: [{ alias: 'thumb', width: 4, height: 4, coordinates: own }],
        focalPoint: { left: 0.4, top: 0.6 },
      },
    })

    const response = await h.server.fetch(
      new Request(`http://localhost/umbraco/delivery/api/v2/content/item/${key}`),
    )
    expect(response.status).toBe(200)
    type Crop = { alias: string; width: number; height: number; coordinates: unknown }
    type Picked = { id: string; name: string; url: string; focalPoint: unknown; crops: Crop[] }
    const { properties } = (await response.json()) as {
      properties: {
        hero: Picked[]
        gallery: Picked[]
        cover: { url: string; focalPoint: unknown; crops: Crop[] }
      }
    }

    expect(properties.hero).toHaveLength(1)
    expect(properties.hero[0]).toMatchObject({ id: hero, name: 'Hero' })
    expect(properties.hero[0]?.focalPoint).toEqual({ left: 0.9, top: 0.5 })
    expect(properties.hero[0]?.crops).toEqual([
      { alias: 'thumb', width: 4, height: 4, coordinates: own },
      { alias: 'wide', width: 8, height: 2, coordinates: null },
    ])
    // A pick with nothing of its own takes the media's.
    expect(properties.gallery[0]?.focalPoint).toEqual({ left: 0.2, top: 0.3 })
    expect(properties.gallery[0]?.crops[0]?.coordinates).toEqual({ x1: 0.1, y1: 0, x2: 0, y2: 0 })

    expect(properties.cover.url).toMatch(/\/media\/.+\/cover\.png$/)
    expect(properties.cover.focalPoint).toEqual({ left: 0.4, top: 0.6 })
    expect(properties.cover.crops).toEqual([
      { alias: 'thumb', width: 4, height: 4, coordinates: own },
    ])
  })
})

describe('media cached apart from the pages (story 197)', () => {
  test('a saved, moved or trashed item is dropped from the media cache, and the pages are not rebuilt', async () => {
    aboutMain('1119')
    const { h, image, page } = await site()
    const hero = await image('Hero')
    const other = await image('Other')
    await page('Home', { hero: [pick(hero.key)], gallery: [pick(other.key), pick(hero.key)] })
    expect(await (await h.call('/')).text()).toContain('alt="Hero"')
    const built = h.server.cache.served()?.builtAt
    const media = h.server.cache.media
    expect(media?.stats().items).toBe(2)

    // Renamed: the page shows the new name, from the same page snapshot
    const read = await h.json<{ values: unknown[] }>(`${V1}/media/${hero.key}`)
    expect(
      (
        await h.put(`${V1}/media/${hero.key}`, {
          values: read.values,
          variants: [{ culture: null, segment: null, name: 'Harbour' }],
        })
      ).status,
    ).toBe(200)
    expect(media?.stats().items).toBe(1)
    expect(await (await h.call('/')).text()).toContain('alt="Harbour"')
    expect(h.server.cache.served()?.builtAt).toBe(built)

    // Trashed: it drops out of the page, still without a rebuild
    await h.put(`${V1}/media/${other.key}/move-to-recycle-bin`, {})
    expect(await (await h.call('/')).text()).toContain(`<ul><li>Harbour=${hero.src}</li></ul>`)
    expect(h.server.cache.served()?.builtAt).toBe(built)
  })

  test('the page snapshot holds no media, and builds the same however large the library', async () => {
    const { h, image, page } = await site()
    await page('Home', {})
    const statements = async () => {
      const seen: string[] = []
      const db = h.server.db
      const counting = {
        ...db,
        get q(): typeof db.q {
          return queryFor(this as unknown as typeof db)
        },
        query: (sql: string, params?: unknown[]) => {
          seen.push(sql)
          return db.query(sql, params)
        },
        readSnapshot: <T>(fn: (reader: typeof db) => Promise<T>) =>
          db.readSnapshot((reader) =>
            fn({
              ...reader,
              get q() {
                return queryFor(this)
              },
              query: (sql: string, params?: unknown[]) => {
                seen.push(sql)
                return reader.query(sql, params)
              },
            }),
          ),
      }
      const cache = new PublishedCache(createPublishedContentSource(counting as typeof db))
      const snapshot = await cache.snapshot()
      expect('media' in snapshot).toBe(false)
      return seen.length
    }
    const before = await statements()
    for (let n = 0; n < 5; n++) await image(`Extra ${n}`)
    expect(await statements()).toBe(before)
  })

  test('a file is found through its address in the media cache, and its type decides how long it is kept', async () => {
    const { h, image } = await site()
    const hero = await image('Hero')
    await h.put(`/crombolo/crombolo/api/media-access/${hero.key}`, {
      item: { readPolicy: 'public', writePolicy: 'none' },
    })
    const response = await h.call(hero.src)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('max-age')
    expect(h.server.cache.media?.stats().items).toBe(1)
  })
})

describe('a rich text image follows its media item (story 355)', () => {
  test('an image whose file was replaced renders from the new file, its query kept', async () => {
    aboutMain('1119')
    const { h, image, page, upload } = await site()
    const hero = await image('Hero')
    const udi = `umb://media/${hero.key.replaceAll('-', '')}`
    await page('Home', {
      body: {
        markup: `<p><img src="${hero.src}" alt="hero" data-udi="${udi}" /><img src="${hero.src}?width=200" alt="small" data-udi="${udi}" /></p>`,
        blocks: null,
      },
    })
    expect(await (await h.call('/')).text()).toContain(`src="${hero.src}"`)

    // The back office's Replace: a new upload into the same item.
    const read = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/media/${hero.key}`,
    )
    const temporaryFileId = await upload('harbour.png')
    const replaced = await h.put(`${V1}/media/${hero.key}`, {
      values: read.values.map((v) =>
        v.alias === 'umbracoFile' ? { ...v, value: { src: '', temporaryFileId, crops: [] } } : v,
      ),
      variants: [{ culture: null, segment: null, name: 'Hero' }],
    })
    expect(replaced.status).toBe(200)
    const after = await h.json<{ values: Array<{ alias: string; value: { src: string } }> }>(
      `${V1}/media/${hero.key}`,
    )
    const src = after.values.find((v) => v.alias === 'umbracoFile')?.value.src as string
    expect(src).not.toBe(hero.src)
    expect(src).toEndWith('harbour.png')

    const home = await (await h.call('/')).text()
    expect(home).toContain(`<img src="${src}" alt="hero" data-udi="${udi}" />`)
    expect(home).toContain(`<img src="${src}?width=200" alt="small" data-udi="${udi}" />`)
    expect(home).not.toContain(hero.src)
    expect((await h.call(src)).status).toBe(200)
    // The earlier file is its version's (story 846): for whoever may open the item, and no visitor.
    expect((await h.call(hero.src)).status).toBe(200)
    const visited = await h.server.fetch(new Request(`http://localhost${hero.src}`))
    expect(visited.status).toBe(404)
  })

  test('an image whose item is gone keeps the address it was saved with', async () => {
    const { h, page } = await site()
    const gone = crypto.randomUUID().replaceAll('-', '')
    await page('Home', {
      body: {
        markup: `<p><img src="/media/old/x.png" alt="x" data-udi="umb://media/${gone}" /></p>`,
        blocks: null,
      },
    })
    expect(await (await h.call('/')).text()).toContain('<img src="/media/old/x.png" alt="x"')
  })
})
