/**
 * Story 641: a Shopify store's settings written into `.env` from the command line, every
 * other line kept, and the shop the site sells from shown, whether it answers and its
 * products' count, no secret ever printed.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { boundedCommerce } from '@crombolo/core'
import { shopify } from '@crombolo/shopify'
import { envSafe, withEnvValues } from '../packages/cli/src/support/env-file.ts'
import { ROOT } from '../scripts/packages.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

const sites: LocalSite[] = []
afterEach(() => {
  while (sites.length > 0) rmSync(sites.pop()?.dir as string, { recursive: true, force: true })
})

const site = (config = 'export default {}\n') => {
  const s = localSite('commerce-set')
  sites.push(s)
  writeFileSync(join(s.dir, 'crombolo.config.ts'), config)
  return s
}

const TOKEN = 'storefront-token-0123456789abcdef'
const SECRET = 'shpss_client-secret-fedcba9876543210'
const ENV = `# Seals this site's secrets. Keep it secret.
CROMBOLO_SECRET_KEY=a-test-secret-key-that-is-long-enough-to-use

# The shop
SHOPIFY_STORE=old-shop
OTHER=kept
`
const set = (store = 'my-shop', token = TOKEN, secret = SECRET) => [
  'commerce',
  'set',
  '--store',
  store,
  '--storefront-token',
  token,
  '--client-id',
  'reading-app-id',
  '--client-secret',
  secret,
]

function withStdin(s: LocalSite, args: string[], stdin: string) {
  const proc = Bun.spawnSync(['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), ...args], {
    cwd: s.dir,
    env: s.env(),
    stdin: new TextEncoder().encode(stdin),
  })
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() }
}

describe('a .env changed', () => {
  test('sets each value, replacing the first line naming it and dropping later ones', () => {
    const { text, replaced } = withEnvValues('# a\nA=1\nexport B=2\nC=3\nB=4', { B: 'x', D: 'y' })
    expect(text).toBe('# a\nA=1\nB=x\nC=3\nD=y\n')
    expect(replaced).toEqual(['B'])
    expect(withEnvValues('', { A: '1' }).text).toBe('A=1\n')
    expect(withEnvValues('A=0\r\nB=1\r\n', { A: '1' }).text).toBe('A=1\r\nB=1\r\n')
  })

  test('refuses what a .env would read back changed', () => {
    expect(envSafe('shpss_abc-123.x')).toBe(true)
    for (const bad of ['', 'a b', 'a#b', 'a$b', '"a"', "a'", 'a\\b', 'a\nb'])
      expect(envSafe(bad)).toBe(false)
  })
})

describe('crombolo commerce set', () => {
  test('writes the four settings, keeping every other line, and never prints a secret', () => {
    const s = site()
    writeFileSync(join(s.dir, '.env'), ENV)
    const run = cli(s, set())
    expect(run.code, run.err).toBe(0)
    expect(run.out.trim()).toBe(
      'Set SHOPIFY_STORE, SHOPIFY_STOREFRONT_TOKEN, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in .env.',
    )
    expect(
      readFileSync(join(s.dir, '.env'), 'utf8'),
    ).toBe(`# Seals this site's secrets. Keep it secret.
CROMBOLO_SECRET_KEY=a-test-secret-key-that-is-long-enough-to-use

# The shop
SHOPIFY_STORE=my-shop
OTHER=kept
SHOPIFY_STOREFRONT_TOKEN=${TOKEN}
SHOPIFY_CLIENT_ID=reading-app-id
SHOPIFY_CLIENT_SECRET=${SECRET}
`)
    for (const secret of [TOKEN, SECRET]) expect(run.out + run.err).not.toContain(secret)
  })

  test('a second run replaces them, and says so as JSON', () => {
    const s = site()
    writeFileSync(join(s.dir, '.env'), ENV)
    expect(cli(s, set()).code).toBe(0)
    const again = cli(s, [...set('new-shop', 'token-2', 'secret-2'), '-o', 'json'])
    expect(again.code, again.err).toBe(0)
    const answer = JSON.parse(again.out) as { set: string[]; replaced: string[] }
    expect(answer.replaced).toEqual([
      'SHOPIFY_STORE',
      'SHOPIFY_STOREFRONT_TOKEN',
      'SHOPIFY_CLIENT_ID',
      'SHOPIFY_CLIENT_SECRET',
    ])
    expect(again.out).not.toContain('token-2')
    expect(again.out).not.toContain('secret-2')
    const env = readFileSync(join(s.dir, '.env'), 'utf8')
    expect(env).toContain('CROMBOLO_SECRET_KEY=a-test-secret-key-that-is-long-enough-to-use\n')
    expect(env).toContain('SHOPIFY_STORE=new-shop\n')
    expect(env).toContain('SHOPIFY_CLIENT_SECRET=secret-2\n')
    expect(env).not.toContain(SECRET)
    expect(env.match(/SHOPIFY_/g)).toHaveLength(4)
  })

  test('makes a .env only its owner reads when there is none', () => {
    const s = site()
    expect(cli(s, set()).code).toBe(0)
    expect(statSync(join(s.dir, '.env')).mode & 0o777).toBe(0o600)
  })

  test('--stdin reads the token and the secret, one per line', () => {
    const s = site()
    const args = [
      'commerce',
      'set',
      '--store',
      'my-shop',
      '--client-id',
      'reading-app-id',
      '--stdin',
    ]
    const run = withStdin(s, args, `${TOKEN}\n${SECRET}\n`)
    expect(run.code, run.err).toBe(0)
    const env = readFileSync(join(s.dir, '.env'), 'utf8')
    expect(env).toContain(`SHOPIFY_STOREFRONT_TOKEN=${TOKEN}\n`)
    expect(env).toContain(`SHOPIFY_CLIENT_SECRET=${SECRET}\n`)
    expect(run.out + run.err).not.toContain(SECRET)
    const one = withStdin(s, args, `${TOKEN}\n`)
    expect(one.code).not.toBe(0)
    expect(one.err).toContain('stdin needs two lines')
    const beside = withStdin(
      s,
      [...args, '--client-secret', 'flag-secret'],
      `${TOKEN}\n${SECRET}\n`,
    )
    expect(beside.code).not.toBe(0)
    expect(beside.err).toContain('give neither as a flag beside it')
    expect(beside.err).not.toContain('flag-secret')
  })

  test('refuses a missing secret, a value .env would change, and a folder with no site', () => {
    const s = site()
    const missing = cli(s, set().slice(0, -2))
    expect(missing.code).not.toBe(0)
    expect(missing.err).toContain('The client secret is missing.')
    const spaced = cli(s, set('my-shop', TOKEN, 'a secret$with#odd'))
    expect(spaced.code).not.toBe(0)
    expect(spaced.err).toContain('The client secret has spaces, quotes or characters')
    expect(spaced.err).not.toContain('odd')
    rmSync(join(s.dir, 'crombolo.config.ts'))
    const none = cli(s, set())
    expect(none.code).not.toBe(0)
    expect(none.err).toContain('There is no site here.')
  })
})

/** A shop chosen as Harbourstone's is: Shopify when its settings are set, else the sample. */
const CHOSEN = (handles: string) => `import { sampleCommerce } from '@crombolo/commerce-sample'
const sample = sampleCommerce()
const env = process.env
export default {
  commerce: env.SHOPIFY_STORE && env.SHOPIFY_STOREFRONT_TOKEN && env.SHOPIFY_CLIENT_ID && env.SHOPIFY_CLIENT_SECRET
    ? { ...sample, name: 'Shopify', store: env.SHOPIFY_STORE + '.myshopify.com', handles: ${handles} }
    : sample,
}
`

