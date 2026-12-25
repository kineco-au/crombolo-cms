/**
 * Story 545: an extension's `liveSite` handlers, asked in install order under a short time
 * limit and cleaned as a screen's links are; a screen told the side it is shown on from the
 * `Crombolo-Side` header; and the same through an extension's own process.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management'
import {
  BUNDLE_API_SEGMENT,
  type BundleHost,
  createServerBundles,
  liveSiteProblems,
  type ServerBundle,
  VERSION,
  validateServerBundles,
} from '@crombolo/server'
import { fixtureDir, siteDeclaring, stubBundlePackage } from './support/bundles.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'

const PLUGIN_API = '/umbraco/crombolo/api'

const admin = {
  id: 'f0000000-0000-0000-0000-000000000001',
  userName: 'admin@example.com',
  name: 'Admin',
  email: 'admin@example.com',
  isAdmin: true,
  allowedSections: ['settings', 'site'],
  permissions: [],
  groupKeys: [],
  hasAccessToAllLanguages: true,
} as unknown as Principal

const host = (): Omit<BundleHost, 'tables' | 'media' | 'api' | 'fetch' | 'files'> =>
  ({
    redirects: {},
    documents: { url: async () => undefined },
    log: { info: () => {}, warn: () => {}, error: () => {} },
    identityProviders: {},
  }) as never

const bundle = (id: string, over: Partial<ServerBundle> = {}): ServerBundle =>
  ({ id, section: 'settings', capabilities: ['log'], ...over }) as ServerBundle

const packagesFor = (bundles: readonly ServerBundle[]) =>
  bundles.map((b) =>
    stubBundlePackage(b.id, {
      field: { bundleType: 'extension', id: b.id, server: b.id, schemaVersion: 4 } as never,
    }),
  )

function mount(bundles: ServerBundle[], isOn?: (id: string) => boolean) {
  return createServerBundles({
    bundles,
    packages: packagesFor(bundles),
    coreVersion: VERSION,
    pluginApiPath: PLUGIN_API,
    host: host(),
    log: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    ...(isOn ? { isOn } : {}),
  })
}

const request = () => new Request('http://localhost/umbraco/crombolo/api/live-site')

describe('an extension’s liveSite handlers', () => {
  test('each is asked with the person, in install order, and what each says is cleaned', async () => {
    const seen: string[] = []
    const bundles = mount([
      bundle('quiet'),
      bundle('host', {
        liveSite: {
          state: ({ principal }) => {
            seen.push(principal.name)
            return { reason: 'Asleep', action: { label: 'Wake', href: 'javascript:x' } }
          },
          between: () => ({ label: '2 waiting', href: 'section/changes' }),
        },
      }),
      bundle('later', { liveSite: { state: () => ({ reason: 'Updating' }) } }),
    ])
    expect(await bundles.liveSiteAnswers(admin, request())).toEqual([
      { state: { reason: 'Asleep' }, between: { label: '2 waiting', href: 'section/changes' } },
      { state: { reason: 'Updating' } },
    ])
    expect(seen).toEqual(['Admin'])
  })

  test('attention is asked beside the others, and the first is the one shown (830)', async () => {
    const bundles = mount([
      bundle('host', {
        liveSite: {
          between: () => ({ label: '2 waiting', href: 'section/changes' }),
          attention: () => ({
            label: '  Storage\n90% full ',
            href: 'https://host.example/storage',
          }),
        },
      }),
      bundle('refused', {
        liveSite: { attention: () => ({ label: 'Pay', href: 'javascript:x' }) },
      }),
      bundle('slow', { liveSite: { attention: () => new Promise(() => {}) } }),
      bundle('older', { liveSite: { between: () => ({ label: 'Older', href: '/older' }) } }),
    ])
    const started = Date.now()
    expect(await bundles.liveSiteAnswers(admin, request())).toEqual([
      {
        between: { label: '2 waiting', href: 'section/changes' },
        attention: { label: 'Storage 90% full', href: 'https://host.example/storage' },
      },
      {},
      {},
      { between: { label: 'Older', href: '/older' } },
    ])
    expect(Date.now() - started).toBeLessThan(4000)
  }, 10_000)

  test('one that throws, hangs or is off answers nothing', async () => {
    const bundles = mount(
      [
        bundle('broken', {
          liveSite: {
            state: () => {
              throw new Error('it broke')
            },
          },
        }),
        bundle('slow', { liveSite: { between: () => new Promise(() => {}) } }),
        bundle('off', { liveSite: { state: () => ({ reason: 'Off' }) } }),
      ],
      (id) => id !== 'off',
    )
    const started = Date.now()
    expect(await bundles.liveSiteAnswers(admin, request())).toEqual([{}, {}])
    expect(Date.now() - started).toBeLessThan(4000)
  }, 10_000)

  test('is given no host token: only the site’s own handlers are (554)', async () => {
    const keys: string[][] = []
    const bundles = mount([
      bundle('host', {
        liveSite: {
          state: (context) => {
            keys.push(Object.keys(context))
            return undefined
          },
          between: (context) => {
            keys.push(Object.keys(context))
            return undefined
          },
        },
      }),
    ])
    await bundles.liveSiteAnswers(admin, request())
    expect(keys).toHaveLength(2)
    for (const seen of keys) {
      expect(seen).toContain('principal')
      expect(seen).not.toContain('hostToken')
    }
  })

  test('must be functions named state, between or attention', () => {
    expect(liveSiteProblems(undefined)).toEqual([])
    expect(liveSiteProblems({ state: () => undefined })).toEqual([])
    expect(liveSiteProblems({ attention: () => undefined })).toEqual([])
    expect(liveSiteProblems({ state: 'asleep', other: () => 1 } as never)).toEqual([
      'state is not a function',
      '"other" is not state, between or attention',
    ])
    const wrong = bundle('wrong', { liveSite: [] as never })
    expect(validateServerBundles([wrong], packagesFor([wrong]), VERSION).join('\n')).toContain(
      'Bundle "wrong" liveSite: "liveSite" is an object of state, between and attention',
    )
  })
})

describe('a screen’s side', () => {
  test('is live where the back office’s live side asks, and here otherwise', async () => {
    const sides: string[] = []
    const bundles = mount([
      bundle('panel', {
        screens: {
          main: {
            view: ({ side }) => {
              sides.push(side)
              return { type: 'screen', title: side, body: [] }
            },
          },
        },
      }),
    ])
    const ask = (headers: Record<string, string>) => {
      const url = new URL(`http://localhost${PLUGIN_API}/${BUNDLE_API_SEGMENT}/panel/_screen/main`)
      return bundles.handle(
        new Request(url, { method: 'POST', headers, body: '{}' }),
        url,
        admin,
        async () => new Response(null, { status: 404 }),
      )
    }
    await ask({})
    await ask({ 'Crombolo-Side': 'live' })
    await ask({ 'Crombolo-Side': 'elsewhere' })
    expect(sides).toEqual(['here', 'live', 'here'])
  })
})

const HOST = `import { screen, notice } from '@crombolo/extension'

export function host() {
  return {
    id: 'host',
    section: 'settings',
    capabilities: [],
    liveSite: {
      state: ({ principal }) => ({ reason: 'Asleep, ' + principal.name, action: { label: 'Wake it', href: 'https://host.example/wake' } }),
      between: () => ({ label: '2 waiting', href: 'section/changes' }),
      attention: () => ({ label: 'Storage nearly full', href: 'https://host.example/storage' }),
    },
    screens: {
      main: { view: ({ side }) => screen('On ' + side, [notice(side)]) },
    },
  }
}
`

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

describe('through an extension’s own process', () => {
  test('its liveSite answers, and its screen is told its side', async () => {
    const dir = siteDeclaring('live-site-extension', {
      '@acme/host': {
        json: {
          exports: './index.js',
          crombolo: { id: 'host', name: 'Host', server: 'host', permissions: {} },
        },
        files: { 'index.js': HOST },
      },
    })
    expect(fixtureDir(dir, '@acme/host')).toBeTruthy()
    const h = await signedInServer({
      config: {
        siteDir: dir,
        extensions: { host: { grant: [], timeoutMs: 5000 } },
        liveSite: {
          address: 'http://127.0.0.1:9',
          client: { id: 'crombolo-back-office-x', secret: 'a-secret-long-enough' },
        },
      },
    })
    open.push(h)
    const checked = await h.post(`${BACKOFFICE}/crombolo/api/live-site/check`, {})
    expect(await checked.json()).toMatchObject({
      state: 'not-answering',
      reason: 'Asleep, Administrator',
      action: { label: 'Wake it', href: 'https://host.example/wake' },
      between: { label: '2 waiting', href: 'section/changes' },
      attention: { label: 'Storage nearly full', href: 'https://host.example/storage' },
    })
    const screen = await h.call(`${BACKOFFICE}/crombolo/api/bundle/host/_screen/main`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'Crombolo-Side': 'live' },
      body: '{}',
    })
    expect(((await screen.json()) as { screen: { title: string } }).screen.title).toBe('On live')
  }, 60_000)
})
