/**
 * Story 208: `@crombolo/next-integration` against a real site's Delivery API,
 * with Next.js's own modules stood in for: page lookups as Results and Next's
 * navigation, caching by tag, Draft Mode, member sessions and their refresh,
 * the route handlers, media, images and metadata.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_CHECKOUT, sampleCommerce } from '@crombolo/commerce-sample'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { redirect } from '@crombolo/render'
import { type Harness, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

/** What the stand-ins for Next.js saw and are set to answer. */
const next = {
  draft: false,
  cookies: new Map<string, string>(),
  tags: [] as string[],
  life: [] as string[],
  revalidated: [] as Array<[string, string | undefined]>,
  draftCalls: [] as string[],
  set: [] as Array<Record<string, unknown>>,
}

class NextNavigation extends Error {
  constructor(
    readonly kind: string,
    readonly location?: string,
  ) {
    super(`${kind}${location ? ` ${location}` : ''}`)
  }
}

mock.module('next/headers', () => ({
  draftMode: async () => ({
    isEnabled: next.draft,
    enable: () => {
      next.draftCalls.push('enable')
      next.cookies.set('__prerender_bypass', 'drafts')
    },
    disable: () => next.draftCalls.push('disable'),
  }),
  cookies: async () => ({
    get: (name: string) =>
      next.cookies.has(name) ? { name, value: next.cookies.get(name) as string } : undefined,
    set: (cookie: Record<string, unknown>) => next.set.push(cookie),
  }),
}))
mock.module('next/navigation', () => ({
  redirect: (location: string) => {
    throw new NextNavigation('redirect', location)
  },
  permanentRedirect: (location: string) => {
    throw new NextNavigation('permanentRedirect', location)
  },
  notFound: () => {
    throw new NextNavigation('notFound')
  },
  unauthorized: () => {
    throw new NextNavigation('unauthorized')
  },
  forbidden: () => {
    throw new NextNavigation('forbidden')
  },
  useRouter: () => ({ push: () => {} }),
  usePathname: () => '/',
}))
mock.module('next/link', () => ({ default: () => null }))
mock.module('next/cache', () => ({
  cacheTag: (...tags: string[]) => next.tags.push(...tags),
  cacheLife: (profile: string) => next.life.push(profile),
  revalidateTag: (tag: string, profile?: string) => next.revalidated.push([tag, profile]),
}))
mock.module('next/server', () => ({
  NextResponse: {
    next: (init?: { request?: { headers?: Headers } }) => {
      const response = new Response(null, { status: 200 })
      response.headers.set('x-request-cookie', init?.request?.headers?.get('cookie') ?? '')
      return response
    },
    redirect: (url: URL, status = 307) =>
      new Response(null, { status, headers: { location: url.toString() } }),
    rewrite: (url: URL, init?: { status?: number }) =>
      new Response(null, { status: init?.status ?? 200, headers: { 'x-rewrite': url.pathname } }),
  },
}))

const integration = await import('@crombolo/next-integration')
const { cache16 } = await import('@crombolo/next-integration/cache-16')
const { cache15 } = await import('@crombolo/next-integration/cache-15')
const handlers = await import('@crombolo/next-integration/route-handlers')
const { cromboloMiddleware } = await import('@crombolo/next-integration/middleware')
const { default: imageLoader, cromboloImage } = await import(
  '@crombolo/next-integration/image-loader'
)
const session = await import('../packages/next-integration/src/session.ts')
const { Analytics, PageTools } = await import('@crombolo/next-integration/components')
const { AnalyticsPageChanges } = await import('@crombolo/next-integration/client')

const SECRET = 'a-secret-long-enough-to-seal-sessions-0123'

const PAGE_TYPE = `import { pageType, seoFields, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  compositions: [seoFields],
  properties: { title: { type: textstring, name: 'Title' } },
})
`

let h: Harness
let listener: { stop(force?: boolean): void; url: URL }
let root: string
let cms: string
const keys = {} as { home: string; news: string; story: string; lost: string }

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'next-integration-'))
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/visit.type.ts': `import { email, formType } from '@crombolo/crombolo/schema'

