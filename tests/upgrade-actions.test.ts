/**
 * Story 646: a site keeping server actions in `actions/`, listed in its config and imported
 * as `#actions/…`, is refused at start, named by `crombolo upgrade check` and moved into
 * `components/actions/` by `--fix`; a module already there moves nothing.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  ActionsBeforeError,
  actionsBefore,
  type CromboloConfig,
  describeBootFailure,
  hasActionsBefore,
  loadConfig,
} from '@crombolo/server'
import {
  applyActionsMove,
  planActionsMove,
  withoutActionsKey,
} from '../packages/cli/src/support/upgrade-actions.ts'
import { createServer } from './support/harness.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

const made: string[] = []
afterEach(() => {
  while (made.length > 0) rmSync(made.pop() as string, { recursive: true, force: true })
})

const CONFIG = `import { defineConfig } from '@crombolo/crombolo'
import * as bottlings from '#actions/bottlings.ts'
import * as cart from '#actions/cart.ts'
import * as profile from '#actions/members/profile.ts'

export default defineConfig({
  siteAccess: 'public',
  // Server actions a page's forms post to (story 219): each export is one.
  actions: { cart, bottlings, profile },
  routeTimeoutMs: 5000,
})
`
const CART = `import { price } from './shared/price.ts'

export async function add(form: FormData) {
  return { ok: price(Number(form.get('qty'))) > 0 }
}
`
const PRICE = 'export const price = (qty: number) => qty * 12\n'
const BOTTLINGS = `export async function reserve() {
  return { ok: true }
}
`
const PROFILE = `import { price } from '../shared/price.ts'

export async function save() {
  return { ok: price(1) > 0 }
}
`
const PRODUCT_VIEW = `import { add } from '#actions/cart.ts'
import { reserve } from '#actions/bottlings.ts'

export default function Product() {
  return <form action={add}><button formAction={reserve}>Reserve</button></form>
}
`
const ACCOUNT_VIEW = `import * as profile from '#actions/members/profile.ts'
import { Layout } from '../shared/layout.tsx'

export default function Account() {
  return <Layout><form action={profile.save} /></Layout>
}
`
const LAYOUT =
  'export function Layout({ children }: { children?: unknown }) {\n  return children\n}\n'
const PACKAGE = {
  name: 'old-actions-site',
  private: true,
  type: 'module',
  imports: { '#actions/*': './actions/*' },
  dependencies: { '@crombolo/crombolo': '0.104.0' },
}

function write(dir: string, path: string, text: string) {
  const file = join(dir, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

/** A site made since story 219: three action modules, two views importing them. */
function oldSite(): LocalSite {
  const site = localSite('upgrade-actions')
  made.push(site.dir)
  write(site.dir, 'crombolo.config.ts', CONFIG)
  write(site.dir, 'package.json', `${JSON.stringify(PACKAGE, null, 2)}\n`)
  write(site.dir, 'actions/cart.ts', CART)
  write(site.dir, 'actions/bottlings.ts', BOTTLINGS)
  write(site.dir, 'actions/members/profile.ts', PROFILE)
  write(site.dir, 'actions/shared/price.ts', PRICE)
  write(site.dir, 'components/content-types/product/product.tsx', PRODUCT_VIEW)
  write(site.dir, 'components/content-types/account/account.tsx', ACCOUNT_VIEW)
  write(site.dir, 'components/shared/layout.tsx', LAYOUT)
  return site
}

/** The site's config as the server would read it, its `actions` list included. */
const configOf = (site: LocalSite): CromboloConfig =>
  ({ ...site.config, actions: { cart: {} } }) as CromboloConfig

const read = (site: LocalSite, path: string) => readFileSync(join(site.dir, path), 'utf8')

