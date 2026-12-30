/**
 * Story 733: a tester follows a journey of several posts off the live site. A member a wrapped
 * action registered signs in for that visit alone, resets their password by the link in an
 * e-mail that is seen and never sent, and changes their details, wrapped or not. Nobody else's
 * visit, and never the live site, accepts them; all of it ends with the store. A wrapped
 * operation keeps records and uploads of its own, and a real record is never made to refer to a
 * temporary one.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type SampleCart, sampleCommerce } from '@crombolo/commerce-sample'
import { ACTION_PLACE_FIELD, SCRATCH_EMAILS_PATH } from '@crombolo/common'
import {
  ContentTypeRepository,
  JobRepository,
  MemberRepository,
  PublicAccessRepository,
} from '@crombolo/data'
import type { EmailMessage, EmailPort } from '../packages/server/src/email.ts'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }
const ADA = 'ada@example.test'
const PASSWORD = 'a-long-password-1'
const NEW_PASSWORD = 'another-password-2'
const TEMPORARY = "Ada is a temporary record and can't be saved outside this preview."

const TYPE = `import { pageType, textstring, upload } from '@crombolo/crombolo/schema'

export const listing = pageType({
  name: 'Listing',
  allowAtRoot: true,
  get allowChildren() {
    return [listing]
  },
  properties: {
    price: { type: textstring, name: 'Price' },
    photo: { type: upload, name: 'Photo' },
  },
})
`

const VIEW = `import { site } from '@crombolo/crombolo/server'
import * as shop from '../actions/shop.ts'

export default async function Listing({ model, member }) {
  const me = await site().members.me()
  return (
    <main>
      <h1>{model.name}</h1>
      <p id="price">{\`Price: \${model.value('price') ?? ''}.\`}</p>
      <p id="member">{\`Member: \${member ? member.name : 'nobody'}.\`}</p>
      <p id="me">{\`Me: \${me.isOk() ? me.value.name : 'nobody'}.\`}</p>
      <img src={model.value('photo') ?? ''} />
      <form action={shop.register}><input name="email" /></form>
    </main>
  )
}
`

/** The actions; \`by\` says whose copy answered. Those whose names end in Plainly are not wrapped. */
const SHOP = (by: string) => `import { ok } from '@crombolo/common'
import { cart, interceptable } from '@crombolo/crombolo/server'

const by = '${by}'
const said = (r) => (r.isOk() ? { by, ...r.value } : { refused: r.status, message: r.message, errors: r.errors })
const text = (form, name) => (form.has(name) ? String(form.get(name)) : undefined)

export const register = interceptable(async (form, { site }) =>
  ok(said(await site().members.register({ email: text(form, 'email'), name: 'Ada', password: text(form, 'password') }))),
)

export async function who(_form, { member }) {
  return ok({ by, name: (await member())?.name ?? null })
}

export async function renamePlainly(form, { site }) {
  return ok(said(await site().members.update(text(form, 'key'), { name: text(form, 'name') })))
}

export const make = interceptable(async (form, { site }) => {
  const content = site().content
  const made = await content.create({ parent: text(form, 'parent'), contentType: 'listing', name: text(form, 'name') })
  return ok(said(made.isOk() ? await content.publish(made.value.key) : made))
})

export async function pricePlainly(form, { site }) {
  return ok(said(await site().content.update(text(form, 'key'), { values: { price: text(form, 'price') } })))
}

export async function removePlainly(form, { site }) {
  return ok(said(await site().content.delete(text(form, 'key'))))
}

export async function childPlainly(form, { site }) {
  return ok(said(await site().content.create({ parent: text(form, 'parent'), contentType: 'listing', name: 'Child' })))
}

export async function queuePlainly(form, { site }) {
  return ok({ job: await site().jobs.enqueue('shop.later', { about: { member: text(form, 'key') } }) })
}

export const queue = interceptable(async (form, { site }) =>
  ok({ job: await site().jobs.enqueue('shop.later', { member: text(form, 'key') }) }),
)

const live = () => { throw new Error('performed') }

export async function pay(form) {
  const id = text(form, 'id')
  const paid = await interceptable('Take a payment', live, {
    shows: id,
    whenIntercepted: ({ scratch }) => scratch.put('payment', id, { amount: 12, at: id }),
  })
  return ok({ by, paid })
}

export async function payments(form) {
  return ok(await interceptable('Read the payments', live, {
    whenIntercepted: async ({ scratch }) => ({
      one: (await scratch.get('payment', text(form, 'id'))) ?? null,
      all: await scratch.list('payment'),
      others: await scratch.list('refund'),
    }),
  }))
}

export async function reserved() {
  return ok(await interceptable('Keep a member', live, {
    whenIntercepted: ({ scratch }) => scratch.put('member', 'ada', {}).then(() => null, (error) => error.message),
  }))
}

/** A site's own confirmation of an address: Crombolo has none, so its token is kept as it would be. */
export async function confirm(form) {
  const token = text(form, 'token')
  if (!token)
    return ok(await interceptable('Send a confirmation', live, {
      whenIntercepted: async ({ scratch }) => {
        await scratch.put('confirmation', 't-1', { member: text(form, 'key') })
        return 't-1'
      },
    }))
  const held = await interceptable('Read a confirmation', live, {
    whenIntercepted: ({ scratch }) => scratch.get('confirmation', token),
  })
  return ok({ confirmed: held?.member ?? null })
}

export const photograph = interceptable(async (form, { site }) => {
  const file = form.get('photo')
  const src = await interceptable('Store a photo', live, {
    shows: file.name,
    whenIntercepted: async ({ scratch }) => (await scratch.put('photo', file.name, file)).url,
  })
  return ok({ src, ...said(await site().content.update(text(form, 'key'), { values: { photo: src } })) })
})

export async function add(_form, context) {
  const answer = await cart(context).add({ variantId: 'sample:variant:MUG-S', quantity: 1 })
  return ok({ ok: answer.ok, checkout: answer.ok ? answer.cart?.checkoutUrl : null })
}
`

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'scratch-journey-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/listing.type.ts': TYPE,
    'components/content-types/listing.tsx': VIEW,
    'components/actions/shop.ts': SHOP('main'),
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const sent: EmailMessage[] = []
  const email: EmailPort = {
    description: 'test',
    provider: 'custom',
    from: { name: 'Harbourstone', email: 'hello@harbourstone.example' },
    async send(message) {
      sent.push(message)
      return { ok: true, id: 'x' }
    },
  }
  const carts = new Map<string, SampleCart>()
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      links: { maxDays: 30 },
      sqliteFile: join(root, 'site.sqlite'),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      commerce: sampleCommerce({ carts }),
      email,
      members: {
        resetPasswordPage: '/account',
        rateLimits: { signInPerIpPerMinute: 1000, forgotPerIpPerHour: 1000 },
        resetPasswordEmail: (member: { name: string }, link: string) => ({
          subject: 'Reset your password',
          html: `<p>Hello ${member.name},</p><script>document.title = 'ran'</script><a href="${link}">Reset your password</a>`,
        }),
      },
      jobs: { shop: { later: async () => {} } } as never,
    } as never,
  })
  open.push(h)
  h.server.jobs.stop()
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('listing'))?.key as string
  const page = async (name: string, parent: string | null = null) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [],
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
  const account = await page('Account', home)
  const club = await page('Club', home)
  await new PublicAccessRepository(db).save({
    nodeKey: club,
    loginNodeKey: account,
    errorNodeKey: account,
    memberGroupNames: [],
    memberUserNames: [ADA],
  })
  const opened = async (name: string, own = false) => {
    const made = await h.post(WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    if (own) {
      const saved = await h.call(`${V1}/partial-view/${encodeURIComponent('/actions/shop.ts')}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
        body: JSON.stringify({ content: SHOP('workspace') }),
      })
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    return key
  }
  const hostOf = (key: string) => `http://${key.replaceAll('-', '')}.preview.test`
  const kinds = async () =>
    (await db.query<{ kind: string }>('SELECT kind FROM scratch_record ORDER BY id')).map(
      (row) => row.kind,
    )
  const members = new MemberRepository(db)
  return { h, db, sent, carts, home, cottage, club, account, opened, hostOf, kinds, members }
}
type Site = Awaited<ReturnType<typeof site>>

/** A browser of its own, on one origin: the cookies it was given, sent to whatever it asks. */
function browser(s: Site, origin: string) {
  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await s.h.server.fetch(
      new Request(new URL(url, origin), { ...init, headers, redirect: 'manual' }),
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
  const placeOn = async (page: string) =>
    new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(await text(page))?.[1]
  /** Posts to an action from a page drawn at `page`, and reads its answer as JSON. */
  const act = async (
    action: string,
    fields: Record<string, string | File> = {},
    page = '/cottage',
  ): Promise<Answer> => {
    const place = await placeOn(page)
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, value)
    if (place) body.append(ACTION_PLACE_FIELD, place)
    const response = await fetch(`/crombolo/actions/shop.${action}`, {
      method: 'POST',
      body,
      headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
    })
    return (await response.json()) as Answer
  }
  /** Posts one of Crombolo's own member forms, as a browser does. */
  const member = (path: string, fields: Record<string, string>) =>
    fetch(`/umbraco/members/${path}`, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
    })
  const signIn = async (password = PASSWORD, username = ADA) => {
    const answer = await member('login', { username, password, returnUrl: '/cottage' })
    expect(answer.status).toBe(303)
    return !(answer.headers.get('location') ?? '').includes('memberLoginFailed')
  }
  const signedIn = async (page = '/cottage') => /Member: ([^.]*)\./.exec(await text(page))?.[1]
  const register = async () => {
    const made = await act('register', { email: ADA, password: PASSWORD })
    expect(made.value, JSON.stringify(made)).toMatchObject({ name: 'Ada', email: ADA })
    return made.value.key as string
  }
  return { fetch, text, act, member, signIn, signedIn, register, jar, origin }
}
type Browser = ReturnType<typeof browser>

interface Answer {
  ok: boolean
  status?: number
  message?: string
  value: Record<string, unknown>
  intercepted?: Array<{ does: string; shows?: string; email?: { id: string } }>
}

/** A browser let into a workspace's site by `who`, through its open handoff. */
async function onSite(s: Site, key: string, who: Harness = s.h): Promise<Browser> {
  const opening = await who.call(`${WORKSPACES}/${key}/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: '/' }),
  })
  expect(opening.status, await opening.clone().text()).toBe(200)
  const b = browser(s, s.hostOf(key))
  expect((await b.fetch(((await opening.json()) as { url: string }).url)).status).toBe(303)
  return b
}

/** The administrator's own browser, entering Main's preview, which is the live site's address. */
async function inMainsPreview(s: Site): Promise<Browser> {
  const entered = await s.h.call(
    `${V1}/document/${s.home}/preview-url?providerAlias=umbDocumentUrlProvider`,
  )
  expect(entered.status).toBe(200)
  const b = browser(s, ORIGIN)
  for (const pair of s.h.cookie().split('; '))
    b.jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
  return b
}

const emailOn = (html: string) =>
  new RegExp(`${SCRATCH_EMAILS_PATH}/([0-9a-f-]{36})`).exec(html)?.[1]

describe(`a member only the visit's store has (story 733, ${dialectUnderTest})`, () => {
  test('signs in for that visit alone: the page, an action and members-only pages know them', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    await tester.register()
    expect(await tester.signedIn()).toBe('nobody')
    expect(await tester.text('/club')).toContain('<h1>Account</h1>')

    expect(await tester.signIn('not-the-password')).toBe(false)
    expect(await tester.signedIn()).toBe('nobody')
    const live = s.members
    expect(await live.byEmail(ADA)).toBeUndefined()

    expect(await tester.signIn()).toBe(true)
    expect(await tester.signedIn()).toBe('Ada')
    expect(await tester.text('/cottage')).toContain('Me: Ada.')
    expect((await tester.act('who')).value).toEqual({ by: 'main', name: 'Ada' })
    const club = await tester.fetch('/club')
    expect(club.headers.get('cache-control')).toContain('no-store')
    expect(await club.text()).toContain('<h1>Club</h1>')
    // Nothing the browser holds names the session: it is the visit's own cookie.
    expect([...tester.jar.keys()].some((name) => name.includes('umbMember'))).toBe(false)

    expect((await tester.member('logout', { returnUrl: '/' })).status).toBe(303)
    expect(await tester.signedIn()).toBe('nobody')
    expect(await tester.text('/club')).toContain('<h1>Account</h1>')
  }, 60_000)

  test('is nobody to another visit, to another workspace, and to the live site', async () => {
    const s = await site()
    const [spring, summer] = [await s.opened('Spring'), await s.opened('Summer')]
    const tester = await onSite(s, spring)
    await tester.register()
    expect(await tester.signIn()).toBe(true)

    const other = await onSite(s, spring)
    expect(await other.signIn()).toBe(false)
    expect(await other.signedIn()).toBe('nobody')
    expect(await other.text('/club')).toContain('<h1>Account</h1>')

    // The visit's own cookie, taken to another workspace's site and to the live site.
    const visit = tester.jar.get('crombolo-scratch') as string
    for (const elsewhere of [await onSite(s, summer), browser(s, ORIGIN)]) {
      elsewhere.jar.set('crombolo-scratch', visit)
      expect(await elsewhere.signedIn()).toBe('nobody')
      expect(await elsewhere.signIn()).toBe(false)
      expect((await elsewhere.act('who')).value).toMatchObject({ name: null })
      expect(await elsewhere.text('/club')).toContain('<h1>Account</h1>')
    }
    // A cookie nobody signed names no visit.
    const forger = await onSite(s, spring)
    forger.jar.set('crombolo-scratch', `${visit.split('.')[0]}.forged`)
    expect(await forger.signedIn()).toBe('nobody')
  }, 60_000)

  test("in Main's preview, is signed in to the preview and never to the live site beside it", async () => {
    const s = await site()
    const editor = await inMainsPreview(s)
    const page = `/${s.cottage}`
    const made = await editor.act('register', { email: ADA, password: PASSWORD }, page)
    expect(made.value).toMatchObject({ email: ADA })
    expect(await editor.signIn()).toBe(true)
    expect(await editor.signedIn(page)).toBe('Ada')
    expect((await editor.act('who', {}, page)).value).toMatchObject({ name: 'Ada' })

    // A form the live site drew says no place, and is the live site's, whatever cookies come with it.
    const live = await editor.fetch('/crombolo/actions/shop.who', {
      method: 'POST',
      body: new FormData(),
      headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
    })
    expect(((await live.json()) as Answer).value).toEqual({ by: 'main', name: null })
    // The same browser out of the preview, by the cookie going without Exit preview.
    editor.jar.delete('UMB_PREVIEW')
    expect(await editor.signedIn('/cottage')).toBe('nobody')
    expect(await editor.signIn()).toBe(false)
  }, 60_000)

  test('a member the live site has signs in for real, in place of the store’s', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const visitor = browser(s, ORIGIN)
    const grace = await visitor.act('register', {
      email: 'grace@example.test',
      password: PASSWORD,
    })
    expect(grace.value).toMatchObject({ email: 'grace@example.test' })
    const tester = await onSite(s, key)
    await tester.register()
    expect(await tester.signIn()).toBe(true)
    expect(await tester.signIn(PASSWORD, 'grace@example.test')).toBe(true)
    expect([...tester.jar.keys()].some((name) => name.includes('umbMember'))).toBe(true)
    const current = await tester.fetch('/umbraco/members/current')
    expect(await current.json()).toMatchObject({ member: { email: 'grace@example.test' } })
    // And back; signing out leaves neither.
    expect(await tester.signIn()).toBe(true)
    expect(await tester.signedIn()).toBe('Ada')
    await tester.member('logout', {})
    expect((await tester.fetch('/umbraco/members/current')).status).toBe(401)
  }, 60_000)

  test('has no second factor, which would be a real record of theirs', async () => {
    const s = await site()
    const tester = await onSite(s, await s.opened('Spring'))
    await tester.register()
    await tester.signIn()
    const read = await tester.fetch('/umbraco/members/2fa')
    expect(await read.json()).toEqual({ available: false, enabled: false, recoveryCodesLeft: 0 })
    const setup = await tester.member('2fa/setup', {})
    expect(setup.status).toBe(400)
    expect(await setup.json()).toEqual({ error: TEMPORARY })
  }, 60_000)

  test('is signed out by Clear, by an hour without a request, and by the workspace closing', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    const enter = async () => {
      await tester.register()
      expect(await tester.signIn()).toBe(true)
      expect(await tester.signedIn()).toBe('Ada')
    }
    await enter()
    const cleared = await s.h.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })
    // The session is no record of theirs, and is not counted.
    expect(await cleared.json()).toEqual({ cleared: 1 })
    expect(await s.kinds()).toEqual([])
    expect(await tester.signedIn()).toBe('nobody')

    await enter()
    const hourAgo = new Date(Date.now() - 61 * 60_000).toISOString()
    await s.db.exec('UPDATE scratch_record SET seen_at = ?', [
      s.db.dialect.name === 'postgres' ? hourAgo : hourAgo.replace('T', ' ').slice(0, 19),
    ])
    expect(await tester.signedIn()).toBe('nobody')

    await enter()
    expect((await s.h.call(`${WORKSPACES}/${key}`, { method: 'DELETE' })).status).toBe(204)
    await Bun.sleep(50)
    expect((await s.kinds()).includes('session')).toBe(false)
  }, 60_000)
})