export const visit = formType({
  name: 'Visit',
  properties: { email: { type: email, name: 'Your email', mandatory: true } },
})
`,
    'components/forms/visits.tsx': `import { defineForm } from '@crombolo/crombolo'
import { visit } from '../content-types/visit.type.ts'

export const Visits = defineForm({ name: 'Visits', type: visit })
`,
  })
  h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi: { enabled: true, apiKey: 'key' },
      redirects: [redirect('/old', '/news')],
      pages: { notFound: '/lost' },
      commerce: sampleCommerce(),
    },
  })
  const db = h.server.db
  const docs = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const page = async (name: string, parentKey: string | null) => {
    const doc = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: typeKey,
      componentKey,
      parentKey,
      variants: [{ culture: null, segment: null, name }],
      values: [{ alias: 'title', culture: null, segment: null, value: `${name} title` }],
    })
    await docs.publish(doc.key, null)
    return doc.key
  }
  keys.home = await page('Home', null)
  keys.news = await page('News', keys.home)
  keys.story = await page('Story', keys.news)
  keys.lost = await page('Lost', keys.home)
  h.server.cache.invalidate()
  listener = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
  cms = listener.url.toString().replace(/\/$/, '')
})

afterAll(async () => {
  listener?.stop(true)
  await h?.db.close()
  rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  next.draft = false
  next.cookies.clear()
  next.tags = []
  next.life = []
  next.revalidated = []
  next.draftCalls = []
  next.set = []
})

const crombolo = (options: Partial<Parameters<typeof integration.createCrombolo>[0]> = {}) =>
  integration.createCrombolo({ url: cms, host: 'localhost', secret: SECRET, ...options })

const thrown = async (work: () => Promise<unknown>) => {
  try {
    await work()
  } catch (error) {
    return error
  }
  throw new Error('expected a throw')
}

describe('the Result it carries', () => {
  test('is @crombolo/common’s, the one Crombolo’s own services return', async () => {
    const common = await import('@crombolo/common')
    expect(integration.Outcome).toBe(common.Outcome)
    expect(integration.isOutcome(common.Outcome.notFound())).toBe(true)
  })
})

describe('page lookups', () => {
  test('a page is Ok, with its search and sharing details', async () => {
    const result = await crombolo().page('/news/story')
    expect(result.ok).toBe(true)
    const item = result.unwrap()
    expect(item.id).toBe(keys.story)
    expect(item.seo?.title).toContain('Story')
  })

  test('a redirect and a miss are outcomes, and resolvePage ends them the Next.js way', async () => {
    const moved = await crombolo().page('/old')
    expect(moved.isOutcome() && [moved.status, moved.location]).toEqual([301, '/news'])
    const missing = await crombolo().page('/nowhere')
    expect(missing.isOutcome() && missing.status).toBe(404)
    expect(await thrown(() => crombolo().resolvePage('/old'))).toMatchObject({
      kind: 'permanentRedirect',
      location: '/news',
    })
    expect(await thrown(() => crombolo().resolvePage('/nowhere'))).toMatchObject({
      kind: 'notFound',
    })
  })

  test('the site’s not-found page is the one pages.notFound names', async () => {
    expect((await crombolo().notFoundPage())?.id).toBe(keys.lost)
  })
})

describe('caching', () => {
  test('with Next 16, answers are kept and tagged with every key they hold', async () => {
    const cms16 = crombolo({ cache: cache16 })
    await cms16.item(keys.story)
    expect(next.tags).toContain('crombolo')
    expect(next.tags).toContain(`crombolo:${keys.story}`)
    expect(next.life).toEqual(['max'])
    cms16.revalidate([keys.story, keys.news])
    expect(next.revalidated).toEqual([
      ['crombolo:missing', 'max'],
      [`crombolo:${keys.story}`, 'max'],
      [`crombolo:${keys.news}`, 'max'],
    ])
  })

  test('a kept not-found is cleared by any change, and an unkept answer kept briefly', async () => {
    await crombolo({ cache: cache16 }).item('no-such-page')
    expect(next.tags).toEqual(['crombolo', 'crombolo:missing'])
    next.tags = []
    await crombolo({ cache: cache16 }).page('/old')
    expect(next.life).toContain('seconds')
  })

  test('with Next 15, everything is cleared at once', () => {
    crombolo({ cache: cache15 }).revalidate([keys.story])
    expect(next.revalidated).toEqual([['crombolo', undefined]])
  })

  test('Draft Mode reads drafts with the preview token, and keeps nothing', async () => {
    next.draft = true
    next.cookies.set(session.PREVIEW_COOKIE, 'not-a-real-token')
    const error = await thrown(() => crombolo({ cache: cache16 }).item(keys.story))
    expect((error as { status?: number }).status).toBe(401)
    expect(next.tags).toEqual([])
  })
})

describe('the cart', () => {
  const line = { variantId: 'sample:variant:MUG-S', quantity: 1 }
  /** Every checkout address a cart gives, on a read and on each change. */
  const checkouts = async (cart: ReturnType<typeof crombolo>['cart']) => {
    const added = await cart.add(undefined, [line])
    const id = (added.ok && added.cart?.id) || ''
    const first = (added.ok && added.cart?.lines[0]?.id) || ''
    const changed = [
      added,
      await cart.add(id, [line]),
      await cart.update(id, [{ id: first, quantity: 3 }]),
      await cart.discount(id, ['SAMPLE10']),
      await cart.remove(id, [first]),
    ].map((answer) => (answer.ok && answer.cart?.checkoutUrl) || '')
    return { id, all: [...changed, (await cart.read(id))?.checkoutUrl ?? ''] }
  }

  test('checks out at the shop, and in Draft Mode at a temporary order (756)', async () => {
    const { cart } = crombolo({ apiKey: 'key', cache: cache16 })
    const live = await checkouts(cart)
    expect(live.all).toEqual(Array(6).fill(`${SAMPLE_CHECKOUT}${live.id}`))

    // The same client: Draft Mode is asked of each request.
    next.draft = true
    const { id, all } = await checkouts(cart)
    for (const address of all) {
      const url = new URL(address)
      expect(`${url.origin}${url.pathname}`).toBe(`${cms}/crombolo/scratch/checkout`)
      expect(url.searchParams.get('cart')).toBe(id)
      expect(url.searchParams.get('pass')).toBeTruthy()
    }
    const held = await cart.add(id, [line])
    const followed = await fetch((held.ok && held.cart?.checkoutUrl) || '', { redirect: 'manual' })
    expect(followed.status).toBe(303)
    const order = await fetch(new URL(followed.headers.get('location') as string, cms), {
      headers: {
        cookie: followed.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; '),
      },
    })
    expect(await order.text()).toContain('Nothing was paid and the shop was not told.')
    expect(next.tags).toEqual([])
  })

  test('is refused with a preview token that is not one, as a page is', async () => {
    next.draft = true
    next.cookies.set(session.PREVIEW_COOKIE, 'not-a-real-token')
    const { cart } = crombolo()
    expect(await thrown(() => cart.add(undefined, [line]))).toMatchObject({ status: 401 })
    expect(await thrown(() => cart.read('any'))).toMatchObject({ status: 401 })
  })
})

describe('a form (story 748)', () => {
  test('is read fresh, checked and sent, and in Draft Mode is a preview’s', async () => {
    const site = crombolo({ apiKey: 'key', cache: cache16 })
    const answers = { email: 'ada@example.test' }
    const form = async () => {
      const drawn = await site.form('visits')
      if (!drawn) throw new Error('There is no form.')
      return drawn
    }
    const drawn = await form()
    expect(await site.checkForm(drawn, { email: 'ada' }, ['email'])).toMatchObject({
      ok: false,
      errors: [{ field: 'email', message: 'Your email must be an email address' }],
    })
    expect(await site.sendForm(drawn, answers)).toEqual({ ok: true, entryId: expect.any(String) })
    // As a server action has it: what the browser posted, the signed fields among it.
    const posted = new FormData()
    for (const [name, value] of Object.entries({ ...drawn.submit.fields, ...answers }))
      posted.set(name, value)
    expect(await site.fresh.sendForm('visits', posted)).toMatchObject({ ok: true })

    next.draft = true
    const intercepted = [{ does: 'Store an entry in Visits' }]
    expect(await site.sendForm(await form(), answers)).toMatchObject({ ok: true, intercepted })
    expect(await site.sendForm(drawn, answers)).toMatchObject({ ok: true, intercepted })
  })
})

describe('members', () => {
  test('no session is a visitor; a sealed one reads as the member, never kept', async () => {
    expect(await crombolo().member()).toBeUndefined()
    next.cookies.set(
      session.SESSION_COOKIE,
      await session.seal({ accessToken: 'opaque', expiresAt: Date.now() + 60_000 }, SECRET),
    )
    const member = await crombolo({ cache: cache16 }).member()
    expect(member?.session.accessToken).toBe('opaque')
    await member?.item(keys.story)
    expect(next.tags).toEqual([])
  })

  test('an expired or forged session is a visitor', async () => {
    next.cookies.set(
      session.SESSION_COOKIE,
      await session.seal({ accessToken: 'old', expiresAt: Date.now() - 1 }, SECRET),
    )
    expect(await crombolo().member()).toBeUndefined()
    next.cookies.set(
      session.SESSION_COOKIE,
      await session.seal({ accessToken: 'x' }, 'another-secret-entirely-0123456789'),
    )
    expect(await crombolo().member()).toBeUndefined()
  })

  test('a short secret is refused', async () => {
    expect(() => session.sessionSecret('short')).toThrow('CROMBOLO_NEXT_SECRET')
  })
})

/** A stand-in CMS for the sign-in endpoints, recording what it is sent. */
function fakeCms() {
  const seen: Array<{ path: string; form: Record<string, string>; auth: string | null }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const form =
        request.method === 'POST'
          ? Object.fromEntries(new URLSearchParams(await request.text()))
          : Object.fromEntries(url.searchParams)
      seen.push({ path: url.pathname, form, auth: request.headers.get('authorization') })
      if (url.pathname.endsWith('/token'))
        return form.code === 'bad' || form.refresh_token === 'spent'
          ? Response.json({ error: 'invalid_grant' }, { status: 400 })
          : Response.json({
              access_token: 'new-access',
              refresh_token: 'new-refresh',
              expires_in: 300,
            })
      if (url.pathname.startsWith('/media/'))
        return new Response('image', {
          headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=60' },
        })
      return new Response('ok')
    },
  })
  return { url: server.url.toString().replace(/\/$/, ''), seen, stop: () => server.stop(true) }
}

const cookieValue = (response: Response, name: string) => {
  for (const value of response.headers.getSetCookie())
    if (value.startsWith(`${name}=`))
      return decodeURIComponent(value.split(';')[0]?.slice(name.length + 1) ?? '')
  return undefined
}

describe('route handlers', () => {
  test("in development, the live route passes on the CMS's changes and says when it revalidated", async () => {
    const upstream = Bun.serve({
      port: 0,
      fetch: (request) =>
        new URL(request.url).pathname === '/crombolo/dev/events'
          ? new Response(
              new ReadableStream({
                start(controller) {
                  // Split mid-frame, as a network may.
                  controller.enqueue(new TextEncoder().encode('event: hello\ndata: {"boot"'))
                  controller.enqueue(new TextEncoder().encode(':"b1"}\n\n'))
                },
              }),
              { headers: { 'content-type': 'text/event-stream' } },
            )
          : new Response('Not Found', { status: 404 }),
    })
    const env = process.env as Record<string, string | undefined>
    const was = env.NODE_ENV
    try {
      const cms = crombolo({ url: upstream.url.origin, cache: cache16 })
      const live = handlers.liveReloadHandler(cms)
      const revalidate = handlers.revalidateHandler(cms, { secret: 'shh' })
      env.NODE_ENV = 'production'
      expect((await live(new Request('http://app/api/crombolo/live'))).status).toBe(404)
      env.NODE_ENV = 'development'
      const leaving = new AbortController()
      const answer = await live(
        new Request('http://app/api/crombolo/live', { signal: leaving.signal }),
      )
      expect(answer.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
      const reader = (answer.body as ReadableStream<Uint8Array>).getReader()
      const decoder = new TextDecoder()
      let text = ''
      while (!text.includes('\n\n')) text += decoder.decode((await reader.read()).value)
      expect(text).toBe('event: hello\ndata: {"boot":"b1"}\n\n')
      await revalidate(
        new Request('http://app/api/crombolo/revalidate', {
          method: 'POST',
          headers: { 'x-crombolo-secret': 'shh' },
          body: JSON.stringify({ Id: keys.story }),
        }),
      )
      text = decoder.decode((await reader.read()).value)
      expect(text).toBe(`event: revalidated\ndata: {"keys":["${keys.story}"]}\n\n`)
      await reader.cancel()
      leaving.abort()
    } finally {
      env.NODE_ENV = was
      upstream.stop(true)
    }
  })

  test('revalidation needs the secret, and clears the item and its ancestors', async () => {
    const cms16 = crombolo({ cache: cache16 })
    const handle = handlers.revalidateHandler(cms16, { secret: 'shh' })
    const post = (secret: string | null, body: unknown) =>
      handle(
        new Request('http://app/api/crombolo/revalidate', {
          method: 'POST',
          headers: secret ? { 'x-crombolo-secret': secret } : {},
          body: JSON.stringify(body),
        }),
      )
    expect((await post('wrong', { Id: keys.story })).status).toBe(401)
    expect((await post(null, { Id: keys.story })).status).toBe(401)
    expect((await post('shh', { nothing: true })).status).toBe(400)
    const ok = await post('shh', { Id: keys.story, Ancestors: [keys.news, keys.home] })
    expect(ok.status).toBe(200)
    expect(next.revalidated.map(([tag]) => tag)).toEqual([
      'crombolo:missing',
      `crombolo:${keys.story}`,
      `crombolo:${keys.news}`,
      `crombolo:${keys.home}`,
    ])
  })

  test('preview refuses a missing or bad token, and never leaves the site', async () => {
    const handle = handlers.previewHandler(crombolo())
    expect((await handle(new Request('http://app/api/crombolo/preview?path=/news'))).status).toBe(
      401,
    )
    const bad = await handle(new Request('http://app/api/crombolo/preview?path=/news&token=forged'))
    expect(bad.status).toBe(401)
    expect(next.draftCalls).toEqual([])
    expect(handlers.localPath('//evil.example')).toBe('/')
    expect(handlers.localPath('https://evil.example')).toBe('/')
    expect(handlers.localPath('/news?x=1')).toBe('/news?x=1')
    const exit = await handlers.exitPreviewHandler()(new Request('http://app/x?path=/news'))
    expect(exit.headers.get('location')).toBe('/news')
    expect(next.draftCalls).toEqual(['disable'])
  })

  test('a preview’s cookies are for the page they are set under alone, and leaving clears those', async () => {
    const fake = Bun.serve({ port: 0, fetch: () => new Response('{}') })
    const was = process.env.NODE_ENV
    const environment = process.env as Record<string, string | undefined>
    try {
      const enter = () =>
        handlers.previewHandler(crombolo({ url: fake.url.href }))(
          new Request('http://app/api/crombolo/preview?path=/news&token=abc'),
        )
      environment.NODE_ENV = 'production'
      const entered = await enter()
      expect(entered.headers.get('location')).toBe('/news')
      expect(entered.headers.getSetCookie()).toEqual([
        `${session.PREVIEW_COOKIE}=abc; Path=/; HttpOnly; SameSite=None; Max-Age=3600; Secure; Partitioned`,
      ])
      const drafts = { name: '__prerender_bypass', httpOnly: true, path: '/' }
      const partitioned = { secure: true, sameSite: 'none', partitioned: true }
      expect(next.set).toEqual([{ ...drafts, value: 'drafts', ...partitioned }])

      const left = await handlers.exitPreviewHandler()(new Request('http://app/x?path=/news'))
      expect(left.headers.getSetCookie()[0]).toContain('Max-Age=0; Secure; Partitioned')
      expect(next.set[1]).toEqual({ ...drafts, value: '', ...partitioned, expires: new Date(0) })

      environment.NODE_ENV = 'development'
      const local = (await enter()).headers.getSetCookie()[0]
      expect(local).toContain('SameSite=Lax')
      expect(local).not.toContain('Secure')
      expect(next.set[2]).toMatchObject({ secure: false, sameSite: 'lax', partitioned: false })
    } finally {
      environment.NODE_ENV = was
      fake.stop(true)
    }
  })

  test('<PageTools> places the back office’s script in Draft Mode alone', async () => {
    const options = { url: 'http://cms.internal:8080' }
    expect(await PageTools({ crombolo: { options } })).toBeNull()
    next.draft = true
    const own = (await PageTools({ crombolo: { options } })) as { props: object }
    expect(own.props).toEqual({
      async: true,
      src: 'http://cms.internal:8080/crombolo/page-tools.js',
    })
    const named = (await PageTools({
      crombolo: { options },
      address: 'https://www.example.com/crombolo',
    })) as { props: object }
    expect(named.props).toEqual({
      async: true,
      src: 'https://www.example.com/crombolo/page-tools.js',
    })
  })

  test('sign-in goes to the CMS with PKCE, and the callback seals the tokens', async () => {
    const fake = fakeCms()
    try {
      const member = handlers.memberHandlers(crombolo({ url: fake.url }), {
        redirectUri: 'https://app.example/api/crombolo/callback',
        postLogoutRedirectUri: 'https://app.example/',
      })
      const start = await member.signIn(
        new Request('https://app.example/api/crombolo/sign-in?returnTo=//evil'),
      )
      const authorize = new URL(start.headers.get('location') as string)
      expect(authorize.pathname).toBe('/crombolo/delivery/api/v1/security/member/authorize')
      expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
      const state = authorize.searchParams.get('state') as string
      const pending = cookieValue(start, session.SIGN_IN_COOKIE) as string
      expect(start.headers.getSetCookie()[0]).toContain('HttpOnly')

      const back = (query: string) =>
        member.callback(
          new Request(`https://app.example/api/crombolo/callback?${query}`, {
            headers: { cookie: `${session.SIGN_IN_COOKIE}=${encodeURIComponent(pending)}` },
          }),
        )
      expect((await back(`code=abc&state=other`)).status).toBe(400)
      expect((await back(`code=bad&state=${state}`)).status).toBe(400)
      const done = await back(`code=abc&state=${state}`)
      expect(done.headers.get('location')).toBe('/')
      const sealed = cookieValue(done, session.SESSION_COOKIE)
      expect(await session.unseal(sealed, SECRET)).toMatchObject({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      })
      const exchange = fake.seen.findLast((s) => s.path.endsWith('/token'))
      expect(exchange?.form).toMatchObject({ grant_type: 'authorization_code', code: 'abc' })
      expect(await session.challengeFor(exchange?.form.code_verifier as string)).toBe(
        authorize.searchParams.get('code_challenge') as string,
      )

      const out = await member.signOut(
        new Request('https://app.example/api/crombolo/sign-out', {
          headers: { cookie: `${session.SESSION_COOKIE}=${encodeURIComponent(sealed as string)}` },
        }),
      )
      expect(new URL(out.headers.get('location') as string).pathname).toEndWith('/signout')
      expect(cookieValue(out, session.SESSION_COOKIE)).toBe('')
      expect(
        fake.seen.some((s) => s.path.endsWith('/revoke') && s.form.token === 'new-refresh'),
      ).toBe(true)
    } finally {
      fake.stop()
    }
  })

  test('media is fetched with the member’s token, and that answer is never shared', async () => {
    const fake = fakeCms()
    try {
      const handle = handlers.mediaHandler(crombolo({ url: fake.url }))
      const open = await handle(new Request('https://app.example/media/a/b.png'))
      expect(open.headers.get('cache-control')).toBe('public, max-age=60')
      const sealed = await session.seal(
        { accessToken: 'tok', expiresAt: Date.now() + 60_000 },
        SECRET,
      )
      const mine = await handle(
        new Request('https://app.example/media/a/b.png', {
          headers: { cookie: `${session.SESSION_COOKIE}=${encodeURIComponent(sealed)}` },
        }),
      )
      expect(await mine.text()).toBe('image')
      expect(mine.headers.get('cache-control')).toBe('private, no-store')
      expect(fake.seen.at(-1)?.auth).toBe('Bearer tok')
    } finally {
      fake.stop()
    }
  })
})

