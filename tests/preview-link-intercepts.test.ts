/**
 * Story 738: Main's preview through a used preview link (story 368) is a preview to the site's
 * code as the back office's is, on every page the browser opens while the link lasts: what is
 * wrapped is intercepted, a wrapped action's writes are the visit's, middleware and a rule are
 * told `preview`, and a cart's checkout is Crombolo's own. Once the link has ended it is the live
 * site again. A link into a workspace is the workspace's preview, as it was. A form on a
 * not-found page is where its page is, in every preview and on a workspace's site.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_CHECKOUT, sampleCommerce } from '@crombolo/commerce-sample'
import { ACTION_PLACE_FIELD } from '@crombolo/common'
import { LIVE_NOT_CHANGED } from '@crombolo/content'
import { ContentTypeRepository } from '@crombolo/data'
import {
  PREVIEW_LINK_COOKIE,
  readPreviewCookie,
  signPreviewCookie,
} from '../packages/server/src/preview-links.ts'
import { previewSigningSecret } from '../packages/server/src/preview-tokens.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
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

const LINKS = `${BACKOFFICE}/crombolo/api/preview-link`
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }
const CARD = 'Intercepted, not performed'

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const listing = pageType({
  name: 'Listing',
  allowAtRoot: true,
  get allowChildren() {
    return [listing]
  },
  properties: { price: { type: textstring, name: 'Price' } },
})
`

const VIEW = `import { cart, interceptable } from '@crombolo/crombolo/server'
import * as shop from '../actions/shop.ts'

export default async function Listing({ model }) {
  // The not-found page has a form and nothing else, so nothing else makes it private.
  if (model.name === 'Lost') return <main><h1>Lost</h1><form action={shop.send}><button>Send</button></form></main>
  const said = await interceptable('Count a view', () => 'performed', {
    whenIntercepted: ({ preview, workspace }) => 'intercepted ' + preview + ' ' + (workspace ?? 'main'),
  })
  const current = await cart().read()
  return (
    <main>
      <h1>{model.name}</h1>
      <p>{\`Price: \${model.value('price') ?? ''}.\`}</p>
      <p>{\`View: \${said}.\`}</p>
      <p>{\`Checkout: \${current ? current.checkoutUrl : 'none'} .\`}</p>
      <form action={shop.reprice}><input name="price" /></form>
    </main>
  )
}
`

const SHOP = `import { ok } from '@crombolo/common'
import { cart, interceptable } from '@crombolo/crombolo/server'

const by = (what) => ({ whenIntercepted: () => what })

export async function send() {
  const told = []
  const rule = ({ preview, workspace }) => {
    told.push(preview, workspace ?? 'main')
    return preview || workspace !== undefined
  }
  return ok({
    sent: await interceptable('Send an email', () => 'sent', by('intercepted')),
    ruled: await interceptable('Tell the stock room', () => 'told', { ...by('intercepted'), interceptIn: rule }),
    told,
  })
}

export const reprice = interceptable(async (form, { site }) => {
  const changed = await site().content.update(String(form.get('key')), { values: { price: String(form.get('price')) } })
  const live = changed.isOk() ? await site().content.publish(String(form.get('key'))) : changed
  return ok({ ok: live.isOk(), why: live.isOk() ? null : live.message })
})

export const makeShed = interceptable(async (_form, { site }) => {
  const content = site().content
  const made = await content.create({ parent: null, contentType: 'listing', name: 'Shed', values: { price: '80' } })
  const live = made.isOk() ? await content.publish(made.value.key) : made
  return ok({ ok: live.isOk(), why: live.isOk() ? null : live.message })
})

export async function add(_form, context) {
  const answer = await cart(context).add({ variantId: 'sample:variant:MUG-S', quantity: 1 })
  return ok({ checkout: answer.ok ? answer.cart?.checkoutUrl : null })
}
`

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'preview-link-intercepts-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/listing.type.ts': TYPE,
    'components/content-types/listing.tsx': VIEW,
    'components/actions/shop.ts': SHOP,
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  /** What `context.preview` was, for each page the middleware saw. */
  const seen: boolean[] = []
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      sqliteFile: join(root, 'site.sqlite'),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      commerce: sampleCommerce(),
      ...config,
      middleware: {
        page: [
          async (_request: Request, next: () => unknown, context: { preview: boolean }) => {
            seen.push(context.preview)
            return next()
          },
        ],
      },
    } as never,
  })
  open.push(h)
  const type = (await new ContentTypeRepository(h.server.db).byAlias('listing'))?.key as string
  const page = async (name: string, parent: string | null = null) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: parent ? { id: parent } : null,
      values: [{ alias: 'price', culture: null, segment: null, value: '100' }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }
  const home = await page('Home')
  const cottage = await page('Cottage', home)
  const barn = await page('Barn', home)
  const lost = await page('Lost', home)
  return { h, seen, home, cottage, barn, lost }
}
type Site = Awaited<ReturnType<typeof site>>

