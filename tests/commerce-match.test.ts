/**
 * Story 575: `crombolo commerce match` sets each page's product picker from the
 * SKUs it holds. Against the sample connector: a match, several SKUs, a SKU on two
 * products, one on none, a page already set kept and replaced with --replace, a
 * second run changing nothing, --dry-run, the workspace of its own and --workspace,
 * a shop that cannot match by SKU, and --into naming the wrong kind.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DocumentAggregate } from '@crombolo/core'
import { UserGroupRepository, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { matchPage, skusIn } from '../packages/cli/src/support/commerce-match.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const PICKER = `import { dataType } from '@crombolo/crombolo/schema'

export const products = dataType({
  name: 'Products',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
})
`
const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { products } from '../data-types/products.type.ts'

export const productPage = pageType({
  name: 'Product page',
  allowAtRoot: true,
  properties: {
    sku: { type: textstring, name: 'SKU' },
    products: { type: products, name: 'Products' },
  },
})
`
const SHOP = `import { sampleCommerce } from '@crombolo/commerce-sample'

const base = sampleCommerce()
const one = async (sku, call) => (await base.bySkus([sku], call)).get(sku) ?? []

export default {
  commerce: {
    ...base,
    async bySkus(skus, call) {
      const found = await base.bySkus(skus, call)
      if (found.has('DUP')) found.set('DUP', [...(await one('HOUSE-250', call)), ...(await one('MUG-S', call))])
      return found
    },
  },
}
`
const NO_SKUS = `import { sampleCommerce } from '@crombolo/commerce-sample'

const { bySkus: _, ...shop } = sampleCommerce()
export default { commerce: shop }
`

const sites: LocalSite[] = []
afterEach(() => {
  while (sites.length > 0) rmSync(sites.pop()?.dir as string, { recursive: true, force: true })
})

type Run = { code: number | null; out: string; err: string }
const ok = (run: Run) => {
  expect(run.code, run.err || run.out).toBe(0)
  return run
}

function shopSite(): LocalSite {
  const site = localSite('commerce-match')
  sites.push(site)
  writeFiles(site.dir, {
    'components/data-types/products.type.ts': PICKER,
    'components/content-types/productPage.type.ts': PAGE,
  })
  writeFileSync(join(site.dir, 'crombolo.config.ts'), SHOP)
  ok(cliLive(site, ['types', 'sync']))
  return site
}

const page = (site: LocalSite, path: string, sku?: string, extra: string[] = []) =>
  ok(
    cliLive(site, [
      'content',
      'new',
      path,
      '--type',
      'productPage',
      ...(sku ? ['--set', `sku=${sku}`] : []),
      ...extra,
    ]),
  )

const match = (site: LocalSite, extra: string[] = [], env: Record<string, string> = {}) =>
  cliLive(
    site,
    ['commerce', 'match', '--by', 'sku', '--property', 'sku', '--into', 'products', ...extra],
    env,
  )

interface Matched {
  name: string
  outcome: string
  products: Array<{ handle: string }>
  missing: string[]
  ambiguous: Array<{ sku: string; products: string[] }>
}
const report = (run: Run) => JSON.parse(ok(run).out) as Matched[]
const byName = (rows: Matched[]) => Object.fromEntries(rows.map((r) => [r.name, r]))

const held = (site: LocalSite, path: string) => {
  const shown = JSON.parse(ok(cliLive(site, ['content', 'show', path, '-o', 'json'])).out) as {
    values: Array<{ property: string; value: unknown }>
  }
  const value = shown.values.find((v) => v.property === 'products')?.value
  return Array.isArray(value) ? value.map((v) => (v as { handle: string }).handle) : []
}

describe('crombolo commerce match', () => {
  test('matches by SKU, reports what it could not, and changes only what is new when run again', () => {
    const site = shopSite()
    page(site, '/Coffee', 'HOUSE-250')
    page(site, '/Pair', 'HOUSE-250, MUG-S\nHOUSE-1000')
    page(site, '/Unknown', 'NOPE-1')
    page(site, '/Twice', 'DUP')
    page(site, '/Bare')

    const dry = byName(report(match(site, ['--dry-run', '-o', 'json'])))
    expect(dry.Coffee?.outcome).toBe('matched')
    expect(held(site, '/Coffee')).toEqual([])

    const first = byName(report(match(site, ['-o', 'json'])))
    expect(first.Coffee).toMatchObject({
      outcome: 'matched',
      products: [{ handle: 'house-blend-coffee' }],
    })
    expect(first.Pair?.products.map((p) => p.handle)).toEqual(['house-blend-coffee', 'ceramic-mug'])
    expect(first.Unknown).toMatchObject({ outcome: 'not-found', missing: ['NOPE-1'] })
    expect(first.Twice?.outcome).toBe('not-found')
    expect(first.Twice?.ambiguous).toEqual([
      { sku: 'DUP', products: ['House blend coffee', 'Ceramic mug'] },
    ])
    expect(first.Bare?.outcome).toBe('no-sku')
    expect(held(site, '/Coffee')).toEqual(['house-blend-coffee'])
    expect(held(site, '/Pair')).toEqual(['house-blend-coffee', 'ceramic-mug'])

    const words = ok(match(site)).out
    expect(words).toContain('already set')
    expect(words).toContain('NOPE-1: no product holds it')
    expect(words).toContain('DUP: on 2 products, House blend coffee, Ceramic mug')
    expect(words).toContain('0 matched')

    ok(cliLive(site, ['content', 'update', '/Coffee', '--set', 'sku=MUG-S']))
    const kept = byName(report(match(site, ['-o', 'json'])))
    expect(kept.Coffee?.outcome).toBe('differs')
    expect(held(site, '/Coffee')).toEqual(['house-blend-coffee'])
    const replaced = byName(report(match(site, ['--replace', '-o', 'json'])))
    expect(replaced.Coffee?.outcome).toBe('replaced')
    expect(held(site, '/Coffee')).toEqual(['ceramic-mug'])
  }, 120_000)

  test('in the workspace named, opened if there is none; with none named, refused', async () => {
    const site = shopSite()
    page(site, '/Coffee', 'HOUSE-250')
    page(site, '/Mug', 'MUG-S')
    const names = () =>
      withSiteDb(site, async (db) =>
        (await new WorkspaceRepository(db).all())
          .map((w) => w.name)
          .filter((n) => n !== 'The change'),
      )

    // Story 669: a workspace named that is not there is opened.
    const into = ok(match(site, ['--workspace', 'Products'])).out
    expect(into).toContain('Saved in the workspace "Products"')
    expect(await names()).toEqual(['Products'])
    expect(held(site, '/Coffee')).toEqual([])
    const none = cli(site, ['commerce', 'match', '--by=sku', '--property=sku', '--into=products'])
    expect(none.code).toBe(2)
    expect(none.err).toContain('Name a workspace to make this change in')
    expect(await names()).toEqual(['Products'])
  }, 120_000)

  test('names and changes only the pages someone signed in may open', async () => {
    const site = shopSite()
    const at = JSON.parse(page(site, '/Coffee', 'HOUSE-250', ['-o', 'json']).out) as { key: string }
    page(site, '/Mug', 'MUG-S')
    await withSiteDb(site, async (db) => {
      const groups = new UserGroupRepository(db)
      const { id: _, ...admins } = (await groups.byAlias('admin')) as NonNullable<
        Awaited<ReturnType<typeof groups.byAlias>>
      >
      const top = { root: true, key: null }
      const document = { root: false, key: at.key }
      const startNodes = { document, media: top, element: top, blueprint: top }
      const key = crypto.randomUUID()
      await groups.save({ ...admins, key, alias: 'coffee', name: 'Coffee', startNodes })
    })
    ok(cliLive(site, ['users', 'new', 'ada@example.com', '--group', 'coffee', '--password']))
    await keepSignIn(site, await sessionFor(site, 'ada@example.com'))
    expect(report(match(site, ['-o', 'json'])).map((r) => r.name)).toEqual(['Coffee'])
  }, 120_000)

  test('a shop that cannot match by SKU, or --into naming another kind, is refused in words', () => {
    const site = shopSite()
    page(site, '/Coffee', 'HOUSE-250')
    const wrong = cliLive(site, [
      'commerce',
      'match',
      '--by',
      'sku',
      '--property',
      'products',
      '--into',
      'sku',
    ])
    expect(wrong.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(wrong.err + wrong.out).toContain('"sku" on Product page is not a product picker.')
    const none = cliLive(site, [
      'commerce',
      'match',
      '--by',
      'sku',
      '--property',
      'sku',
      '--into',
      'nothing',
    ])
    expect(none.code).toBe(ERROR_KINDS.not_found.exitCode)
    writeFileSync(join(site.dir, 'crombolo.config.ts'), NO_SKUS)
    const refused = match(site)
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err + refused.out).toContain('Sample cannot find products by SKU')
  }, 120_000)
})

describe('the matching', () => {
  const doc = (values: Array<{ alias: string; value: unknown }>) =>
    ({
      key: 'k',
      values: values.map((v) => ({ ...v, culture: null, segment: null })),
    }) as unknown as DocumentAggregate
  const item = (id: string, title = id) => ({
    kind: 'product' as const,
    id,
    handle: id,
    title,
    status: 'active' as const,
  })

  test('SKUs separated by commas or lines, each once', () => {
    expect(skusIn(' A-1, B-2\nA-1\r\n ,C ')).toEqual(['A-1', 'B-2', 'C'])
    expect(skusIn(null)).toEqual([])
    expect(skusIn(1234)).toEqual(['1234'])
  })

  test('a page holding the same products is already set; others are kept unless replacing', () => {
    const found = new Map([['A', [item('a')]]])
    const same = doc([
      { alias: 'sku', value: 'A' },
      { alias: 'products', value: [{ id: 'a', handle: 'a' }] },
    ])
    expect(matchPage(same, 'P', 'sku', 'products', found, false).outcome).toBe('already')
    const other = doc([
      { alias: 'sku', value: 'A' },
      { alias: 'products', value: [{ id: 'b', handle: 'b' }] },
    ])
    expect(matchPage(other, 'P', 'sku', 'products', found, false).outcome).toBe('differs')
    expect(matchPage(other, 'P', 'sku', 'products', found, true).outcome).toBe('replaced')
  })
})