describe('the middleware', () => {
  test('an expired session is refreshed before the page renders it', async () => {
    const fake = fakeCms()
    try {
      const middleware = cromboloMiddleware(crombolo({ url: fake.url }), { routes: false })
      const fresh = await session.seal(
        { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 600_000 },
        SECRET,
      )
      const untouched = await middleware(
        new Request('https://app.example/', {
          headers: { cookie: `${session.SESSION_COOKIE}=${encodeURIComponent(fresh)}` },
        }),
      )
      expect(untouched.headers.getSetCookie()).toEqual([])

      const old = await session.seal(
        { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() - 1 },
        SECRET,
      )
      const refreshed = await middleware(
        new Request('https://app.example/', {
          headers: { cookie: `theme=dark; ${session.SESSION_COOKIE}=${encodeURIComponent(old)}` },
        }),
      )
      const value = cookieValue(refreshed, session.SESSION_COOKIE)
      expect(await session.unseal(value, SECRET)).toMatchObject({ accessToken: 'new-access' })
      expect(refreshed.headers.get('x-request-cookie')).toContain('theme=dark')
      expect(refreshed.headers.get('x-request-cookie')).toContain(`${session.SESSION_COOKIE}=`)

      const spent = await session.seal(
        { accessToken: 'a', refreshToken: 'spent', expiresAt: Date.now() - 1 },
        SECRET,
      )
      const forgotten = await middleware(
        new Request('https://app.example/', {
          headers: { cookie: `${session.SESSION_COOKIE}=${encodeURIComponent(spent)}` },
        }),
      )
      expect(cookieValue(forgotten, session.SESSION_COOKIE)).toBe('')
    } finally {
      fake.stop()
    }
  })
})