/** A browser of its own, signed in to nothing, keeping the cookies it is given. */
function browser(s: Site) {
  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await s.h.server.fetch(
      new Request(new URL(url, ORIGIN), { ...init, headers, redirect: 'manual' }),
    )
    for (const set of response.headers.getSetCookie()) {
      const pair = set.split(';')[0] ?? ''
      const name = pair.slice(0, pair.indexOf('='))
      const value = pair.slice(name.length + 1)
      if (value === '' || /Max-Age=0/i.test(set)) jar.delete(name)
      else jar.set(name, value)
    }
    return response
  }
  const text = async (url: string) => (await (await fetch(url)).text()).replaceAll('<!-- -->', '')
  /** Posts to an action from the page at `page`, as the form it draws there would. */
  const act = async (action: string, page: string, fields: Record<string, string> = {}) => {
    const place = new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(
      await text(page),
    )?.[1]
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, value)
    if (place) body.append(ACTION_PLACE_FIELD, place)
    const response = await fetch(`/crombolo/actions/shop.${action}`, {
      method: 'POST',
      body,
      headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
    })
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json()) as {
      value: Record<string, unknown>
      intercepted?: Array<{ does: string }>
    }
  }
  return { fetch, text, act, jar }
}

/** A browser that used a preview link `by` made for a page. */
async function linked(s: Site, document: string, by: Harness = s.h, workspace?: string) {
  const asked = await by.post(LINKS, { document, ...(workspace ? { workspace } : {}) })
  expect(asked.status, await asked.clone().text()).toBe(200)
  const b = browser(s)
  expect((await b.fetch(((await asked.json()) as { url: string }).url)).status).toBe(303)
  expect(b.jar.has(PREVIEW_LINK_COOKIE)).toBe(true)
  return b
}

