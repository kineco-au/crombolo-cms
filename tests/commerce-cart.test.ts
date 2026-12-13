/**
 * Story 572: a visitor fills a cart and checks out. `cart()` and its one cookie,
 * the built-in Cart page type, offered and made only with a shop, its private
 * page, a change from another site refused, the shop down, and what `crombolo
 * commerce add` writes.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_CHECKOUT, type SampleCart, sampleCommerce } from '@crombolo/commerce-sample'
import { COMMERCE_CART_TYPE_KEY, type CommerceConnector } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import {
  COMMERCE_FILES_RECORD,
  kitFiles,
  withCartAction,
  writeKit,
} from '../packages/cli/src/support/commerce-kit.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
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

const COOKIE = '__Host-crombolo-cart'
const MUG = 'sample:variant:MUG-S'
const SLATE = 'sample:variant:MUG-G'

function siteDir(prefix: string) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', prefix))
  dirs.push(root)
  return root
}

/** A site with the kit written into it, a shop that can go down, and a published Cart page. */
async function cartSite(files: Record<string, string> = {}) {
  const root = siteDir('commerce-cart-')
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'cart-site', type: 'module', imports: { '#actions/*': './actions/*' } }),
  )
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS })
  writeKit(root, 'plain')
  writeFiles(root, files)
  const carts = new Map<string, SampleCart>()
  const base = sampleCommerce({ carts })
  const state = { down: false }
  const connector: CommerceConnector = {
    ...base,
    async addLines(id, lines, call) {
      if (state.down) throw new Error('the shop is down')
      return base.addLines(id, lines, call)
    },
    async createCart(lines, call) {
      if (state.down) throw new Error('the shop is down')
      return base.createCart(lines, call)
    },
  }
  const cart = await import(join(root, 'actions', 'cart.ts'))
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.crombolo'),
      actions: { cart },
      commerce: connector,
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
    },
  })
  open.push(h)
  const db = h.server.db
  const docs = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const doc = await docs.create({
    key: crypto.randomUUID(),
    contentTypeKey: COMMERCE_CART_TYPE_KEY,
    parentKey: null,
    variants: [{ culture: null, segment: null, name: 'Your cart' }],
    values: [],
  })
  await docs.publish(doc.key, null)
  h.server.cache.invalidate()
  await h.server.cache.fresh()

  const post = (
    id: string,
    fields: Record<string, string>,
    options: { cookie?: string; headers?: Record<string, string> } = {},
  ) =>
    h.server.fetch(
      new Request(`${ORIGIN}/crombolo/actions/cart.${id}`, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...options.headers,
        },
      }),
    )
  const page = (cookie?: string) =>
    h.server.fetch(new Request(`${ORIGIN}/`, { headers: cookie ? { cookie } : {} }))
  return { h, root, carts, state, post, page }
}

const cookieOf = (response: Response) => {
  const found = new RegExp(`${COOKIE}=([^;]*)`).exec(response.headers.get('set-cookie') ?? '')?.[1]
  return found === undefined ? undefined : decodeURIComponent(found)
}
const sent = (id: string) => `${COOKIE}=${encodeURIComponent(id)}`