describe('crombolo commerce show', () => {
  test('Shopify names its store by its address, bounded or not', () => {
    const shop = shopify({
      store: 'my-shop',
      storefrontToken: TOKEN,
      app: { clientId: 'reading-app-id', clientSecret: SECRET },
    })
    expect(shop.store).toBe('my-shop.myshopify.com')
    expect(boundedCommerce(shop).store).toBe('my-shop.myshopify.com')
  })

  test('names the sample when no store is set, and counts its products', () => {
    const s = site(CHOSEN('sample.handles'))
    const run = cli(s, ['commerce', 'show'])
    expect(run.code, run.err).toBe(0)
    expect(run.out).toContain('  shop       Sample\n')
    expect(run.out).toContain('  answering  yes\n')
    expect(run.out).toMatch(/ {2}products {3}\d+\n/)
    const json = JSON.parse(cli(s, ['commerce', 'show', '-o', 'json']).out)
    expect(json).toMatchObject({ named: true, platform: 'Sample', answering: true })
    expect(json.products).toBeGreaterThan(0)
  })

  test('a store that answers is named by its address, with its products counted across pages', () => {
    const pages = `async (kind, { after }) => after
      ? { items: [{ id: '3', handle: 'c' }] }
      : { items: [{ id: '1', handle: 'a' }, { id: '2', handle: 'b' }], next: 'p2' }`
    const s = site(CHOSEN(pages))
    expect(cli(s, set()).code).toBe(0)
    const run = cli(s, ['commerce', 'show', '-o', 'json'])
    expect(run.code, run.err).toBe(0)
    expect(JSON.parse(run.out)).toEqual({
      named: true,
      platform: 'Shopify',
      store: 'my-shop.myshopify.com',
      answering: true,
      products: 3,
    })
    const text = cli(s, ['commerce', 'show'])
    expect(text.out).toContain('  shop       Shopify my-shop.myshopify.com\n')
    expect(text.out).toContain('  products   3\n')
    for (const secret of [TOKEN, SECRET, 'reading-app-id'])
      expect(run.out + text.out + text.err).not.toContain(secret)
  })

  test('a store that does not answer says why, and exits 20', () => {
    const s = site(
      CHOSEN(`async () => { throw new Error('getaddrinfo ENOTFOUND my-shop.myshopify.com') }`),
    )
    expect(cli(s, set()).code).toBe(0)
    const run = cli(s, ['commerce', 'show'])
    expect(run.code).toBe(20)
    expect(run.out).toContain('  shop       Shopify my-shop.myshopify.com\n')
    expect(run.out).toContain(
      '  answering  no: Shopify: handles failed: getaddrinfo ENOTFOUND my-shop.myshopify.com\n',
    )
    expect(run.out).not.toContain('products')
    const json = JSON.parse(cli(s, ['commerce', 'show', '-o', 'json']).out)
    expect(json).toMatchObject({ answering: false, problem: expect.stringContaining('ENOTFOUND') })
  })

  test('a store that runs over its time is given up on', () => {
    const s = site(
      `import { sampleCommerce } from '@crombolo/commerce-sample'
export default { commerce: { ...sampleCommerce(), name: 'Slow', timeoutMs: 50, handles: () => new Promise(() => {}) } }
`,
    )
    const run = cli(s, ['commerce', 'show'])
    expect(run.code).toBe(20)
    expect(run.out).toContain('  answering  no: Slow: handles took longer than 50 ms\n')
  })

  test('a site naming no shop says so', () => {
    const run = cli(site(), ['commerce', 'show'])
    expect(run.code, run.err).toBe(0)
    expect(run.out.trim()).toBe('This site names no shop.')
  })
})