describe('the old place found', () => {
  test('each module, each view importing it, the config and package.json are named', () => {
    const site = oldSite()
    const plan = planActionsMove(configOf(site))
    expect(plan.found).toEqual({
      modules: [
        'actions/bottlings.ts',
        'actions/cart.ts',
        'actions/members/profile.ts',
        'actions/shared/price.ts',
      ],
      config: true,
      packageImport: true,
    })
    expect(plan.importers).toEqual([
      { file: 'components/content-types/account/account.tsx', modules: ['members/profile'] },
      { file: 'components/content-types/product/product.tsx', modules: ['bottlings', 'cart'] },
    ])
    expect(plan.blocks).toEqual([])
  })

  test('upgrade check reports it and changes nothing', () => {
    const site = oldSite()
    const run = cli(site, ['upgrade', 'check'])
    expect(run.err).not.toContain('Error')
    expect(run.out).toContain('action   actions/cart.ts')
    expect(run.out).toContain('action   actions/members/profile.ts')
    expect(run.out).toContain(
      'imports  components/content-types/product/product.tsx: bottlings, cart',
    )
    expect(run.out).toContain('config   crombolo.config.ts lists actions')
    expect(run.out).toContain('package  package.json maps #actions/*')
    expect(run.out).toContain('crombolo upgrade check --fix')
    expect(existsSync(join(site.dir, 'actions/cart.ts'))).toBe(true)
    expect(existsSync(join(site.dir, 'components/actions'))).toBe(false)
  }, 60_000)
})

describe('the move', () => {
  test('--fix moves every module, rewrites the imports, and empties the config and package.json of them', () => {
    const site = oldSite()
    const run = cli(site, ['upgrade', 'check', '--fix'])
    expect(run.code).toBe(0)
    expect(run.out).toContain('moved    components/actions/cart.ts')
    expect(existsSync(join(site.dir, 'actions'))).toBe(false)
    expect(read(site, 'components/actions/cart.ts')).toBe(CART)
    expect(read(site, 'components/actions/members/profile.ts')).toBe(PROFILE)
    expect(read(site, 'components/actions/shared/price.ts')).toBe(PRICE)
    expect(read(site, 'components/content-types/product/product.tsx')).toContain(
      "import { add } from '../../actions/cart.ts'\nimport { reserve } from '../../actions/bottlings.ts'",
    )
    expect(read(site, 'components/content-types/account/account.tsx')).toContain(
      "import * as profile from '../../actions/members/profile.ts'\nimport { Layout } from '../shared/layout.tsx'",
    )
    const config = read(site, 'crombolo.config.ts')
    expect(config).not.toContain('actions')
    expect(config).toBe(`import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({
  siteAccess: 'public',
  routeTimeoutMs: 5000,
})
`)
    const pkg = JSON.parse(read(site, 'package.json'))
    expect(pkg.imports).toBeUndefined()
    expect(pkg.dependencies).toEqual(PACKAGE.dependencies)
    const after = loadConfig({ ...site.config }, site.dir)
    expect(hasActionsBefore(actionsBefore(after))).toBe(false)
    expect(cli(site, ['upgrade', 'check']).out).not.toContain('actions/')
  }, 60_000)

  test('other subpath imports in package.json are kept', () => {
    const site = oldSite()
    write(
      site.dir,
      'package.json',
      JSON.stringify({ ...PACKAGE, imports: { ...PACKAGE.imports, '#lib/*': './lib/*' } }),
    )
    const config = configOf(site)
    expect(applyActionsMove(config, planActionsMove(config))).toBe(true)
    expect(JSON.parse(read(site, 'package.json')).imports).toEqual({ '#lib/*': './lib/*' })
  })

  test('a relative import from a view into actions/ follows the module', () => {
    const site = oldSite()
    write(
      site.dir,
      'components/shared/buy.tsx',
      "import { add } from '../../actions/cart.ts'\nexport const Buy = () => <form action={add} />\n",
    )
    const config = configOf(site)
    expect(applyActionsMove(config, planActionsMove(config))).toBe(true)
    expect(read(site, 'components/shared/buy.tsx')).toContain("from '../actions/cart.ts'")
  })
})

