/**
 * The Library section: Umbraco 18's Elements.
 *
 * An element is publishable, versioned content with no URL — so these cover the
 * document journey without the parts a route needs: create, save, publish and
 * unpublish, validation, copy and move, the recycle bin, versions and rollback,
 * the tree that mixes folders with elements, and what the create dialog reads to
 * decide which types it may offer.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_CONTENT_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { PublishedCache } from '@crombolo/render'
import { generateTypes, loadSchemaDirectory, validateSchemaSet } from '@crombolo/schema'
import { aboutMain } from './support/about-main.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { notShipped } from './support/shipped.ts'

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

/** An element type: a block type allowed in the Library. */
const QUOTE = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  name: 'Quote',
  icon: 'icon-quote',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body', mandatory: true } },
})
`

async function site(extraTypes: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'elements-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/quote.type.ts': QUOTE,
  })
  for (const [alias, text] of Object.entries(extraTypes))
    writeFiles(root, { [`components/content-types/${alias}.type.ts`]: text })
  const h = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('quote'))?.key as string

  const body = (name: string, text: string) => ({
    documentType: { id: typeKey },
    values: [{ alias: 'body', culture: null, segment: null, value: text }],
    variants: [{ culture: null, segment: null, name }],
  })

  const create = async (name: string, text = 'Hello', parent: string | null = null) => {
    const response = await h.post(`${V1}/element`, {
      ...body(name, text),
      parent: parent ? { id: parent } : null,
    })
    if (response.status !== 201)
      throw new Error(`create ${response.status}: ${await response.text()}`)
    return response.headers.get('umb-generated-resource') as string
  }
  const folder = async (name: string, parent: string | null = null) => {
    const response = await h.post(`${V1}/element/folder`, {
      name,
      parent: parent ? { id: parent } : null,
    })
    if (response.status !== 201)
      throw new Error(`folder ${response.status}: ${await response.text()}`)
    return response.headers.get('umb-generated-resource') as string
  }
  const state = async (key: string) =>
    (await h.json<{ variants: Array<{ state: string }> }>(`${V1}/element/${key}`)).variants[0]
      ?.state
  const tree = (parent?: string) =>
    h.json<{
      total: number
      items: Array<{ id: string; name: string; isFolder: boolean; documentType: unknown }>
    }>(
      parent
        ? `${V1}/tree/element/children?parentId=${parent}&skip=0&take=100`
        : `${V1}/tree/element/root?skip=0&take=100`,
    )

  return { h, typeKey, body, create, folder, state, tree }
}

describe('the Library tree', () => {
  test('offers the element types the create dialog asks for, and only those', async () => {
    const { h, typeKey } = await site()
    // This is the call the Library's create dialog makes.
    const allowed = await h.json<{ total: number; items: Array<{ id: string; name: string }> }>(
      `${V1}/document-type/allowed-in-library?skip=0&take=100`,
    )
    expect(allowed.items.filter(notShipped).map((i) => i.id)).toEqual([typeKey])
    // Menus are made here too (story 141).
    expect(allowed.items.map((i) => i.id)).toContain(SYSTEM_CONTENT_TYPE_KEYS.Menu)
  })

  test('mixes folders and elements, and a folder reports no type and no content', async () => {
    const { create, folder, tree } = await site()
    const box = await folder('Quotes')
    const inside = await create('Inside', 'In a folder', box)
    const loose = await create('Loose')

    const root = await tree()
    expect(root.total).toBe(2)
    const folderRow = root.items.find((i) => i.isFolder)
    const elementRow = root.items.find((i) => !i.isFolder)
    expect(folderRow?.name).toBe('Quotes')
    // The contract makes `documentType` nullable precisely for this row.
    expect(folderRow?.documentType).toBeNull()
    expect(elementRow?.id).toBe(loose)
    expect(elementRow?.documentType).toMatchObject({ icon: 'icon-quote' })

    const children = await tree(box)
    expect(children.items.map((i) => i.id)).toEqual([inside])
    expect(children.items[0]?.isFolder).toBe(false)
  })

  test('answers ancestors, siblings and the item lookups a picker makes', async () => {
    const { h, create, folder } = await site()
    const box = await folder('Quotes')
    const one = await create('One', 'a', box)
    const two = await create('Two', 'b', box)

    const ancestors = await h.json<Array<{ id: string; isFolder: boolean }>>(
      `${V1}/tree/element/ancestors?descendantId=${one}`,
    )
    expect(ancestors.map((a) => a.id)).toEqual([box])
    expect(ancestors[0]?.isFolder).toBe(true)

    const siblings = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/tree/element/siblings?target=${one}&before=1&after=1`,
    )
    expect(siblings.items.map((i) => i.id)).toContain(two)

    const items = await h.json<Array<{ id: string; variants: Array<{ name: string }> }>>(
      `${V1}/item/element?id=${one}&id=${two}`,
    )
    expect(items.map((i) => i.variants[0]?.name)).toEqual(['One', 'Two'])

    const folders = await h.json<Array<{ id: string }>>(`${V1}/item/element/folder?id=${box}`)
    expect(folders.map((f) => f.id)).toEqual([box])

    const found = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/item/element/search?query=Two&skip=0&take=10`,
    )
    expect(found.items.map((i) => i.id)).toEqual([two])
    const { documentType } = await h.json<{ documentType: { id: string } }>(`${V1}/element/${two}`)
    for (const [type, hits] of [
      [documentType.id, [two]],
      [crypto.randomUUID(), []],
    ] as const) {
      const limited = await h.json<{ items: Array<{ id: string }> }>(
        `${V1}/item/element/search?query=Two&allowedElementTypes=${type}&skip=0&take=10`,
      )
      expect(limited.items.map((i) => i.id)).toEqual([...hits])
    }
    const binned = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/item/element/search?query=Two&trashed=true&skip=0&take=10`,
    )
    expect(binned.items).toEqual([])
  })
})