/** The administrator's own browser: in Main's preview, or on a workspace's site by its cookie. */
async function administrators(s: Site, workspace?: string) {
  const b = browser(s)
  if (workspace) {
    const opening = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${workspace}/open`, {
      path: '/',
    })
    const { url } = (await opening.json()) as { url: string }
    expect((await b.fetch(url)).status).toBe(303)
    return b
  }
  const entered = await s.h.call(
    `${V1}/document/${s.home}/preview-url?providerAlias=umbDocumentUrlProvider`,
  )
  expect(entered.status).toBe(200)
  for (const pair of s.h.cookie().split('; '))
    b.jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
  return b
}

const viewIn = (html: string) => /View: ([^.]*)\./.exec(html)?.[1]
const checkoutIn = (html: string) => /Checkout: (\S+) \./.exec(html)?.[1]

describe(`a used preview link into Main (${dialectUnderTest})`, () => {
  test('is a preview on its page and every other: what is wrapped is intercepted and listed', async () => {
    const s = await site()
    const holder = await linked(s, s.cottage)
    for (const path of ['/cottage', '/barn']) {
      const page = await holder.fetch(path)
      expect(page.headers.get('cache-control')).toContain('no-store')
      const html = await page.text()
      expect(viewIn(html)).toBe('intercepted true main')
      expect(html).toContain(CARD)
      const posted = await holder.act('send', path)
      expect(posted.value).toEqual({
        sent: 'intercepted',
        ruled: 'intercepted',
        told: [true, 'main'],
      })
      expect(posted.intercepted?.map((op) => op.does)).toEqual([
        'Send an email',
        'Tell the stock room',
      ])
    }
    expect(s.seen.length).toBeGreaterThan(0)
    expect(s.seen).not.toContain(false)

    // Beside it, a visitor with no link is on the live site.
    s.seen.length = 0
    const visitor = browser(s)
    expect(viewIn(await visitor.text('/barn'))).toBe('performed')
    expect((await visitor.act('send', '/barn')).value).toEqual({
      sent: 'sent',
      ruled: 'told',
      told: [false, 'main'],
    })
    expect(s.seen).not.toContain(true)
  }, 60_000)

  test("keeps a wrapped action's writes in the visit's store, for that visit alone", async () => {
    const s = await site()
    const holder = await linked(s, s.cottage)
    const posted = await holder.act('makeShed', '/cottage', {})
    expect(posted.value).toEqual({ ok: true, why: null })
    expect(posted.intercepted?.length).toBeGreaterThan(0)
    expect(await holder.text('/shed')).toContain('Price: 80.')
    for (const other of [browser(s), await linked(s, s.cottage)])
      expect((await other.fetch('/shed')).status).toBe(404)
    // One that is live is refused as the live site refuses it (story 1119).
    const refused = await holder.act('reprice', '/barn', { key: s.barn, price: '80' })
    expect(refused.value).toEqual({ ok: false, why: LIVE_NOT_CHANGED })
    expect(await holder.text('/barn')).toContain('Price: 100.')
  }, 60_000)

  test("gives a cart Crombolo's own checkout, which makes a temporary order", async () => {
    const s = await site()
    const holder = await linked(s, s.cottage)
    const { checkout } = (await holder.act('add', '/cottage')).value
    expect(checkout).toStartWith(`${ORIGIN}/crombolo/scratch/checkout?cart=`)
    for (const path of ['/cottage', '/barn'])
      expect(checkoutIn(await holder.text(path))).toBe(checkout as string)
    const followed = await holder.fetch(checkout as string)
    expect(followed.status).toBe(303)
    const order = await holder.fetch(followed.headers.get('location') as string)
    expect(await order.text()).toContain('Nothing was paid and the shop was not told.')
  }, 60_000)

  test('is the live site again once the link has ended', async () => {
    const s = await site()
    const editor = await signInAsGroup(s.h, 'editor')
    open.push(editor)
    const holder = await linked(s, s.cottage, editor)
    await holder.act('reprice', '/barn', { key: s.barn, price: '80' })
    await holder.act('add', '/cottage')
    const followed = await holder.fetch(checkoutIn(await holder.text('/cottage')) as string)
    const order = followed.headers.get('location') as string
    expect((await holder.fetch(order)).status).toBe(200)
    await holder.act('add', '/cottage')

    const live = async () => {
      for (const path of ['/cottage', '/barn']) {
        const html = await holder.text(path)
        expect(viewIn(html)).toBe('performed')
        expect(html).toContain('Price: 100.')
        expect(checkoutIn(html)).toStartWith(SAMPLE_CHECKOUT)
        expect((await holder.act('send', path)).value).toMatchObject({ sent: 'sent' })
      }
      expect((await holder.fetch(order)).status).toBe(404)
    }

    // Its thirty minutes are over, though the browser still sends the cookie.
    const secret = await previewSigningSecret(s.h.server.db)
    const good = holder.jar.get(PREVIEW_LINK_COOKIE) as string
    const claims = readPreviewCookie(secret, good)
    if (!claims) throw new Error('the cookie does not verify')
    holder.jar.set(
      PREVIEW_LINK_COOKIE,
      signPreviewCookie(secret, { ...claims, expires: Date.now() - 1000 }),
    )
    await live()

    // Whoever made it was locked out.
    holder.jar.set(PREVIEW_LINK_COOKIE, good)
    expect(viewIn(await holder.text('/cottage'))).toBe('intercepted true main')
    const me = await editor.json<{ id: string }>(`${V1}/user/current`)
    await s.h.server.db.q
      .updateTable('user_account')
      .set({ is_locked_out: s.h.server.db.dialect.boolValue(true) })
      .where('key', '=', me.id)
      .execute()
    await live()
  }, 90_000)

  test('ends at Exit preview, with what its visit kept', async () => {
    const s = await site()
    const holder = await linked(s, s.cottage)
    await holder.act('reprice', '/cottage', { key: s.cottage, price: '80' })
    for (const pair of s.h.cookie().split('; '))
      holder.jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    expect((await holder.fetch(`${V1}/preview`, { method: 'DELETE' })).status).toBe(200)
    expect(holder.jar.has(PREVIEW_LINK_COOKIE)).toBe(false)
    expect(viewIn(await holder.text('/cottage'))).toBe('performed')
    expect(await s.h.server.db.query('SELECT id FROM scratch_record')).toEqual([])
  }, 60_000)

  test('into a workspace, is the workspace’s preview as before', async () => {
    const s = await site()
    const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    const { key } = (await made.json()) as { key: string }
    const holder = await linked(s, s.cottage, s.h, key)
    for (const path of ['/cottage', '/barn'])
      expect(viewIn(await holder.text(path))).toBe('intercepted true Spring')
    expect((await holder.act('send', '/cottage')).value).toMatchObject({ told: [true, 'Spring'] })
    // Another page of it is the workspace's site's own, as its forms say.
    expect((await holder.act('send', '/barn')).value).toMatchObject({ told: [false, 'Spring'] })
  }, 60_000)
})

describe(`a form on a not-found page (${dialectUnderTest})`, () => {
  const isAsAnyPages = async (s: Site) => {
    const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    const { key } = (await made.json()) as { key: string }
    for (const [b, told] of [
      [await administrators(s), [true, 'main']],
      [await linked(s, s.cottage), [true, 'main']],
      [await administrators(s, key), [false, 'Spring']],
    ] as const) {
      const page = await b.fetch('/nothing-here')
      expect(page.status).toBe(404)
      expect(page.headers.get('cache-control')).toBe('private, no-store')
      expect(await page.text()).toContain('<h1>Lost</h1>')
      const posted = await b.act('send', '/nothing-here')
      expect(posted.value).toEqual({ sent: 'intercepted', ruled: 'intercepted', told: [...told] })
    }
    const live = browser(s)
    const page = await live.fetch('/nothing-here')
    expect(page.status).toBe(404)
    expect(page.headers.get('cache-control') ?? '').not.toContain('private')
    expect(await page.text()).not.toContain(ACTION_PLACE_FIELD)
    expect((await live.act('send', '/nothing-here')).value).toEqual({
      sent: 'sent',
      ruled: 'told',
      told: [false, 'main'],
    })
  }

  test('the config names is intercepted off the live site, and performed on it', async () => {
    await isAsAnyPages(await site({ pages: { notFound: '/lost' } }))
  }, 60_000)

  test('Search & sharing names is too', async () => {
    const s = await site()
    const saved = await s.h.put(`${BACKOFFICE}/crombolo/api/seo/settings`, {
      notFoundPage: [{ document: s.lost }],
    })
    expect(saved.status).toBe(200)
    await isAsAnyPages(s)
  }, 60_000)
})