describe(`an e-mail that was not sent (story 733, ${dialectUnderTest})`, () => {
  const askedFor = async (tester: Browser) => {
    const asked = await tester.member('forgot-password', { email: ADA, returnUrl: '/account' })
    expect(asked.status).toBe(303)
    const page = await tester.text(asked.headers.get('location') as string)
    return { page, id: emailOn(page) as string }
  }

  test('is on the card, drawn from its template, and its link resets the password', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    await tester.register()
    await tester.signIn()
    const { page, id } = await askedFor(tester)
    expect(page).toContain('Intercepted, not performed')
    expect(page).toContain('Send an email')
    expect(page).toContain(`To ${ADA}, Reset your password`)
    expect(page).toContain('See the email')
    expect(page).toContain('Harbourstone &lt;hello@harbourstone.example&gt;')
    expect(s.sent).toEqual([])
    // Shown once, as the card is.
    expect(await tester.text('/account')).not.toContain('See the email')

    const email = await tester.text(`${SCRATCH_EMAILS_PATH}/${id}`)
    expect(email).toContain('Hello Ada,')
    const link = /href="([^"]+)"/.exec(email)?.[1] as string
    expect(link).toStartWith(`${s.hostOf(key)}/account?token=`)
    expect(email).toContain('target="_blank"')
    const token = new URL(link).searchParams.get('token') as string

    // The link is nothing to the live site, nor to another visit.
    for (const elsewhere of [browser(s, ORIGIN), await onSite(s, key)]) {
      const refused = await elsewhere.member('reset-password', { token, password: NEW_PASSWORD })
      expect(refused.headers.get('location')).toContain('memberResetFailed=expired')
    }
    const reset = () => tester.member('reset-password', { token, password: NEW_PASSWORD })
    expect((await reset()).headers.get('location')).toContain('memberPasswordReset=1')
    // The session begun with the old password is over, and the link works once.
    expect(await tester.signedIn()).toBe('nobody')
    expect((await reset()).headers.get('location')).toContain('memberResetFailed=expired')
    expect(await tester.signIn(PASSWORD)).toBe(false)
    expect(await tester.signIn(NEW_PASSWORD)).toBe(true)
    expect(await s.members.byEmail(ADA)).toBeUndefined()
  }, 60_000)

  test('is shown to its own visit alone, where nothing in it can run', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    await tester.register()
    const { page, id } = await askedFor(tester)
    const frame = /<iframe [^>]+>/.exec(page)?.[0] ?? ''
    expect(frame).toContain('sandbox="allow-popups allow-popups-to-escape-sandbox"')
    expect(frame).not.toMatch(/allow-(?:scripts|same-origin|top-navigation|forms)/)

    const path = `${SCRATCH_EMAILS_PATH}/${id}`
    const mine = await tester.fetch(path)
    expect(mine.status).toBe(200)
    const policy = mine.headers.get('content-security-policy') ?? ''
    // Opened by itself too, it is in a sandbox with no origin and no script.
    expect(policy).toStartWith('sandbox allow-popups allow-popups-to-escape-sandbox;')
    expect(policy).toContain("default-src 'none'")
    expect(policy).not.toMatch(/allow-scripts|allow-same-origin|script-src/)
    expect(mine.headers.get('cache-control')).toBe('private, no-store')

    const visit = tester.jar.get('crombolo-scratch') as string
    const summer = await onSite(s, await s.opened('Summer'))
    summer.jar.set('crombolo-scratch', visit)
    const live = browser(s, ORIGIN)
    live.jar.set('crombolo-scratch', visit)
    for (const elsewhere of [await onSite(s, key), summer, live])
      expect((await elsewhere.fetch(path)).status).toBe(404)
    expect((await tester.fetch(path, { method: 'POST' })).status).toBe(405)
    await s.h.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })
    expect((await tester.fetch(path)).status).toBe(404)
  }, 60_000)

  test('a real member is sent theirs, and a real link does not reach the store', async () => {
    const s = await site()
    const visitor = browser(s, ORIGIN)
    await visitor.act('register', { email: 'grace@example.test', password: PASSWORD })
    const tester = await onSite(s, await s.opened('Spring'))
    await tester.register()
    const asked = await tester.member('forgot-password', { email: 'grace@example.test' })
    expect(asked.status).toBe(303)
    for (let i = 0; i < 100 && s.sent.length === 0; i++) await Bun.sleep(20)
    expect(s.sent.map((m) => m.to[0]?.email)).toEqual(['grace@example.test'])
    const token = decodeURIComponent(/token=([^"&]+)/.exec(s.sent[0]?.html ?? '')?.[1] ?? '')
    const reset = await tester.member('reset-password', { token, password: NEW_PASSWORD })
    expect(reset.headers.get('location')).toContain('memberPasswordReset=1')
    expect(await tester.signIn(PASSWORD)).toBe(true)
    expect(await visitor.signIn(NEW_PASSWORD, 'grace@example.test')).toBe(true)
  }, 60_000)
})

describe(`a write to a temporary record, wrapped or not (story 733, ${dialectUnderTest})`, () => {
  for (const own of [false, true])
    test(`an action that is not wrapped changes it in the store, ${own ? "in the workspace's own process" : "by Main's action"}`, async () => {
      const s = await site()
      const key = await s.opened('Spring', own)
      const by = own ? 'workspace' : 'main'
      const tester = await onSite(s, key)
      const ada = await tester.register()
      await tester.signIn()
      const renamed = await tester.act('renamePlainly', { key: ada, name: 'Ada Lovelace' })
      expect(renamed.value).toEqual({ by, key: ada })
      expect(renamed.intercepted).toEqual([{ does: 'Change a member', shows: ADA }])
      expect(await tester.signedIn()).toBe('Ada Lovelace')
      expect(await s.members.byKey(ada)).toBeUndefined()

      const made = await tester.act('make', { parent: s.home, name: 'Barn' })
      const barn = made.value.key as string
      const priced = await tester.act('pricePlainly', { key: barn, price: '90' })
      expect(priced.value).toEqual({ by, key: barn })
      expect(priced.intercepted?.map((i) => i.does)).toEqual(['Change a page'])
      expect(await tester.text('/barn')).toContain('Price: 90.')
      expect((await tester.act('removePlainly', { key: barn })).value).toEqual({ by, key: barn })
      expect((await tester.fetch('/barn')).status).toBe(404)
      const changes = await s.h.json<{ items: unknown[] }>(`${WORKSPACES}/${key}/changes`)
      expect(JSON.stringify(changes.items)).not.toContain(barn)
    }, 60_000)

  for (const own of [false, true])
    test(`a real record, or a job, that would refer to one is refused, naming it, ${own ? "in the workspace's own process" : "by Main's action"}`, async () => {
      const s = await site()
      const key = await s.opened('Spring', own)
      const tester = await onSite(s, key)
      const ada = await tester.register()
      const refused = await tester.act('pricePlainly', {
        key: s.cottage,
        price: `umb://member/${ada.replaceAll('-', '')}`,
      })
      expect(refused.value).toEqual({
        refused: 422,
        message: TEMPORARY,
        errors: [{ field: 'price', message: TEMPORARY }],
      })
      const barn = (await tester.act('make', { parent: s.home, name: 'Barn' })).value.key as string
      expect((await tester.act('childPlainly', { parent: barn })).value).toMatchObject({
        refused: 422,
        message: "Barn is a temporary record and can't be saved outside this preview.",
      })
      const jobs = async () => (await new JobRepository(s.db).list({ owner: 'site' })).total
      const before = await jobs()
      const job = await tester.act('queuePlainly', { key: ada })
      expect(job).toMatchObject({ ok: false, status: 422, message: TEMPORARY })
      expect(await jobs()).toBe(before)
      // A wrapped action's job is not queued at all, so names what it likes.
      expect(String((await tester.act('queue', { key: ada })).value.job)).toStartWith('scratch-')
      // Anything else is as it was.
      expect((await tester.act('pricePlainly', { key: s.cottage, price: '7' })).ok).toBe(true)
      await tester.act('queuePlainly', { key: s.cottage })
      expect(await jobs()).toBe(before + 1)
    }, 60_000)
})

describe(`a wrapped operation's own records (story 733, ${dialectUnderTest})`, () => {
  for (const own of [false, true])
    test(`are kept by kind for the visit, ${own ? "in the workspace's own process" : "by Main's action"}`, async () => {
      const s = await site()
      const key = await s.opened('Spring', own)
      const tester = await onSite(s, key)
      const paid = await tester.act('pay', { id: 'pay-1' })
      expect(paid.value).toEqual({
        by: own ? 'workspace' : 'main',
        paid: { amount: 12, at: 'pay-1' },
      })
      await tester.act('pay', { id: 'Pay-1' })
      const read = await tester.act('payments', { id: 'pay-1' })
      expect(read.value).toEqual({
        one: { amount: 12, at: 'pay-1' },
        all: [
          { key: 'pay-1', value: { amount: 12, at: 'pay-1' } },
          { key: 'Pay-1', value: { amount: 12, at: 'Pay-1' } },
        ],
        others: [],
      })
      const other = await onSite(s, key)
      expect((await other.act('payments', { id: 'pay-1' })).value).toEqual({
        one: null,
        all: [],
        others: [],
      })
      expect(String((await tester.act('reserved')).value)).toContain("Crombolo's own kinds")
    }, 60_000)

  test('a link the site makes itself, such as one confirming an address, is the visit’s', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    const ada = await tester.register()
    const token = String((await tester.act('confirm', { key: ada })).value)
    const other = await onSite(s, key)
    expect((await other.act('confirm', { token })).value).toEqual({ confirmed: null })
    expect((await tester.act('confirm', { token })).value).toEqual({ confirmed: ada })
  }, 60_000)

  test('are on the Temporary records tab under the developer’s kind, for their person alone', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    await tester.register()
    await tester.signIn()
    await tester.member('forgot-password', { email: ADA })
    await tester.act('pay', { id: 'pay-1' })
    const records = async (query = '') => {
      const read = await s.h.call(`${WORKSPACES}/${key}/records${query}`)
      return { status: read.status, body: await read.json() }
    }
    // The session, the link and the e-mail go with the visit, and are no records of it.
    expect((await records()).body).toMatchObject({
      total: 2,
      kinds: [
        { kind: 'member', count: 1 },
        { kind: 'payment', count: 1 },
      ],
      items: [{ name: 'Ada' }, { kind: 'payment', name: 'pay-1', detail: null, state: 'made' }],
    })
    expect((await records('?kind=payment')).body).toMatchObject({ items: [{ key: 'pay-1' }] })
    expect(await records('?kind=refund')).toMatchObject({ status: 400 })
    const admin = await signInAsGroup(s.h, 'admin', 'second-admin@example.com')
    const theirs = await admin.call(`${WORKSPACES}/${key}/records`)
    expect(await theirs.json()).toMatchObject({ total: 0 })
  }, 60_000)

  test('an upload is shown where the page shows it, to the visit alone, and goes with it', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    const media = async () =>
      Number((await s.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM node_file'))[0]?.n)
    const before = await media()
    const photo = new File([new Uint8Array([137, 80, 78, 71])], 'a barn.png', { type: 'image/png' })
    const taken = await tester.act('photograph', { key: s.cottage, photo })
    const src = taken.value.src as string
    expect(src).toMatch(/^\/crombolo\/scratch\/files\/[0-9a-f-]{36}\/a%20barn\.png$/)
    expect(await tester.text('/cottage')).toContain(`src="${src}"`)
    const shown = await tester.fetch(src)
    expect(shown.status).toBe(200)
    expect(shown.headers.get('content-type')).toBe('image/png')
    expect(shown.headers.get('x-content-type-options')).toBe('nosniff')
    expect([...new Uint8Array(await shown.arrayBuffer())]).toEqual([137, 80, 78, 71])
    expect(await media()).toBe(before)
    expect((await (await onSite(s, key)).fetch(src)).status).toBe(404)

    // One that could run is held in a sandbox.
    const page = new File(['<script>1</script>'], 'x.html', { type: 'text/html' })
    const html = await tester.act('photograph', { key: s.cottage, photo: page })
    const served = await tester.fetch(html.value.src as string)
    expect(served.headers.get('content-security-policy')).toContain('sandbox')

    await s.h.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })
    expect((await tester.fetch(src)).status).toBe(404)
    expect(await s.kinds()).toEqual([])
  }, 60_000)
})