describe('the middleware answers before a page renders', () => {
  test('a redirect keeps its status, a miss is a 404, and a page passes through', async () => {
    const middleware = cromboloMiddleware(crombolo())
    const visit = (path: string, init: RequestInit = {}) =>
      middleware(new Request(`https://app.example${path}`, init))
    const moved = await visit('/old?utm=1')
    expect(moved.status).toBe(301)
    expect(moved.headers.get('location')).toBe('https://app.example/news?utm=1')
    const missing = await visit('/nowhere')
    expect(missing.status).toBe(404)
    expect(missing.headers.get('x-rewrite')).toBe('/crombolo/not-found')
    expect((await visit('/news')).status).toBe(200)
    expect((await visit('/api/crombolo/preview')).status).toBe(200)
    expect((await visit('/logo.png')).status).toBe(200)
    expect((await visit('/nowhere', { method: 'POST' })).status).toBe(200)
    const previewing = await visit('/nowhere', {
      headers: { cookie: `${session.PREVIEW_COOKIE}=token` },
    })
    expect(previewing.status).toBe(200)
  })
})

describe('images and metadata', () => {
  test('the loader writes the imaging query, keeping a crop', () => {
    expect(imageLoader({ src: '/media/x/a.jpg', width: 640 })).toBe(
      '/media/x/a.jpg?width=640&quality=75&format=webp',
    )
    const image = cromboloImage(
      {
        url: '/media/x/a.jpg',
        width: 2000,
        height: 1000,
        name: 'A',
        focalPoint: { left: 0.2, top: 0.3 },
        crops: [
          {
            alias: 'square',
            width: 400,
            height: 400,
            coordinates: { x1: 0.1, y1: 0, x2: 0.4, y2: 0 },
          },
        ],
      },
      { crop: 'square' },
    )
    expect(image).toEqual({
      src: '/media/x/a.jpg?cc=0.1%2C0%2C0.4%2C0',
      width: 400,
      height: 400,
      alt: 'A',
    })
    expect(imageLoader({ src: image.src, width: 200, quality: 60 })).toBe(
      '/media/x/a.jpg?cc=0.1%2C0%2C0.4%2C0&width=200&quality=60&format=webp',
    )
  })

  test('metadata comes from the page’s search and sharing details', () => {
    const metadata = integration.metadataOf({
      name: 'Story',
      seo: {
        title: 'Story | Acme',
        description: 'About it',
        image: { url: 'https://acme.example/media/s.png', width: 1200, height: 630 },
        canonical: 'https://acme.example/story',
        robots: 'noindex',
        alternates: [{ culture: 'en', url: 'https://acme.example/story' }],
        xDefault: 'https://acme.example/story',
        siteName: 'Acme',
      },
    })
    expect(metadata).toMatchObject({
      title: { absolute: 'Story | Acme' },
      description: 'About it',
      alternates: {
        canonical: 'https://acme.example/story',
        languages: { en: 'https://acme.example/story', 'x-default': 'https://acme.example/story' },
      },
      robots: { index: false },
      openGraph: {
        siteName: 'Acme',
        images: [{ url: 'https://acme.example/media/s.png', width: 1200 }],
      },
      twitter: { card: 'summary_large_image' },
    })
    expect(integration.metadataOf(undefined)).toEqual({})
  })
})