describe('the element editor', () => {
  test('creates, reads back, saves and reports its configuration', async () => {
    aboutMain('1123')
    const { h, create, body } = await site()
    expect(await h.json<Record<string, boolean>>(`${V1}/element/configuration`)).toEqual({
      disableDeleteWhenReferenced: false,
      disableUnpublishWhenReferenced: false,
    })

    const key = await create('A quote', 'Original')
    const read = await h.json<{
      id: string
      isTrashed: boolean
      documentType: { id: string }
      values: Array<{ alias: string; value: unknown; editorAlias: string }>
      variants: Array<{ name: string; state: string }>
    }>(`${V1}/element/${key}`)
    expect(read.id).toBe(key)
    expect(read.isTrashed).toBe(false)
    expect(read.values.find((v) => v.alias === 'body')?.value).toBe('Original')
    expect(read.variants[0]).toMatchObject({ name: 'A quote', state: 'Draft' })

    expect((await h.put(`${V1}/element/${key}`, body('A quote', 'Edited'))).status).toBe(200)
    const again = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/element/${key}`,
    )
    expect(again.values.find((v) => v.alias === 'body')?.value).toBe('Edited')
  })

  test('a draft may leave a mandatory property empty; publishing may not', async () => {
    aboutMain('1123')
    const { h, typeKey } = await site()
    const empty = {
      documentType: { id: typeKey },
      values: [{ alias: 'body', culture: null, segment: null, value: '' }],
      variants: [{ culture: null, segment: null, name: 'Empty' }],
      parent: null,
    }
    // Umbraco's rule, and the one documents already follow here: a draft is a
    // work in progress, so `mandatory` is enforced when it goes live, not on save.
    expect((await h.post(`${V1}/element`, empty)).status).toBe(201)

    // The editor marks a field red from `validate`, which does enforce it, and
    // reports the same JSON path a document reports.
    const refused = await h.post(`${V1}/element/validate`, empty)
    expect(refused.status).toBe(400)
    const problem = (await refused.json()) as { errors: Record<string, string[]> }
    expect(Object.keys(problem.errors)).toEqual(['$.values[0].value'])

    // …and publishing refuses with the same errors.
    const published = await h.post(`${V1}/element/create-and-publish`, empty)
    expect(published.status).toBe(400)
    expect(
      Object.keys(((await published.json()) as { errors: Record<string, string[]> }).errors),
    ).toEqual(['$.values[0].value'])
  })

  test('publishes, reports the published values apart from the draft, and unpublishes', async () => {
    aboutMain('1123')
    const { h, create, body, state } = await site()
    const key = await create('Quote', 'v1')
    expect(await state(key)).toBe('Draft')
    // Nothing is published, so there is nothing to read.
    expect((await h.call(`${V1}/element/${key}/published`)).status).toBe(404)

    expect((await h.put(`${V1}/element/${key}/publish`, { cultures: [] })).status).toBe(200)
    expect(await state(key)).toBe('Published')

    // A draft edit on top: the published read keeps the published value.
    await h.put(`${V1}/element/${key}`, body('Quote', 'v2 draft'))
    const published = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/element/${key}/published`,
    )
    expect(published.values.find((v) => v.alias === 'body')?.value).toBe('v1')
    expect(await state(key)).toBe('PublishedPendingChanges')

    expect((await h.put(`${V1}/element/${key}/unpublish`, { cultures: [] })).status).toBe(200)
    expect(await state(key)).toBe('Draft')
    expect((await h.call(`${V1}/element/${key}/published`)).status).toBe(404)
  })

  test('save-and-publish in one call, and create-and-publish refusing before it creates', async () => {
    aboutMain('1123')
    const { h, typeKey, create, body, state, tree } = await site()
    const bad = await h.post(`${V1}/element/create-and-publish`, {
      documentType: { id: typeKey },
      values: [{ alias: 'body', culture: null, segment: null, value: '' }],
      variants: [{ culture: null, segment: null, name: 'Bad' }],
      parent: null,
    })
    expect(bad.status).toBe(400)
    expect((await tree()).total).toBe(0)

    const created = await h.post(`${V1}/element/create-and-publish`, {
      documentType: { id: typeKey },
      values: [{ alias: 'body', culture: null, segment: null, value: 'Live' }],
      variants: [{ culture: null, segment: null, name: 'Good' }],
      parent: null,
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    expect(await state(key)).toBe('Published')

    const other = await create('Other', 'draft')
    expect(
      (
        await h.put(`${V1}/element/${other}/update-and-publish`, {
          ...body('Other', 'now live'),
          culturesToPublish: [],
        })
      ).status,
    ).toBe(200)
    expect(await state(other)).toBe('Published')
  })
})

describe('publishing in the Library, as the back office sends it (story 266)', () => {
  const VARIANT = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const banner = blockType({
  name: 'Banner',
  allowInLibrary: true,
  variesByCulture: true,
  properties: { headline: { type: textstring, name: 'Headline', variesByCulture: true } },
})
`

  async function multilingual() {
    const s = await site({ banner: VARIANT })
    const { h } = s
    expect(
      (
        await h.post(`${V1}/language`, {
          isoCode: 'da-DK',
          name: 'Danish',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        })
      ).status,
    ).toBe(201)
    return s
  }

  test('publishing one culture of two publishes only that culture', async () => {
    aboutMain('1123')
    const { h } = await multilingual()
    const banner = (await new ContentTypeRepository(h.server.db).byAlias('banner'))?.key as string
    const created = await h.post(`${V1}/element`, {
      documentType: { id: banner },
      values: [
        { alias: 'headline', culture: 'en-US', segment: null, value: 'Hello' },
        { alias: 'headline', culture: 'da-DK', segment: null, value: 'Hej' },
      ],
      variants: [
        { culture: 'en-US', segment: null, name: 'Banner' },
        { culture: 'da-DK', segment: null, name: 'Banner DA' },
      ],
      parent: null,
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    expect(
      (
        await h.put(`${V1}/element/${key}/publish`, {
          publishSchedules: [{ culture: 'en-US', schedule: null }],
        })
      ).status,
    ).toBe(200)
    const states = Object.fromEntries(
      (
        await h.json<{ variants: Array<{ culture: string; state: string }> }>(
          `${V1}/element/${key}`,
        )
      ).variants.map((v) => [v.culture, v.state]),
    )
    expect(states).toEqual({ 'en-US': 'Published', 'da-DK': 'Draft' })
  })

  test('a schedule is kept rather than published, reported, and run by the job', async () => {
    aboutMain('1122')
    const { h, create, state } = await site()
    const key = await create('Quote', 'later')
    const inAnHour = new Date(Date.now() + 3_600_000)
    const inADay = new Date(Date.now() + 86_400_000)
    const scheduled = await h.put(`${V1}/element/${key}/publish`, {
      publishSchedules: [
        {
          culture: null,
          schedule: { publishTime: inAnHour.toISOString(), unpublishTime: inADay.toISOString() },
        },
      ],
    })
    expect(scheduled.status).toBe(200)
    expect(await state(key)).toBe('Draft')
    const variant = (
      await h.json<{
        variants: Array<{
          scheduledPublishDate: string | null
          scheduledUnpublishDate: string | null
        }>
      }>(`${V1}/element/${key}`)
    ).variants[0]
    expect(variant?.scheduledPublishDate).toBe(inAnHour.toISOString())
    expect(variant?.scheduledUnpublishDate).toBe(inADay.toISOString())
    // Marked in the Library's tree (story 268).
    const sign = [{ alias: 'Umb.ScheduledForPublish' }]
    const root = await h.json<{
      items: Array<{ id: string; flags: unknown[]; variants: Array<{ flags: unknown[] }> }>
    }>(`${V1}/tree/element/root?skip=0&take=100`)
    const row = root.items.find((i) => i.id === key)
    expect([row?.flags, row?.variants[0]?.flags]).toEqual([sign, sign])

    expect((await h.server.jobs.runScheduledPublishing()).published).toEqual([])
    const release = await h.server.jobs.runScheduledPublishing(new Date(inAnHour.getTime() + 1000))
    expect(release.published).toEqual([key])
    expect(await state(key)).toBe('Published')
    // Claimed once: a second run does not publish it again.
    expect(
      (await h.server.jobs.runScheduledPublishing(new Date(inAnHour.getTime() + 2000))).published,
    ).toEqual([])
    const expire = await h.server.jobs.runScheduledPublishing(new Date(inADay.getTime() + 1000))
    expect(expire.unpublished).toEqual([key])
    expect(await state(key)).toBe('Draft')
  })

  test('clearing a schedule, a publish time already past, and a date that does not parse', async () => {
    aboutMain('1122')
    const { h, create, state } = await site()
    const key = await create('Quote', 'soon')
    const later = new Date(Date.now() + 3_600_000).toISOString()
    await h.put(`${V1}/element/${key}/publish`, {
      publishSchedules: [{ culture: null, schedule: { publishTime: later } }],
    })
    const cleared = await h.put(`${V1}/element/${key}/publish`, {
      publishSchedules: [{ culture: null, schedule: null }],
    })
    expect(cleared.status).toBe(200)
    // No schedule means now.
    expect(await state(key)).toBe('Published')
    const variant = (
      await h.json<{ variants: Array<{ scheduledPublishDate: string | null }> }>(
        `${V1}/element/${key}`,
      )
    ).variants[0]
    expect(variant?.scheduledPublishDate).toBeNull()

    const other = await create('Other', 'past')
    const past = new Date(Date.now() - 60_000).toISOString()
    await h.put(`${V1}/element/${other}/publish`, {
      publishSchedules: [{ culture: null, schedule: { publishTime: past } }],
    })
    expect(await state(other)).toBe('Published')

    const bad = await h.put(`${V1}/element/${other}/publish`, {
      publishSchedules: [{ culture: null, schedule: { publishTime: 'soon' } }],
    })
    expect(bad.status).toBe(400)
  })
})

describe('moving, copying and the recycle bin', () => {
  test('moves into a folder, copies with a free name, and refuses to move below itself', async () => {
    const { h, create, folder, tree } = await site()
    const box = await folder('Quotes')
    const inner = await folder('Inner', box)
    const key = await create('Movable')

    expect((await h.put(`${V1}/element/${key}/move`, { target: { id: box } })).status).toBe(200)
    expect((await tree(box)).items.map((i) => i.id)).toContain(key)

    const copied = await h.post(`${V1}/element/${key}/copy`, { target: null })
    expect(copied.status).toBe(201)
    expect((await tree()).items.filter((i) => !i.isFolder)).toHaveLength(1)

    // A folder moves too, which no other area's folders do.
    expect((await h.put(`${V1}/element/folder/${inner}/move`, { target: null })).status).toBe(200)
    expect((await tree()).items.filter((i) => i.isFolder).map((i) => i.name)).toEqual(
      expect.arrayContaining(['Quotes', 'Inner']),
    )
    // …and never inside itself.
    expect((await h.put(`${V1}/element/folder/${box}/move`, { target: { id: box } })).status).toBe(
      400,
    )
  })

  test('trashes, lists the bin, restores where it came from, and empties', async () => {
    const { h, create, tree } = await site()
    const key = await create('Doomed')
    expect((await h.put(`${V1}/element/${key}/move-to-recycle-bin`, {})).status).toBe(200)
    expect((await tree()).total).toBe(0)

    const bin = await h.json<{ total: number; items: Array<{ id: string }> }>(
      `${V1}/recycle-bin/element/root?skip=0&take=100`,
    )
    expect(bin.items.map((i) => i.id)).toEqual([key])
    expect(
      await h.json<{ id: string } | null>(`${V1}/recycle-bin/element/${key}/original-parent`),
    ).toBeNull()

    expect((await h.put(`${V1}/recycle-bin/element/${key}/restore`, {})).status).toBe(200)
    expect((await tree()).items.map((i) => i.id)).toEqual([key])

    // Emptying removes the branch for good.
    await h.put(`${V1}/element/${key}/move-to-recycle-bin`, {})
    expect((await h.del(`${V1}/recycle-bin/element`)).status).toBe(200)
    expect(
      (await h.json<{ total: number }>(`${V1}/recycle-bin/element/root?skip=0&take=100`)).total,
    ).toBe(0)
    expect((await h.call(`${V1}/element/${key}`)).status).toBe(404)
  })

  test('a trashed element is unpublished, and a trashed folder takes its branch with it', async () => {
    const { h, create, folder, tree } = await site()
    const box = await folder('Quotes')
    const key = await create('Inside', 'live', box)
    await h.put(`${V1}/element/${key}/publish`, { cultures: [] })

    expect((await h.put(`${V1}/element/folder/${box}/move-to-recycle-bin`, {})).status).toBe(200)
    expect((await tree()).total).toBe(0)
    // Trashed content never stays published, as a document does not.
    const read = await h.json<{ isTrashed: boolean; variants: Array<{ state: string }> }>(
      `${V1}/element/${key}`,
    )
    expect(read.isTrashed).toBe(true)
    expect(read.variants[0]?.state).not.toBe('Published')
  })
})

describe('history', () => {
  test('lists versions, reads one back, rolls back and pins against cleanup', async () => {
    const { h, create, body } = await site()
    const key = await create('Quote', 'first')
    await h.put(`${V1}/element/${key}`, body('Quote', 'second'))

    const versions = await h.json<{
      total: number
      items: Array<{ id: string; element: { id: string }; preventCleanup: boolean }>
    }>(`${V1}/element-version?elementId=${key}&skip=0&take=100`)
    expect(versions.total).toBeGreaterThanOrEqual(2)
    expect(versions.items[0]?.element.id).toBe(key)

    const oldest = versions.items[versions.items.length - 1]?.id as string
    const atVersion = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/element-version/${oldest}`,
    )
    expect(atVersion.values.find((v) => v.alias === 'body')?.value).toBe('first')

    expect(
      (
        await h.put(`${V1}/element-version/${oldest}/prevent-cleanup`, {
          preventCleanup: true,
        })
      ).status,
    ).toBe(200)

    expect((await h.post(`${V1}/element-version/${oldest}/rollback`, {})).status).toBe(200)
    const rolled = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/element/${key}`,
    )
    expect(rolled.values.find((v) => v.alias === 'body')?.value).toBe('first')
  })

  test('the audit log records who made each version', async () => {
    const { h, create, body } = await site()
    const key = await create('Quote', 'first')
    await h.put(`${V1}/element/${key}`, body('Quote', 'second'))
    const log = await h.json<{
      total: number
      items: Array<{ logType: string; user: { id: string } }>
    }>(`${V1}/element/${key}/audit-log?skip=0&take=10`)
    expect(log.total).toBeGreaterThanOrEqual(2)
    expect(log.items.every((i) => typeof i.user.id === 'string')).toBe(true)
  })
})

describe('references', () => {
  test('an element reports what points at it, derived from the values themselves', async () => {
    const { h, create } = await site()
    const key = await create('Quote', 'body')
    // Nothing references it yet, and the endpoint answers rather than 501ing.
    for (const path of [
      `element/${key}/referenced-by?skip=0&take=10`,
      `element/are-referenced?id=${key}&skip=0&take=10`,
    ])
      expect(await h.json<{ total: number; items: unknown[] }>(`${V1}/${path}`)).toEqual({
        total: 0,
        items: [],
      })
  })
})

describe('published elements in a template', () => {
  const HERO = `import { dataType } from '@crombolo/crombolo/schema'

export const heroPicker = dataType({
  key: '7d9e3a44-2c11-4f6a-9d1b-2f0a5c8e4411',
  name: 'Hero Picker',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',
})
`

  const PAGE = `import { pageType } from '@crombolo/crombolo/schema'
import { heroPicker } from '../../components/data-types/heroPicker.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { heroes: { type: heroPicker, name: 'Heroes' } },
})
`

  const VIEW = `export default function Page({ model }) {
  const heroes = model.value('heroes') ?? []
  return (
    <main>
      <p class="count">{heroes.length}</p>
      {heroes.map((hero) => (
        <section class="hero">
          <i>{hero.contentType.alias}</i>
          <u>{hero.name}</u>
          <b>{hero.text('body')}</b>
        </section>
      ))}
    </main>
  )
}
`

  /** A site with an element type, a picker data type and a page that renders picks. */
  async function pickerSite() {
    const root = mkdtempSync(join(process.cwd(), 'output', 'element-picker-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/quote.type.ts': QUOTE,
      'components/content-types/contentPage.type.ts': PAGE,
      'components/content-types/contentPage.tsx': VIEW,
      'components/data-types/heroPicker.type.ts': HERO,
    })
    const h = await signedInServer({
      eachPublished: true,
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        deliveryApi: { enabled: true },
      },
    })
    open.push(h)
    const types = new ContentTypeRepository(h.server.db)
    const quoteKey = (await types.byAlias('quote'))?.key as string
    const pageKey = (await types.byAlias('contentPage'))?.key as string

    const element = async (name: string, text: string, publish = true) => {
      const created = await h.post(`${V1}/element`, {
        documentType: { id: quoteKey },
        parent: null,
        values: [{ alias: 'body', culture: null, segment: null, value: text }],
        variants: [{ culture: null, segment: null, name }],
      })
      const key = created.headers.get('umb-generated-resource') as string
      if (publish) await h.put(`${V1}/element/${key}/publish`, { cultures: [] })
      return key
    }
    const page = async (picks: string[]) => {
      const created = await h.post(`${V1}/document`, {
        documentType: { id: pageKey },
        parent: null,
        values: [{ alias: 'heroes', culture: null, segment: null, value: picks }],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      })
      if (created.status !== 201) throw new Error(`page ${created.status}: ${await created.text()}`)
      const key = created.headers.get('umb-generated-resource') as string
      await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
      return key
    }
    const render = async () => (await h.call('/')).text()
    return { h, element, page, render }
  }

  test('a page renders the elements it picked, in order, with their own values', async () => {
    const { element, page, render } = await pickerSite()
    const first = await element('First', 'One')
    const second = await element('Second', 'Two')
    await page([second, first])

    const html = await render()
    expect(html).toContain('<p class="count">2</p>')
    // In the order picked, not the order created.
    expect(html.indexOf('<b>Two</b>')).toBeLessThan(html.indexOf('<b>One</b>'))
    // The element knows its own type, as a block's element does.
    expect(html).toContain('<i>quote</i>')
  })

  test('a picked element gives its name, as it was published (story 287)', async () => {
    aboutMain('1123')
    const { h, element, page, render } = await pickerSite()
    const key = await element('Whisky', 'Body')
    await page([key])
    expect(await render()).toContain('<u>Whisky</u>')

    // A draft rename is not what a visitor sees.
    await h.put(`${V1}/element/${key}`, {
      values: [{ alias: 'body', culture: null, segment: null, value: 'Body' }],
      variants: [{ culture: null, segment: null, name: 'Rye' }],
    })
    expect(await render()).toContain('<u>Whisky</u>')
    await h.put(`${V1}/element/${key}/publish`, { cultures: [] })
    expect(await render()).toContain('<u>Rye</u>')
  })

  test('the Delivery API gives a picked element its name', async () => {
    const { h, element, page } = await pickerSite()
    await page([await element('Whisky', 'Body')])
    const response = await h.call('/umbraco/delivery/api/v2/content/item/home')
    expect(response.status).toBe(200)
    const item = (await response.json()) as { properties: { heroes: Array<{ name: string }> } }
    expect(item.properties.heroes.map((hero) => hero.name)).toEqual(['Whisky'])
  })

  test('a varying element has its name in each culture, and an empty one falls back', async () => {
    const element = (names: Record<string, string>) => ({
      key: 'A1B2C3D4-0000-4000-8000-000000000001',
      contentTypeKey: 'c0000000-0000-4000-8000-000000000001',
      contentTypeAlias: 'category',
      cultures: ['en-US', 'fr-FR'],
      name: 'Whisky',
      names,
      properties: [],
    })
    const cache = new PublishedCache({
      loadPublished: async () => [],
      loadLanguages: async () => [
        { isoCode: 'en-US', isDefault: true, fallbackIsoCode: null },
        { isoCode: 'fr-FR', isDefault: false, fallbackIsoCode: null },
      ],
      loadElements: async () => [element({ 'en-US': 'Whisky', 'fr-FR': '' })],
    })
    const named = (culture: string) =>
      cache
        .snapshot()
        .then((snapshot) =>
          snapshot.views.get(culture)?.elements.get(element({}).key.toLowerCase()),
        )
    expect((await named('en-us'))?.name).toBe('Whisky')
    expect((await named('fr-fr'))?.name).toBe('Whisky')
    const french = new PublishedCache({
      loadPublished: async () => [],
      loadLanguages: async () => [
        { isoCode: 'en-US', isDefault: true, fallbackIsoCode: null },
        { isoCode: 'fr-FR', isDefault: false, fallbackIsoCode: null },
      ],
      loadElements: async () => [element({ 'en-US': 'Whisky', 'fr-FR': 'Eau de vie' })],
    })
    const snapshot = await french.snapshot()
    expect(snapshot.views.get('fr-fr')?.elements.get(element({}).key.toLowerCase())?.name).toBe(
      'Eau de vie',
    )
  })

  test('an unpublished element is dropped from the page that picked it, and comes back when published', async () => {
    const { h, element, page, render } = await pickerSite()
    const key = await element('Hero', 'Live')
    await page([key])
    expect(await render()).toContain('<b>Live</b>')

    expect((await h.put(`${V1}/element/${key}/unpublish`, { cultures: [] })).status).toBe(200)
    const without = await render()
    expect(without).toContain('<p class="count">0</p>')
    expect(without).not.toContain('Live')

    // Publishing it again brings it back with no change to the page.
    await h.put(`${V1}/element/${key}/publish`, { cultures: [] })
    expect(await render()).toContain('<b>Live</b>')
  })

  test('a trashed element is dropped too, and an edit reaches the page on publish only', async () => {
    aboutMain('1123')
    const { h, element, page, render } = await pickerSite()
    const key = await element('Hero', 'First')
    await page([key])
    expect(await render()).toContain('<b>First</b>')

    // A draft edit is not what a visitor sees. The save keeps the element's own
    // type, so the body need not repeat it.
    await h.put(`${V1}/element/${key}`, {
      values: [{ alias: 'body', culture: null, segment: null, value: 'Second' }],
      variants: [{ culture: null, segment: null, name: 'Hero' }],
    })
    expect(await render()).toContain('<b>First</b>')
    await h.put(`${V1}/element/${key}/publish`, { cultures: [] })
    expect(await render()).toContain('<b>Second</b>')

    // Trashing takes it out of the page, as unpublishing does.
    expect((await h.put(`${V1}/element/${key}/move-to-recycle-bin`, {})).status).toBe(200)
    expect(await render()).toContain('<p class="count">0</p>')
  })

  test('a picked element that no longer exists leaves no gap', async () => {
    const { h, element, page, render } = await pickerSite()
    const key = await element('Hero', 'Live')
    const other = await element('Other', 'Kept')
    await page([key, other])
    expect(await render()).toContain('<p class="count">2</p>')

    await h.put(`${V1}/element/${key}/move-to-recycle-bin`, {})
    expect((await h.del(`${V1}/recycle-bin/element`)).status).toBe(200)
    const html = await render()
    expect(html).toContain('<p class="count">1</p>')
    expect(html).toContain('<b>Kept</b>')
  })
})

describe('`crombolo generate` for the element picker', () => {
  const QUOTE_KEY = 'b1f2c3d4-0000-4a11-9c22-3e4f5a6b7c88'
  const picker = (alias: string, key: string, name: string, allowed?: string) =>
    `import { dataType } from '@crombolo/crombolo/schema'