describe(`a visitor's cart (${dialectUnderTest})`, () => {
  test('the first add makes one, kept in one secure cookie; the Cart page shows it, privately', async () => {
    const s = await cartSite()
    const added = await s.post('add', { variant: MUG, quantity: '2' })
    expect(added.status).toBe(200)
    expect(await added.json()).toEqual({ ok: true, value: { quantity: 2 } })
    const set = added.headers.get('set-cookie') ?? ''
    expect(set).toMatch(/HttpOnly/i)
    expect(set).toMatch(/Secure/i)
    expect(set).toMatch(/SameSite=Lax/i)
    expect(set).toContain('Max-Age=2592000')
    const id = cookieOf(added) as string
    expect(s.carts.has(id)).toBe(true)

    const again = await s.post('add', { variant: MUG }, { cookie: sent(id) })
    expect(await again.json()).toEqual({ ok: true, value: { quantity: 3 } })
    expect(s.carts.size).toBe(1)

    const shown = await s.page(sent(id))
    const html = await shown.text()
    expect(shown.headers.get('cache-control')).toContain('no-store')
    expect(shown.headers.get('cache-control')).toContain('private')
    expect(html).toContain('<h1>Your cart</h1>')
    expect(html).toContain('Ceramic mug')
    expect(html).toContain(`href="${SAMPLE_CHECKOUT}`)

    const empty = await s.page()
    expect(empty.headers.get('cache-control')).toContain('no-store')
    expect(await empty.text()).toContain('Your cart is empty.')
  })

  test('a line is changed, removed, and a discount code applied or marked as not applying', async () => {
    const s = await cartSite()
    const id = cookieOf(await s.post('add', { variant: MUG })) as string
    const cookie = sent(id)
    const line = s.carts.get(id)?.lines[0]?.id as string
    expect(await (await s.post('update', { line, quantity: '4' }, { cookie })).json()).toEqual({
      ok: true,
      value: { quantity: 4 },
    })
    await s.post('discount', { code: 'nope' }, { cookie })
    expect(await (await s.page(cookie)).text()).toContain('nope does not apply.')
    await s.post('discount', { code: 'SAMPLE10' }, { cookie })
    expect(await (await s.page(cookie)).text()).not.toContain('does not apply.')
    expect(await (await s.post('remove', { line }, { cookie })).json()).toEqual({
      ok: true,
      value: { quantity: 0 },
    })
    expect(await (await s.post('count', {}, { cookie })).json()).toEqual({
      ok: true,
      value: { quantity: 0 },
    })
  })

  test('a cart the shop has forgotten is dropped, and the next add starts another', async () => {
    const s = await cartSite()
    const first = cookieOf(await s.post('add', { variant: MUG })) as string
    s.carts.delete(first)
    const page = await s.page(sent(first))
    expect(await page.text()).toContain('Your cart is empty.')
    const next = await s.post('add', { variant: MUG }, { cookie: sent(first) })
    const second = cookieOf(next) as string
    expect(second).not.toBe(first)
    expect(s.carts.has(second)).toBe(true)
  })

  test('refuses what cannot be bought, a change from another site, and says when the shop is down', async () => {
    const s = await cartSite()
    const gone = await s.post('add', { variant: SLATE })
    expect(gone.status).toBe(422)
    expect((await gone.json()).message).toBe('That is no longer available.')
    const carts = s.carts.size

    const elsewhere = await s.post(
      'add',
      { variant: MUG },
      { headers: { origin: 'https://elsewhere.example' } },
    )
    expect(elsewhere.status).toBe(403)
    const crossSite = await s.post(
      'add',
      { variant: MUG },
      { headers: { 'sec-fetch-site': 'cross-site' } },
    )
    expect(crossSite.status).toBe(403)
    expect(s.carts.size).toBe(carts)

    s.state.down = true
    const down = await s.post('add', { variant: MUG })
    expect(await down.json()).toMatchObject({
      ok: false,
      message: 'The shop is not answering. Try again in a moment.',
    })
  })

  test('a product page with the add form and the cart link stays cacheable, and holds nothing of the cart', async () => {
    const s = await cartSite({
      'components/content-types/shopPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const shopPage = pageType({ name: 'Shop page', allowAtRoot: true })
`,
      'components/content-types/shopPage.tsx': `import { site } from '@crombolo/crombolo/server'
import AddToCart from '../shared/AddToCart.tsx'
import CartLink from '../shared/CartLink.tsx'

export default async function ShopPage() {
  const [mug] = await site().commerce.products([{ handle: 'ceramic-mug' }])
  return <main><CartLink />{mug ? <AddToCart product={mug} /> : null}</main>
}
`,
    })
    const id = cookieOf(await s.post('add', { variant: MUG, quantity: '3' })) as string
    const docs = new DocumentRepository(s.h.server.db, { nodeState: s.h.server.schema.nodeState })
    const shop = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: (await new ContentTypeRepository(s.h.server.db).byAlias('shopPage'))
        ?.key as string,
      parentKey: null,
      variants: [{ culture: null, segment: null, name: 'Shop' }],
      values: [],
    })
    await docs.publish(shop.key, null)
    s.h.server.cache.invalidate()
    await s.h.server.cache.fresh()
    const url = (await s.h.server.cache.urls(shop.key))[0]?.url as string
    const page = await s.h.server.fetch(
      new Request(`${ORIGIN}${url}`, { headers: { cookie: sent(id) } }),
    )
    const html = await page.text()
    expect(page.headers.get('cache-control') ?? '').not.toContain('private')
    expect(html).toContain('action="/crombolo/actions/cart.add"')
    expect(html).toContain(`value="${MUG}"`)
    expect(html).toContain('class="cart-link"')
    expect(html).not.toContain(id)
    expect(html).not.toMatch(/cart-link-count"[^>]*>3/)
  })

  test('the cart link points at the published Cart page', async () => {
    const s = await cartSite({
      'components/content-types/commerceCart.tsx': `import CartLink from '../shared/CartLink.tsx'

export default function CommerceCart() {
  return <nav><CartLink /></nav>
}
`,
    })
    const html = await (await s.page()).text()
    expect(html).toMatch(/<a class="cart-link" href="\/"/)
  })
})

describe(`the Cart page type (${dialectUnderTest})`, () => {
  test('is made and offered only on a site that names a shop', async () => {
    const withShop = await signedInServer({ config: { commerce: sampleCommerce() } })
    open.push(withShop)
    const offered = async (h: Harness) => {
      const answer = await h.json<{ items: { id: string }[] }>(
        `${V1}/document-type/allowed-at-root?skip=0&take=100`,
      )
      return answer.items.map((i) => i.id)
    }
    expect(
      await new ContentTypeRepository(withShop.server.db).byKey(COMMERCE_CART_TYPE_KEY),
    ).toBeTruthy()
    expect(await offered(withShop)).toContain(COMMERCE_CART_TYPE_KEY)

    const without = await signedInServer()
    open.push(without)
    expect(
      await new ContentTypeRepository(without.server.db).byKey(COMMERCE_CART_TYPE_KEY),
    ).toBeFalsy()
    expect(await offered(without)).not.toContain(COMMERCE_CART_TYPE_KEY)
  })
})

describe('crombolo commerce add', () => {
  test('writes the kit; refreshes what is unchanged and keeps what the site changed', () => {
    const root = siteDir('commerce-kit-')
    const first = writeKit(root, 'plain')
    expect(first.every((f) => f.state === 'written')).toBe(true)
    expect(first.map((f) => f.path)).toContain('components/client/add-to-cart.ts')
    expect(writeKit(root, 'plain').every((f) => f.state === 'unchanged')).toBe(true)

    const record = join(root, COMMERCE_FILES_RECORD)
    const kit = join(root, 'kit')
    for (const [path, text] of kitFiles('plain'))
      writeFiles(kit, { [`common/${path}`]: `${text}// newer\n` })
    writeFileSync(join(root, 'actions', 'cart.ts'), '// mine\n')
    const second = writeKit(root, 'plain', kit)
    expect(second.find((f) => f.path === 'actions/cart.ts')?.state).toBe('kept')
    expect(second.find((f) => f.path === 'components/shared/Cart.tsx')?.state).toBe('refreshed')
    expect(readFileSync(join(root, 'actions', 'cart.ts'), 'utf8')).toBe('// mine\n')
    expect(readFileSync(record, 'utf8')).toContain('components/shared/Cart.tsx')
  })

  test('the React kit writes client components in place of the plain modules', () => {
    const paths = [...kitFiles('react').keys()]
    expect(paths).toContain('components/shared/AddToCartForm.tsx')
    expect(paths).not.toContain('components/client/add-to-cart.ts')
    expect(kitFiles('react').get('components/shared/CartCount.tsx')).toContain("'use client'")
  })

  test("puts the cart among the config's actions, once", () => {
    const plain = `import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({ siteName: 'Shop' })
`
    const added = withCartAction(plain) as string
    expect(added).toContain("import * as cart from '#actions/cart.ts'")
    expect(added).toContain('actions: { cart },')
    expect(withCartAction(added)).toBe(added)
    const listed = withCartAction(`import * as notes from '#actions/notes.ts'
import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({ actions: { notes } })
`) as string
    expect(listed).toContain('actions: { cart, notes }')
    expect(withCartAction('export default {}')).toBeUndefined()
  })

  test('runs from the command line, and says what it did', () => {
    const site = siteDir('commerce-add-')
    writeFiles(site, {
      'schema/schema.ts': SCHEMA_TS,
      'package.json': JSON.stringify({ name: 's', type: 'module' }),
      'crombolo.config.ts': `import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({})
`,
    })
    const done = Bun.spawnSync(
      [
        'bun',
        join(ROOT, 'packages/cli/bin/crombolo.ts'),
        'commerce',
        'add',
        '--react',
        '-o',
        'json',
      ],
      {
        cwd: site,
        env: {
          ...process.env,
          CROMBOLO_DB: 'sqlite',
          CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
          CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
        },
      },
    )
    expect(done.exitCode, done.stderr.toString()).toBe(0)
    const answer = JSON.parse(done.stdout.toString())
    expect(answer.config).toBe('updated')
    expect(answer.files.map((f: { path: string }) => f.path)).toContain(
      'components/shared/AddToCartForm.tsx',
    )
    expect(readFileSync(join(site, 'crombolo.config.ts'), 'utf8')).toContain('actions: { cart }')
  })
})
