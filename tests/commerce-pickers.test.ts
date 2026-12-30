/**
 * Story 566: an editor picks products and collections. The two data types, the
 * pickers' API over the site's shop, the stored references through saving,
 * validation, versions, workspaces, templates, the Delivery API and transfer.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import {
  type CommerceConnector,
  commerceValueMessages,
  readCollectionReference,
  readProductReferences,
} from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { exportBundle, importBundle } from '@crombolo/transfer'
import {
  canAdd,
  collectionSettings,
  collectionValue,
  limitMessage,
  move,
  pickedRows,
  productSettings,
  references,
  statusLabel,
} from '../packages/backoffice-host/plugin/commerce/picker-model.js'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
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

const FEATURED = `import { dataType } from '@crombolo/crombolo/schema'

export const featured = dataType({
  name: 'Featured products',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
  config: { min: 2, max: 3 },
})
`

const SHELF = `import { dataType } from '@crombolo/crombolo/schema'

export const shelf = dataType({
  name: 'Shelf',
  editor: 'Crombolo.Commerce.Collection',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceCollection',
  config: { sort: ['title'], pageSize: 12 },
})
`

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { featured } from '../data-types/featured.type.ts'
import { shelf } from '../data-types/shelf.type.ts'

export const shopPage = pageType({
  name: 'Shop page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    featured: { type: featured, name: 'Featured' },
    shelf: { type: shelf, name: 'Shelf' },
  },
})
`

const TEMPLATE = `export default function ShopPage({ model }) {
  const featured = model.references('featured') ?? []
  const shelf = model.references('shelf')
  return (
    <main>
      <ul>{featured.map((ref) => <li class="product">{ref.handle}</li>)}</ul>
      <p id="shelf">{shelf ? \`\${shelf.handle} \${shelf.sort ?? ''}\` : 'none'}</p>
    </main>
  )
}
`

const COMMERCE = `${BACKOFFICE}/crombolo/api/commerce`

const ref = (handle: string) => ({ handle, id: `sample:product:${handle}` })

async function site(commerce: CommerceConnector | null = sampleCommerce(), workspaces = false) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'commerce-pickers-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/data-types/featured.type.ts': FEATURED,
    'components/data-types/shelf.type.ts': SHELF,
    'components/content-types/shopPage.type.ts': PAGE_TYPE,
    'components/content-types/shopPage.tsx': TEMPLATE,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      ...(commerce ? { commerce } : {}),
      ...(workspaces ? { workspaces: true } : {}),
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('shopPage'))?.key as string
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const valuesOf = (values: Record<string, unknown>) =>
    Object.entries(values).map(([alias, value]) => ({ alias, culture: null, segment: null, value }))
  const create = async (name: string, values: Record<string, unknown>) => {
    const response = await send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: valuesOf(values),
      variants: [{ culture: null, segment: null, name }],
    })
    expect(response.status, await response.clone().text()).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  const publish = (key: string, workspace?: string) =>
    send(
      'PUT',
      `${V1}/document/${key}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
  const read = async (key: string, workspace?: string) => {
    const doc = (await (
      await send('GET', `${V1}/document/${key}`, undefined, workspace)
    ).json()) as {
      values: Array<{ alias: string; value: unknown }>
    }
    return Object.fromEntries(doc.values.map((v) => [v.alias, v.value]))
  }
  const save = async (key: string, values: Record<string, unknown>, workspace?: string) => {
    const copy = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    const doc = (await copy.json()) as Record<string, unknown>
    return h.call(`${V1}/document/${key}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'if-match': copy.headers.get('etag') as string,
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify({
        ...doc,
        values: valuesOf({ ...(await read(key, workspace)), ...values }),
      }),
    })
  }
  return { h, root, typeKey, send, create, publish, read, save }
}

const manifestIds = async (h: Harness) =>
  ((await h.json(`${V1}/manifest/manifest`)) as Array<{ id?: string }>).map((m) => m.id)

describe(`the pickers, offered with a shop only (${dialectUnderTest})`, () => {
  test('with no shop named, neither picker is offered and the API says so', async () => {
    const { h } = await site(null)
    expect(await manifestIds(h)).not.toContain('Crombolo.Commerce')
    expect((await h.call(`${COMMERCE}/search?q=coffee`)).status).toBe(404)
  })

  test('with one, both are, and the API answers for a signed-in editor only', async () => {
    const { h } = await site()
    expect(await manifestIds(h)).toContain('Crombolo.Commerce')
    const anonymous = await h.server.fetch(new Request(`http://localhost${COMMERCE}/search?q=x`))
    expect(anonymous.status).toBe(401)
  })
})

describe(`the pickers' API (${dialectUnderTest})`, () => {
  test('searches products, marked as the shop marks them, with their price', async () => {
    const { h } = await site()
    const page = await h.json<{
      items: Array<{ handle: string; status: string; price?: unknown }>
    }>(`${COMMERCE}/search?q=coffee&kind=product`)
    const status = Object.fromEntries(page.items.map((i) => [i.handle, i.status]))
    expect(status['house-blend-coffee']).toBe('active')
    expect(status['seasonal-blend-coffee']).toBe('draft')
    expect(page.items.find((i) => i.handle === 'ceramic-mug')).toBeUndefined()
    expect(page.items[0]?.price).toEqual({ amount: '16.00', currency: 'AUD' })
    const kitchen = await h.json<{ items: Array<{ handle: string }> }>(
      `${COMMERCE}/search?q=coffee&kind=product&collection=kitchen`,
    )
    expect(kitchen.items.map((i) => i.handle)).toEqual(['burr-grinder'])
  })

  test('reads the items picked, in order, by id or by handle, one gone left out', async () => {
    const { h } = await site()
    const response = await h.post(`${COMMERCE}/items`, {
      items: [
        { kind: 'product', handle: 'ceramic-mug' },
        { kind: 'product', handle: 'gone', id: 'sample:product:gone' },
        { kind: 'product', id: 'sample:product:decaf-coffee', handle: 'renamed-since' },
      ],
    })
    const { items } = (await response.json()) as { items: Array<{ handle: string }> }
    expect(items.map((i) => i.handle)).toEqual(['ceramic-mug', 'decaf-coffee'])
    expect((await h.post(`${COMMERCE}/items`, { items: [{ kind: 'shoe' }] })).status).toBe(400)
  })

  test('a busy shop is a 503 saying when to ask again; a failing one names the platform', async () => {
    let busy = true
    const { h } = await site(sampleCommerce({ busy: () => (busy ? 2500 : undefined) }))
    const refused = await h.call(`${COMMERCE}/search?q=mug`)
    expect(refused.status).toBe(503)
    expect(refused.headers.get('retry-after')).toBe('3')
    expect(await refused.json()).toEqual({
      busy: true,
      message: 'The shop is busy.',
      retryAfter: 3,
    })
    busy = false
    expect((await h.call(`${COMMERCE}/search?q=mug`)).status).toBe(200)

    const failing = { ...sampleCommerce(), search: () => Promise.reject(new Error('down')) }
    const other = await site(failing)
    const failed = await other.h.call(`${COMMERCE}/search?q=mug`)
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ busy: false, message: 'Sample is not answering.' })
  })
})

describe(`a page's references (${dialectUnderTest})`, () => {
  test('are saved and read back as stored, never a title or a price', async () => {
    const s = await site()
    const key = await s.create('Shop', {
      featured: [ref('ceramic-mug'), ref('burr-grinder')],
      shelf: { handle: 'coffee', id: 'sample:collection:coffee', sort: 'newest' },
    })
    const values = await s.read(key)
    expect(values.featured).toEqual([ref('ceramic-mug'), ref('burr-grinder')])
    expect(values.shelf).toEqual({
      handle: 'coffee',
      id: 'sample:collection:coffee',
      sort: 'newest',
    })
  })

  test('are held to the data type: fewest, most, twice, and a collection’s settings', async () => {
    aboutMain('1123')
    const s = await site()
    const messages = async (values: Record<string, unknown>) => {
      const response = await s.h.post(`${V1}/document/validate`, {
        documentType: { id: s.typeKey },
        parent: null,
        values: Object.entries(values).map(([alias, value]) => ({
          alias,
          culture: null,
          segment: null,
          value,
        })),
        variants: [{ culture: null, segment: null, name: 'Shop' }],
      })
      if (response.status === 200) return []
      const body = (await response.json()) as { errors?: Record<string, string[]> }
      return Object.values(body.errors ?? {}).flat()
    }
    expect(await messages({ featured: [ref('ceramic-mug')] })).toEqual([
      'Pick at least 2 products.',
    ])
    expect(
      await messages({
        featured: ['ceramic-mug', 'burr-grinder', 'tea-towel', 'glass-carafe'].map(ref),
      }),
    ).toEqual(['Pick at most 3 products.'])
    expect(await messages({ featured: [ref('ceramic-mug'), ref('ceramic-mug')] })).toEqual([
      'A product is picked twice.',
    ])
    expect(await messages({ shelf: { handle: 'coffee', pageSize: 1000 } })).toEqual([
      'Show between 1 and 250 products a page.',
    ])
    expect(
      await messages({
        featured: [ref('ceramic-mug'), ref('burr-grinder')],
        shelf: { handle: 'coffee', pageSize: 12 },
      }),
    ).toEqual([])
    const key = await s.create('Shop', { featured: [ref('ceramic-mug')] })
    expect((await s.publish(key)).status).toBe(400)
  })

  test('a product the shop no longer has never stops a publish', async () => {
    const s = await site()
    const key = await s.create('Shop', { featured: [ref('ceramic-mug'), ref('long-gone')] })
    expect((await s.publish(key)).status).toBe(200)
  })

  test('reach a template and the Delivery API as stored, in the editor’s order', async () => {
    const s = await site()
    const key = await s.create('Shop', {
      featured: [ref('tea-towel'), ref('ceramic-mug')],
      shelf: { handle: 'kitchen', id: 'sample:collection:kitchen', sort: 'title' },
    })
    expect((await s.publish(key)).status).toBe(200)
    const html = await (await s.h.server.fetch(new Request('http://localhost/'))).text()
    expect([...html.matchAll(/<li class="product">([^<]*)<\/li>/g)].map((m) => m[1])).toEqual([
      'tea-towel',
      'ceramic-mug',
    ])
    expect(html).toContain('<p id="shelf">kitchen title</p>')
    const delivered = (await (
      await s.h.server.fetch(
        new Request(`http://localhost/umbraco/delivery/api/v2/content/item/${key}`),
      )
    ).json()) as { properties: Record<string, unknown> }
    expect(delivered.properties.featured).toEqual([ref('tea-towel'), ref('ceramic-mug')])
    expect(delivered.properties.shelf).toEqual({
      handle: 'kitchen',
      id: 'sample:collection:kitchen',
      sort: 'title',
    })
  })

  test('keep each version, and a rollback brings the earlier list back', async () => {
    const s = await site()
    const key = await s.create('Shop', { featured: [ref('ceramic-mug'), ref('burr-grinder')] })
    expect((await s.publish(key)).status).toBe(200)
    await s.save(key, { featured: [ref('tea-towel'), ref('gooseneck-kettle')] })
    const versions = await s.h.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-version?documentId=${key}`,
    )
    const first = versions.items.at(-1)?.id as string
    const rolled = await s.h.call(`${V1}/document-version/${first}/rollback`, { method: 'POST' })
    expect(rolled.status, await rolled.clone().text()).toBe(200)
    expect((await s.read(key)).featured).toEqual([ref('ceramic-mug'), ref('burr-grinder')])
  })
})

describe(`references in a workspace (${dialectUnderTest})`, () => {
  const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

  test('are the workspace’s until merged; both sides changing the list is a conflict', async () => {
    const s = await site(sampleCommerce(), true)
    const key = await s.create('Shop', { featured: [ref('ceramic-mug'), ref('burr-grinder')] })
    expect((await s.publish(key)).status).toBe(200)
    const opened = await s.send('POST', WORKSPACES, { name: 'Spring sale' })
    const sale = ((await opened.json()) as { key: string }).key
    await s.save(key, { featured: [ref('tea-towel'), ref('ceramic-mug')] }, sale)
    expect((await s.read(key)).featured).toEqual([ref('ceramic-mug'), ref('burr-grinder')])
    expect((await s.read(key, sale)).featured).toEqual([ref('tea-towel'), ref('ceramic-mug')])

    await s.save(key, { featured: [ref('gooseneck-kettle'), ref('ceramic-mug')] })
    expect((await s.publish(key)).status).toBe(200)
    const refused = await s.send('POST', `${WORKSPACES}/${sale}/publish`, {})
    expect(refused.status).toBe(409)
    const plan = (await refused.json()) as { conflicts: Array<{ key: string; field: string }> }
    expect(plan.conflicts.map((c) => c.field)).toEqual(['featured||'])
    const answered = await s.send('POST', `${WORKSPACES}/${sale}/conflicts`, {
      page: key,
      answers: { 'featured||': 'mine' },
    })
    expect(answered.status, await answered.clone().text()).toBe(200)
    const merged = await s.send('POST', `${WORKSPACES}/${sale}/publish`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect((await s.read(key)).featured).toEqual([ref('tea-towel'), ref('ceramic-mug')])
  })
})

describe(`references moved to another site (${dialectUnderTest})`, () => {
  test('travel in a bundle as they are, and resolve against another store by handle', async () => {
    const source = await site()
    const key = await source.create('Shop', {
      featured: [{ handle: 'ceramic-mug', id: 'production:123' }, ref('burr-grinder')],
    })
    const node = await new DocumentRepository(source.h.server.db).nodes.byKey(key)
    const bundle = (
      await exportBundle(source.h.server.db, {
        roots: [node as NonNullable<typeof node>],
        asGiven: [key],
        descendants: true,
        snapshot: 'drafts',
        blueprints: false,
        withBlobs: false,
        siteName: 'Source',
        nodeId: 'source',
      })
    ).set

    const target = await site()
    await importBundle(target.h.server.db, bundle, { nodeId: 'target' })
    const featured = (await target.read(key)).featured
    expect(featured).toEqual([{ handle: 'ceramic-mug', id: 'production:123' }, ref('burr-grinder')])
    // Another store's id is unknown here; its handle finds the same product.
    const response = await target.h.post(`${COMMERCE}/items`, {
      items: (featured as object[]).map((r) => ({ kind: 'product', ...r })),
    })
    const { items } = (await response.json()) as { items: Array<{ handle: string }> }
    expect(items.map((i) => i.handle)).toEqual(['ceramic-mug', 'burr-grinder'])
  })
})

describe('the stored value, read and checked', () => {
  test('a handle alone, a list, or as stored; anything unreadable left out', () => {
    expect(readProductReferences('mug')).toEqual([{ handle: 'mug' }])
    expect(readProductReferences(JSON.stringify([{ handle: 'a', id: '1' }, 'b', 7]))).toEqual([
      { handle: 'a', id: '1' },
      { handle: 'b' },
    ])
    expect(readProductReferences(null)).toEqual([])
    expect(readCollectionReference({ handle: 'coffee', sort: 'sideways', pageSize: 4 })).toEqual({
      handle: 'coffee',
      pageSize: 4,
    })
    expect(readCollectionReference('')).toBeNull()
  })

  test('messages only for the pickers, and none for an empty value', () => {
    expect(commerceValueMessages('Umbraco.TextBox', {}, 'x')).toEqual([])
    expect(commerceValueMessages('Crombolo.Commerce.Products', { min: 2 }, null)).toEqual([])
    expect(commerceValueMessages('Crombolo.Commerce.Products', {}, [{ nope: 1 }])).toEqual([
      'Each product is named by its handle or its id.',
    ])
    expect(
      commerceValueMessages('Crombolo.Commerce.Collection', {}, { handle: 'c', sort: 'up' }),
    ).toEqual(['The order is one of relevance, title, price-ascending, price-descending, newest.'])
  })
})

describe('what the pickers show and keep', () => {
  const mug = { kind: 'product', id: 'm', handle: 'mug', title: 'Mug', status: 'active' }
  test('each reference beside the shop’s answer, by id before handle, one gone missing', () => {
    const rows = pickedRows(
      [{ handle: 'old-mug', id: 'm' }, { handle: 'mug' }, { handle: 'gone' }],
      [mug],
    )
    expect(
      rows.map((r: { missing: boolean; item?: { title: string } }) =>
        r.missing ? 'missing' : r.item?.title,
      ),
    ).toEqual(['Mug', 'Mug', 'missing'])
  })

  test('words for an item not for sale', () => {
    expect(statusLabel({ status: 'draft' })).toBe('Draft')
    expect(statusLabel({ status: 'unlisted' })).toBe('Not on this storefront')
    expect(statusLabel({ status: 'active' })).toBe('')
    expect(statusLabel(undefined)).toBe('Missing')
  })

  test('limits, reordering, and settings as the config collection gives them', () => {
    const config = {
      getValueByAlias: (a: string) => ({ min: '1', max: 2, collection: ' tea ' })[a],
    }
    const settings = productSettings(config)
    expect(settings).toEqual({ min: 1, max: 2, collection: 'tea' })
    expect(canAdd(2, settings.max)).toBe(false)
    expect(canAdd(5, 0)).toBe(true)
    expect(limitMessage(3, settings)).toBe('Pick at most 2 products.')
    expect(limitMessage(0, { min: 2, max: 0 })).toBe('')
    expect(move(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(references(['x', { handle: 'y', id: '2' }, 3])).toEqual([
      { handle: 'x' },
      { handle: 'y', id: '2' },
    ])
  })

  test('a collection stores its order and size only where they differ from the type’s', () => {
    const defaults = collectionSettings([
      { alias: 'sort', value: ['newest'] },
      { alias: 'pageSize', value: 12 },
    ])
    expect(defaults).toEqual({ sort: 'newest', pageSize: 12 })
    const coffee = { handle: 'coffee', id: 'c' }
    expect(collectionValue(coffee, { sort: 'newest', pageSize: 12 }, defaults)).toEqual(coffee)
    expect(collectionValue(coffee, { sort: 'title', pageSize: 12 }, defaults)).toEqual({
      ...coffee,
      sort: 'title',
    })
  })
})