export const ${alias} = dataType({
  key: '${key}',
  name: '${name}',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',${allowed ? `\n  config: { allowedContentTypes: '${allowed}' },` : ''}
})
`
  const files: Record<string, string> = {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/quote.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const quote = blockType({
  key: '${QUOTE_KEY}',
  name: 'Quote',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`,
    'components/content-types/aside.type.ts': `import { blockType } from '@crombolo/crombolo/schema'

export const aside = blockType({
  key: 'c2e3d4f5-0000-4b22-8d33-4f5a6b7c8d99',
  name: 'Aside',
  allowInLibrary: true,
})
`,
    'components/data-types/anyHero.type.ts': picker(
      'anyHero',
      '11111111-0000-4c33-9e44-5a6b7c8d9e00',
      'Any Hero',
    ),
    'components/data-types/quoteHero.type.ts': picker(
      'quoteHero',
      '22222222-0000-4d44-af55-6b7c8d9e0f11',
      'Quote Hero',
      QUOTE_KEY,
    ),
    'components/data-types/eitherHero.type.ts': picker(
      'eitherHero',
      '33333333-0000-4e55-bf66-7c8d9e0f1122',
      'Either Hero',
      `${QUOTE_KEY},c2e3d4f5-0000-4b22-8d33-4f5a6b7c8d99`,
    ),
    'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { anyHero } from '../../components/data-types/anyHero.type.ts'
