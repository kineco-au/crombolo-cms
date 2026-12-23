/**
 * Story 576: Harbourstone sells its bottlings. The template demo, from its own files, on
 * the sample shop with its catalogue: a bottling page's price and Add to cart, the Shop
 * with its single malts filtered and its gifts, a gift's page, search with products apart,
 * and a bottling bought into the cart. The catalogue passes the conformance suite, and is
 * the same file in each demo, ready for `crombolo commerce stock` (story 578).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type SampleCart, sampleCommerce } from '@crombolo/commerce-sample'
import { catalogueProblems, commerceConnectorConformance } from '@crombolo/core'
import { FormEntryRepository } from '@crombolo/data'
import { compileSeed, installBundleContent } from '@crombolo/server'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import catalogue from '../sites/harbourstone/catalogue.ts'
import { shop } from '../sites/harbourstone/shop.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'

const SITE = join(import.meta.dir, '..', 'sites', 'harbourstone')
const carts = new Map<string, SampleCart>()

let h: Harness
let root: string

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'harbourstone-shop-'))
  for (const part of ['schema', 'components', 'css', 'content', 'package.json'])
    cpSync(join(SITE, part), join(root, part), { recursive: true })
  h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.crombolo'),
      stylesheetsDir: join(root, 'css'),
      mediaDir: join(root, 'media'),
      commerce: sampleCommerce({ catalogue, carts }),
    },
  })
  const build = await compileSeed(h.server.db, h.server.config)
  expect(build.findings).toEqual([])
  const dir = join(root, 'seed-package')
  writeSeedPackage(build, dir)
  await installBundleContent(h.server.db, h.server.config, {
    bundle: dir,
    withoutSchema: true,
    withoutFiles: true,
    backupTaken: true,
    publish: true,
  })
  h.server.cache.invalidate()
  await h.server.cache.fresh()
  await h.server.jobs.runSearchIndexing()
}, 180_000)

afterAll(async () => {
  await h?.server.close().catch(() => {})
  if (root) rmSync(root, { recursive: true, force: true })
})

const page = async (path: string, cookie?: string) => {
  const response = await h.server.fetch(
    new Request(`${ORIGIN}${path}`, cookie ? { headers: { cookie } } : {}),
  )
  return { status: response.status, html: await response.text(), response }
}

describe('its contact form, converted (751)', () => {
  test('is drawn in its words, refuses as it did and keeps what is sent under the key it had', async () => {
    const { html } = await page('/contact')
    const form = html
      .split('<form ')
      .find((part) => part.includes('data-form="contactEnquiry"'))
      ?.split('</form>')[0] as string
    expect(form).toContain('>Send message</button>')
    expect(form).toContain(
      'placeholder="Preferred dates, party size, or the bottling you are after."',
    )
    expect(form).toMatch(/<option[^>]*selected[^>]*>Book a distillery visit/)
    const send = (answers: Record<string, string>, accept: string) => {
      const body = new FormData()
      for (const [tag] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g))
        body.append(/name="([^"]+)"/.exec(tag)?.[1] ?? '', /value="([^"]*)"/.exec(tag)?.[1] ?? '')
      for (const [name, value] of Object.entries(answers)) body.append(name, value)
      return h.server.fetch(
        new Request(new URL(/action="([^"]+)"/.exec(form)?.[1] as string, ORIGIN), {
          method: 'POST',
          body,
          redirect: 'manual',
          headers: { 'sec-fetch-site': 'same-origin', accept },
        }),
      )
    }
    const refused = await send({ topic: 'Trade and allocation' }, 'application/json')
    expect(
      ((await refused.json()) as { errors: { message: string }[] }).errors.map((e) => e.message),
    ).toEqual([
      'We need a name to reply to',
      'We need an email address to reply to',
      'We need the company name for a trade enquiry',
      'Tell us what you are after',
      'We cannot store your message without this',
    ])
    const sent = await send(
      {
        visitorName: 'Ada',
        visitorEmail: 'ada@example.test',
        topic: 'Press',
        phone: '0800',
        message: 'Hello',
        consent: 'true',
      },
      'text/html',
    )
    expect(sent.status).toBe(303)
    const cookie = sent.headers
      .getSetCookie()
      .map((one) => one.split(';')[0])
      .join('; ')
    expect((await page('/contact', cookie)).html).toContain(
      'Received. We answer from the stillhouse office within two working days.',
    )
    const { items } = await new FormEntryRepository(h.server.db).list({ includeSpam: true })
    expect(items).toHaveLength(1)
    expect(items[0]?.formKey).toBe('7b1f4c20-9a63-4e18-8d25-3c6f5a1e9b04')
    expect(items[0]?.values.find(({ fieldAlias }) => fieldAlias === 'phone')?.sensitive).toBe(true)
  })
})

describe('Harbourstone sells its bottlings', () => {
  test('a bottling page has its price and Add to cart', async () => {
    const { status, html } = await page('/bottlings/haar')
    expect(status).toBe(200)
    expect(html).toContain('From <span class="price-now">A$34.00</span>')
    expect(html).toContain('class="add-to-cart"')
    expect(html).toContain('value="sample:variant:HAAR-700"')
    expect(html).toContain('"@type":"Product"')
  })

  test('the Shop lists the single malts with filters, links each to its page, and the gifts', async () => {
    const { status, html } = await page('/shop')
    expect(status).toBe(200)
    expect(html).toContain('Single malts')
    expect(html).toContain('class="product-filters"')
    expect(html).toContain('href="/bottlings/haar"')
    expect(html).toContain('Gifts')
    expect(html).toContain('href="/shop/tide-tasting-set"')
    const filtered = await page('/shop?size=200-ml')
    expect(filtered.html).toContain('Low Water')
    expect(filtered.html).not.toContain('Ember Strand')
  })

  test('a gift has a page beneath the Shop, and a handle the shop lacks is not found', async () => {
    const gift = await page('/shop/harbourstone-glass')
    expect(gift.status).toBe(200)
    expect(gift.html).toContain('Harbourstone tasting glass')
    expect(gift.html).toContain('A$18.00')
    expect((await page('/shop/no-such-thing')).status).toBe(404)
  })

  test('search shows the shop’s products apart from the pages', async () => {
    const { html } = await page('/search?q=tide')
    expect(html).toContain('In the shop')
    expect(html).toContain('Tide tasting set')
    expect(html).toContain('On the site')
  })

  test('a bottling bought is in the cart, and the header links to it', async () => {
    const added = await h.server.fetch(
      new Request(`${ORIGIN}/crombolo/actions/cart.add`, {
        method: 'POST',
        body: new URLSearchParams({ variant: 'sample:variant:NEAP-200', quantity: '2' }),
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
      }),
    )
    expect(await added.json()).toEqual({ ok: true, value: { quantity: 2 } })
    const cookie = (added.headers.get('set-cookie') ?? '').split(';')[0] as string
    const cart = await page('/cart', cookie)
    expect(cart.status).toBe(200)
    expect(cart.html).toContain('Neap Tide (200 ml)')
    expect(cart.html).toContain('A$96.00')
    expect(cart.html).toContain('class="cart-link"')
    expect((await page('/')).html).toContain('href="/cart"')
  })

  test('story 578: the Account page is linked, and offers sign-in, only with customer accounts', async () => {
    const link = 'href="/account"'
    expect((await page('/')).html).not.toContain(link)
    const without = await page('/account')
    expect(without.status).toBe(200)
    expect(without.html).not.toContain('account-sign-in')
    process.env.SHOPIFY_SHOP_ID = '123'
    process.env.SHOPIFY_CUSTOMER_CLIENT_ID = 'shp_client'
    try {
      h.server.cache.invalidate()
      expect((await page('/')).html).toContain(link)
      const { html } = await page('/account')
      expect(html).toContain('href="/umbraco/members/external/shop?returnUrl=%2Faccount"')
      expect(html).not.toContain('Sign out')
    } finally {
      delete process.env.SHOPIFY_SHOP_ID
      delete process.env.SHOPIFY_CUSTOMER_CLIENT_ID
      h.server.cache.invalidate()
    }
  })

  test('story 578: its config loads, with no sign-in on the sample shop', async () => {
    const { default: config } = await import('../sites/harbourstone/crombolo.config.ts')
    expect(config.commerce?.name).toBeDefined()
    expect(config.memberIdentityProviders).toEqual([])
  })

  test('story 578: its shop has customer sign-in once the store’s settings name one', () => {
    const settings = {
      SHOPIFY_STORE: 'a-store',
      SHOPIFY_STOREFRONT_TOKEN: 'token',
      SHOPIFY_CLIENT_ID: 'id',
      SHOPIFY_CLIENT_SECRET: 'secret',
    }
    const given = { SHOPIFY_SHOP_ID: '123', SHOPIFY_CUSTOMER_CLIENT_ID: 'shp_client' }
    const before = { ...process.env }
    try {
      Object.assign(process.env, settings)
      expect(shop().customerSignIn).toBeUndefined()
      Object.assign(process.env, given)
      expect(shop().customerSignIn?.provider().clientId).toBe('shp_client')
    } finally {
      for (const name of Object.keys({ ...settings, ...given }))
        if (before[name] === undefined) delete process.env[name]
        else process.env[name] = before[name]
    }
  })

  test('its catalogue passes the conformance suite', async () => {
    const report = await commerceConnectorConformance({
      connector: sampleCommerce({ catalogue }),
      product: 'haar',
      collection: 'single-malts',
      word: 'tide',
      cart: { variant: 'sample:variant:HAAR-700' },
    })
    expect(report.checks.filter((c) => !c.ok)).toEqual([])
  })

  test('its catalogue file is a catalogue, the same in each demo, its images in the media', () => {
    expect(catalogueProblems(catalogue)).toEqual([])
    const file = readFileSync(join(SITE, 'catalogue.ts'), 'utf8')
    for (const demo of ['harbourstone-next', 'harbourstone-spa'])
      expect(readFileSync(join(SITE, '..', demo, 'catalogue.ts'), 'utf8')).toBe(file)
    const images = catalogue.products.flatMap((p) => (p.image ? [p.image] : []))
    expect(images).toHaveLength(4)
    for (const image of images) expect(existsSync(join(SITE, image)), image).toBe(true)
  })
})