describe('what stops the move', () => {
  test('a module already in components/actions/ moves nothing and is named', () => {
    const site = oldSite()
    write(site.dir, 'components/actions/cart.ts', 'export async function empty() {}\n')
    const config = configOf(site)
    const plan = planActionsMove(config)
    expect(plan.blocks).toEqual([
      {
        file: 'components/actions/cart.ts',
        reason: 'is already there, so actions/cart.ts cannot move to it',
      },
    ])
    expect(applyActionsMove(config, plan)).toBe(false)
    const run = cli(site, ['upgrade', 'check', '--fix'])
    expect(run.code).toBe(21)
    expect(run.out).toContain(
      'stops    components/actions/cart.ts is already there, so actions/cart.ts cannot move to it',
    )
    expect(run.out).toContain('Nothing was moved')
    expect(read(site, 'components/actions/cart.ts')).toBe('export async function empty() {}\n')
    expect(read(site, 'actions/cart.ts')).toBe(CART)
    expect(read(site, 'crombolo.config.ts')).toBe(CONFIG)
    expect(read(site, 'components/content-types/product/product.tsx')).toBe(PRODUCT_VIEW)
    expect(JSON.parse(read(site, 'package.json')).imports).toEqual(PACKAGE.imports)
  }, 60_000)

  test('a module reaching outside components/ once moved is named, and nothing moves', () => {
    const site = oldSite()
    write(site.dir, 'lib/tax.ts', 'export const tax = 0.1\n')
    write(site.dir, 'actions/cart.ts', `import { tax } from '../lib/tax.ts'\n${CART}`)
    const config = configOf(site)
    const plan = planActionsMove(config)
    expect(plan.blocks.map((block) => block.file)).toEqual(['actions/cart.ts'])
    expect(plan.blocks[0]?.reason).toContain('../lib/tax.ts')
    expect(applyActionsMove(config, plan)).toBe(false)
    expect(existsSync(join(site.dir, 'components/actions'))).toBe(false)
  })
})

describe('a site with no actions in the old place', () => {
  test('is left untouched', () => {
    const site = localSite('upgrade-actions-none')
    made.push(site.dir)
    write(site.dir, 'components/actions/cart.ts', CART)
    write(
      site.dir,
      'package.json',
      `${JSON.stringify({ name: 'new', imports: { '#lib/*': './lib/*' } })}\n`,
    )
    const before = read(site, 'package.json')
    const plan = planActionsMove(site.config)
    expect(hasActionsBefore(plan.found)).toBe(false)
    expect(plan.writes.size).toBe(0)
    expect(applyActionsMove(site.config, plan)).toBe(false)
    const run = cli(site, ['upgrade', 'check', '--fix'])
    expect(run.code).toBe(0)
    expect(run.out).not.toContain('actions')
    expect(read(site, 'package.json')).toBe(before)
    expect(read(site, 'crombolo.config.ts')).toBe('export default {}\n')
    expect(read(site, 'components/actions/cart.ts')).toBe(CART)
  }, 60_000)
})

describe('the start refused', () => {
  test.each([
    [
      'the config lists actions',
      (site: LocalSite) => configOf(site),
      'actions listed in crombolo.config.ts',
    ],
    [
      'an actions/ folder',
      (site: LocalSite) => {
        write(site.dir, 'actions/cart.ts', CART)
        return site.config
      },
      '1 file(s) in actions/',
    ],
    [
      'a #actions/* import',
      (site: LocalSite) => {
        write(site.dir, 'package.json', JSON.stringify(PACKAGE))
        return site.config
      },
      '#actions/* in package.json',
    ],
  ])('%s', async (_name, arrange, part) => {
    const site = localSite('upgrade-actions-boot')
    made.push(site.dir)
    const config = arrange(site)
    const refused = await createServer(config).then(
      () => undefined,
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(ActionsBeforeError)
    expect(String((refused as Error).message)).toContain(part)
    expect(String((refused as Error).message)).toContain('crombolo upgrade check --fix')
    const page = describeBootFailure(refused, 'site.sqlite')
    expect(page.detail).toContain(part)
    expect(page.remedy).toContain('crombolo upgrade check --fix')
  })
})

describe('the config edit', () => {
  test('an actions list over several lines goes with its comment', () => {
    const text = `export default {\n  port: 1,\n  // The site's actions.\n  actions: {\n    cart,\n    profile,\n  },\n  host: 'x',\n}\n`
    expect(withoutActionsKey(text)).toBe(`export default {\n  port: 1,\n  host: 'x',\n}\n`)
  })

  test('the last property, without a trailing comma', () => {
    expect(withoutActionsKey('export default {\n  port: 1,\n  actions: { cart }\n}\n')).toBe(
      'export default {\n  port: 1,\n}\n',
    )
  })
})