describe(`a whole journey in one visit (story 733, ${dialectUnderTest})`, () => {
  test('register, sign in, reset, fill a cart; a second visit sees none of it; it ends with the store', async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const [tester, other] = [await onSite(s, key), await onSite(s, key)]
    await tester.register()
    expect(await tester.signIn()).toBe(true)
    const asked = await tester.member('forgot-password', { email: ADA, returnUrl: '/account' })
    const id = emailOn(await tester.text(asked.headers.get('location') as string))
    const email = await tester.text(`${SCRATCH_EMAILS_PATH}/${id}`)
    const token = new URL(/href="([^"]+)"/.exec(email)?.[1] as string).searchParams.get('token')
    await tester.member('reset-password', { token: token as string, password: NEW_PASSWORD })
    expect(await tester.signIn(NEW_PASSWORD)).toBe(true)
    expect(await tester.text('/club')).toContain('<h1>Club</h1>')
    const added = await tester.act('add')
    expect(added.value).toMatchObject({ ok: true })
    expect(s.carts.size).toBe(1)
    expect(await tester.signedIn()).toBe('Ada')

    expect(await other.signedIn()).toBe('nobody')
    expect(await other.signIn(NEW_PASSWORD)).toBe(false)
    expect(await other.text('/club')).toContain('<h1>Account</h1>')
    expect((await other.fetch(`${SCRATCH_EMAILS_PATH}/${id}`)).status).toBe(404)
    expect(s.sent).toEqual([])
    expect(await s.members.byEmail(ADA)).toBeUndefined()

    await s.h.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })
    expect(await tester.signedIn()).toBe('nobody')
    expect(await tester.signIn(NEW_PASSWORD)).toBe(false)
    expect(await tester.text('/club')).toContain('<h1>Account</h1>')
  }, 60_000)
})