describe('analytics (story 626)', () => {
  const placed = {
    tool: 'plausible',
    name: 'Plausible',
    id: 'a.example',
    script: 'https://cms.example/crombolo/analytics/abc.js',
    consent: 'banner' as const,
  }

  test('<Analytics> places the script from the CMS and counts each page the app moves to', async () => {
    const asked: unknown[] = []
    const stub = {
      analytics: async (options?: { startItem?: string }) => {
        asked.push(options)
        return placed
      },
    }
    const element = (await Analytics({ crombolo: stub, startItem: 'harbour' })) as {
      props: { children: Array<{ type: unknown; props: Record<string, unknown> }> }
    }
    const [script, changes] = element.props.children
    expect(script?.type).toBe('script')
    expect(script?.props).toEqual({ async: true, src: placed.script })
    expect(changes?.type).toBe(AnalyticsPageChanges)
    expect(asked).toEqual([{ startItem: 'harbour' }])

    const none = { analytics: async () => ({ ...placed, script: null, tool: null }) }
    expect(await Analytics({ crombolo: none })).toBeNull()
  })

  test('in Draft Mode nothing is placed, and the CMS is not asked', async () => {
    next.draft = true
    let asked = 0
    const stub = {
      analytics: async () => {
        asked++
        return placed
      },
    }
    expect(await Analytics({ crombolo: stub })).toBeNull()
    expect(asked).toBe(0)
    expect(await crombolo().analytics()).toBeUndefined()
  })

  test('the site is asked through the kept reads; none set up answers nothing to place', async () => {
    expect(await crombolo().analytics()).toEqual({
      tool: null,
      name: null,
      id: null,
      script: null,
      consent: null,
    })
    expect(await Analytics({ crombolo: crombolo() })).toBeNull()
  })
})

