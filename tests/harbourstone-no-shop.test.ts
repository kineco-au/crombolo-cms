/**
 * Story 576: Harbourstone's bundle imported into a site that names no shop. The shop's
 * two built-in types are added, so its Shop and Cart pages arrive, and every page serves
 * without the shop: the bottlings with no price, the Shop with no products, the cart empty.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { buildBundleFromDirectory, installBundleContent } from '@crombolo/server'
import { checkBundle } from '@crombolo/transfer'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'

const SITE = join(import.meta.dir, '..', 'sites', 'harbourstone')

let h: Harness
let root: string
let shopFindings: string[] = []

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'harbourstone-no-shop-'))
  for (const part of ['schema', 'components', 'css', 'actions', 'package.json'])
    cpSync(join(SITE, part), join(root, part), { recursive: true })
  const cart = await import(join(root, 'actions', 'cart.ts'))
  const bottlings = await import(join(root, 'actions', 'bottlings.ts'))
  h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.crombolo'),
      stylesheetsDir: join(root, 'css'),
      mediaDir: join(root, 'media'),
      actions: { cart, bottlings },
    },
  })
  const built = await buildBundleFromDirectory(SITE)
  expect(built.problems).toEqual([])
  if (!built.seed?.set) throw new Error('no seed')
  const check = await checkBundle(h.server.db, built.seed.set)
  expect(check.outstanding).toEqual([])
  shopFindings = check.findings.filter((f) => f.code === 'shop-type-added').map((f) => f.message)
  const dir = join(root, 'seed-package')
  writeSeedPackage(built.seed, dir)
  await installBundleContent(h.server.db, h.server.config, {
    bundle: dir,
    withoutSchema: true,
    withoutFiles: true,
    backupTaken: true,
    publish: true,
  })
  h.server.cache.invalidate()
  await h.server.cache.fresh()
}, 180_000)

afterAll(async () => {
  await h?.server.close().catch(() => {})
  if (root) rmSync(root, { recursive: true, force: true })
})

const page = async (path: string) => {
  const response = await h.server.fetch(new Request(`${ORIGIN}${path}`))
  return { status: response.status, html: await response.text() }
}

describe('Harbourstone on a site with no shop', () => {
  test('the check says the shop’s two types are added, and blocks nothing', async () => {
    expect(shopFindings.sort()).toEqual([
      'the shop\'s "Cart" type is added here, ready for when a shop is set up',
      'the shop\'s "Product catalogue" type is added here, ready for when a shop is set up',
    ])
    const types = new ContentTypeRepository(h.server.db)
    expect((await types.byAlias('commerceCart'))?.name).toBe('Cart')
    expect((await types.byAlias('productCatalogue'))?.name).toBe('Product catalogue')
  })

  test('every page serves, with nothing of the shop in it', async () => {
    const home = await page('/')
    expect(home.status).toBe(200)
    const bottling = await page('/bottlings/haar')
    expect(bottling.status).toBe(200)
    expect(bottling.html).toContain('Haar')
    expect(bottling.html).not.toContain('class="add-to-cart"')
    const shop = await page('/shop')
    expect(shop.status).toBe(200)
    expect(shop.html).not.toContain('class="price-now"')
    expect(shop.html).not.toContain('href="/shop/tide-tasting-set"')
    const cart = await page('/cart')
    expect(cart.status).toBe(200)
  })
})