import { eitherHero } from '../../components/data-types/eitherHero.type.ts'
import { quoteHero } from '../../components/data-types/quoteHero.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    anyHeroes: { type: anyHero, name: 'Any' },
    quoteHeroes: { type: quoteHero, name: 'Quotes' },
    eitherHeroes: { type: eitherHero, name: 'Either' },
  },
})
`,
  }

  test('narrows to the element types the picker allows, and stays a list', () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'element-gen-'))
    dirs.push(root)
    writeFiles(root, files)
    const types = generateTypes(loadSchemaDirectory(join(root, 'schema')).set)

    // Nothing configured: any element, so no narrowing is possible.
    expect(types).toContain('"anyHeroes"?: Array<PublishedElement>')
    // One allowed type: its properties are typed through TypedElement.
    expect(types).toContain('"quoteHeroes"?: Array<TypedElement<Quote>>')
    // Two: a union inside Array<>, never `A | B[]`, which would bind as `A | (B[])`.
    expect(types).toContain('"eitherHeroes"?: Array<TypedElement<Quote> | TypedElement<Aside>>')
    expect(types).not.toContain('TypedElement<Aside>[]')
  })
})

describe('an element type in a schema file', () => {
  test('is refused when it declares what only a routed type has', () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'element-validate-'))
    dirs.push(root)
    // Every one of these belongs to a type with a URL. Silently ignoring them
    // would leave the file saying one thing and the editor another.
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/badElement.type.ts': `import { blockType } from '@crombolo/crombolo/schema'

export const badElement = blockType({
  key: '9a1b2c3d-0000-4e55-8f66-7a8b9c0d1e22',
  name: 'Bad Element',
  allowAtRoot: true,
  get allowChildren() {
    return [badElement]
  },
})
`,
    })
    const { problems } = loadSchemaDirectory(join(root, 'schema'))
    expect(problems.map((p) => [p.path, p.message])).toEqual([
      ['allowAtRoot', '`allowAtRoot` is for a page type'],
      ['allowChildren', '`allowChildren` is for a page type'],
    ])
  })

  test('is accepted when it declares only what an element has', () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'element-validate-ok-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/quote.type.ts': QUOTE,
    })
    expect(validateSchemaSet(loadSchemaDirectory(join(root, 'schema')).set)).toEqual([])
  })
})