describe('the published package', () => {
  test('is built file for file, its directives where Next.js reads them, under a manifest pointing there', async () => {
    const { buildPackage, builtPackageManifest } = await import('../scripts/built-package.ts')
    const dir = join(import.meta.dir, '..', 'packages/next-integration')
    try {
      await buildPackage(dir)
      const client = readFileSync(join(dir, 'dist/client.js'), 'utf8')
      expect(
        client.split('\n').find((line) => !line.startsWith('/**') && !line.startsWith(' *')),
      ).toBe("'use client';")
      expect(readFileSync(join(dir, 'dist/cache-16.js'), 'utf8')).toContain("'use cache';")
      expect(readFileSync(join(dir, 'dist/index.js'), 'utf8')).toContain("from './session.js'")
      expect(readFileSync(join(dir, 'dist/index.d.ts'), 'utf8')).toContain('createCrombolo')
    } finally {
      rmSync(join(dir, 'dist'), { recursive: true, force: true })
    }
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    expect(builtPackageManifest(manifest).exports?.['./cache-16']).toEqual({
      types: './dist/cache-16.d.ts',
      import: './dist/cache-16.js',
      default: './dist/cache-16.js',
    })
    expect(Object.keys(manifest.dependencies)).toEqual([
      '@crombolo/common',
      '@crombolo/delivery-client',
    ])
  }, 120_000)
})
