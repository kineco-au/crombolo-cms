/**
 * Story 573: a customer signs in with their shop account. The shop's sign-in as a member
 * provider, its tokens sealed in the database, refreshed, and ended at sign-out or when
 * refused; a cart begun signed out made the customer's; the customer on a page, never
 * kept; and the refusals at start.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { readMemberTicket } from '@crombolo/auth'
import { type SampleCart, sampleCommerce } from '@crombolo/commerce-sample'
import { commerceConnectorConformance } from '@crombolo/core'
import { externalSignInUrl } from '@crombolo/crombolo'
import { ContentTypeRepository, DbDate, MemberRepository } from '@crombolo/data'
import { openSecret, shopCustomers, siteCarts } from '@crombolo/server'
import { kitFiles } from '../packages/cli/src/support/commerce-kit.ts'
import { dialectUnderTest } from './support/db.ts'
import { type FakeOidc, startFakeOidc } from './support/fake-oidc.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
const fakes: FakeOidc[] = []
afterEach(async () => {
  while (fakes.length > 0) fakes.pop()?.stop()
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const CLIENT_ID = 'sample-shop-client'
const SECRET_KEY = 'a-secret-key-for-the-customers-test-0001'

const ACCOUNT = `import { site } from '@crombolo/crombolo/server'
import Account from '../shared/Account.tsx'

export default async function AccountPage() {
  const customer = await site().commerce.customer()
  if (!customer) return <main><p class="nobody">Sign in</p><Account signIn="/sign-in" /></main>
  return (
    <main>
      <h1 class="name">{customer.name}</h1>
      <ul>{customer.orders.items.map((o) => <li class="order">{o.number}</li>)}</ul>
      <p class="address">{customer.addresses[0]?.city}</p>
      <Account signIn="/sign-in" />
    </main>
  )
}
`

async function customerSite(provider: { endSession?: boolean } = {}) {
  const fake = await startFakeOidc(CLIENT_ID, provider)
  fakes.push(fake)
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'commerce-customers-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/accountPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const accountPage = pageType({ name: 'Account', allowAtRoot: true })
`,
    'components/content-types/accountPage.tsx': ACCOUNT,
    ...Object.fromEntries(
      [...kitFiles('plain')].filter(([path]) =>
        /shared\/(Account|Orders|Addresses|Price)\.tsx$/.test(path),
      ),
    ),
  })
  const carts = new Map<string, SampleCart>()
  const shop = sampleCommerce({ carts, customers: { issuer: fake.issuer, clientId: CLIENT_ID } })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      commerce: shop,
      secretKey: SECRET_KEY,
      memberIdentityProviders: [shopCustomers({ signOut: provider.endSession })],
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('accountPage'))?.key
  const made = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Account' }],
  })
  const key = made.headers.get('umb-generated-resource') as string
  expect(
    (await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }))
      .status,
  ).toBe(200)

  const visit = (path: string, init: RequestInit = {}) =>
    h.server.fetch(new Request(`${ORIGIN}${path}`, { redirect: 'manual', ...init }))
  const cookieOf = (response: Response, name: RegExp) =>
    response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0] as string)
      .find((c) => name.test(c) && !c.endsWith('='))
  /** Signs in through the shop, carrying `cookie` back from it; the member's cookie. */
  const signIn = async (cookie = '') => {
    const left = await visit(externalSignInUrl('shop', '/'))
    const flow = cookieOf(left, /^crombolo-external-member=/) as string
    const at = await fetch(left.headers.get('location') as string, { redirect: 'manual' })
    const callback = new URL(at.headers.get('location') as string)
    const back = await visit(`${callback.pathname}${callback.search}`, {
      headers: { cookie: [flow, cookie].filter(Boolean).join('; ') },
    })
    return cookieOf(back, /^(__Host-)?umbMember/) as string
  }
  const account = async (cookie?: string) => {
    const response = await visit('/', cookie ? { headers: { cookie } } : {})
    const html = await response.text()
    const all = (cls: string) =>
      [...html.matchAll(new RegExp(`class="${cls}"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1])
    return {
      response,
      all,
      kept: !(response.headers.get('cache-control') ?? '').includes('no-store'),
    }
  }
  const rows = () => h.server.db.q.selectFrom('commerce_customer_sign_in').selectAll().execute()
  const ticketOf = async (cookie: string) => {
    const signing = await h.server.db.q
      .selectFrom('key_value')
      .select('value')
      .where('key', '=', 'crombolo/memberCookieKey')
      .executeTakeFirst()
    return readMemberTicket(
      String(signing?.value ?? ''),
      decodeURIComponent(cookie.split('=').slice(1).join('=')),
    )
  }
  return { h, fake, shop, carts, visit, signIn, account, rows, ticketOf }
}

describe(`a customer signed in through the shop (${dialectUnderTest})`, () => {
  test('becomes a member; the shop’s tokens are kept sealed; the account page is theirs alone', async () => {
    const s = await customerSite()
    s.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: true, name: 'Ada' })
    const anonymous = await s.account()
    expect(anonymous.all('nobody')).toHaveLength(1)
    expect(anonymous.kept).toBe(false)

    const member = await s.signIn()
    expect(member).toBeDefined()
    expect((await new MemberRepository(s.h.server.db).byEmail('ada@example.test'))?.name).toBe(
      'Ada',
    )
    const [row] = await s.rows()
    expect(row?.access_sealed).toStartWith('v1:')
    const access = openSecret(String(row?.access_sealed), SECRET_KEY)
    expect(row?.access_sealed).not.toContain(access.slice(0, 20))
    expect(openSecret(String(row?.refresh_sealed), SECRET_KEY)).not.toBe('')

    const page = await s.account(member)
    expect(page.all('name')).toEqual(['Ada'])
    expect(page.all('order')).toEqual(['#1002', '#1001'])
    expect(page.all('address')).toEqual(['Hobart'])
    expect(page.kept).toBe(false)
    // The kit's <Account>, as `crombolo commerce add` writes it.
    expect(page.all('order-status')).toEqual(['Paid', 'Fulfilled'])
    expect(page.all('address address-default')).toHaveLength(1)
    expect(anonymous.all('account-sign-in')).toHaveLength(1)
  }, 60_000)

  test('a token about to run out is refreshed; a refused refresh ends the shop’s part only', async () => {
    const s = await customerSite()
    s.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: true, name: 'Ada' })
    s.fake.accessLasts(30)
    const member = await s.signIn()
    expect((await s.account(member)).all('name')).toEqual(['Ada'])
    expect(s.fake.refreshes()).toBeGreaterThanOrEqual(1)

    s.fake.refuseRefresh()
    const refused = await s.account(member)
    expect(refused.all('nobody')).toHaveLength(1)
    expect(await s.rows()).toHaveLength(0)
    // Still signed in to the site.
    const ticket = await s.ticketOf(member)
    const ada = await new MemberRepository(s.h.server.db).byEmail('ada@example.test')
    expect(ticket?.stamp).toBe(ada?.securityStamp ?? '')
  }, 60_000)

  test('a cart begun signed out becomes the customer’s, its lines kept', async () => {
    const s = await customerSite()
    s.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: true })
    const cart = await s.shop.createCart([{ variantId: 'sample:variant:MUG-S', quantity: 2 }], {
      context: { culture: '' },
      signal: new AbortController().signal,
    })
    await s.signIn(`__Host-crombolo-cart=${cart.id}`)
    expect(s.carts.get(cart.id)?.customer).toBe('ada@example.test')
    expect(s.carts.get(cart.id)?.lines[0]?.quantity).toBe(2)
  }, 60_000)

  test('signing out, or a changed stamp, deletes the shop’s tokens; old ones are swept', async () => {
    const s = await customerSite()
    s.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: true })
    const member = await s.signIn()
    expect((await s.ticketOf(member))?.shop).toBe(String((await s.rows())[0]?.key))
    const out = await s.visit('/umbraco/members/logout', {
      method: 'POST',
      headers: {
        cookie: member,
        origin: ORIGIN,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'returnUrl=%2F',
    })
    expect(out.status).toBe(303)
    expect(await s.rows()).toHaveLength(0)

    const again = await s.signIn()
    expect(await s.rows()).toHaveLength(1)
    await s.h.server.db.q.updateTable('member').set({ security_stamp_token: 'changed' }).execute()
    await s.account(again)
    expect(await s.rows()).toHaveLength(0)

    await s.signIn()
    await s.h.server.db.q
      .updateTable('commerce_customer_sign_in')
      .set({ created_at: DbDate.toDb(new Date(Date.now() - 30 * 24 * 3600_000)) })
      .execute()
    expect(await s.h.server.customerSessions?.sweep()).toBe(1)
  }, 60_000)

  test('story 578: signing out ends the shop’s session with its ID token, and here alone without one', async () => {
    const s = await customerSite({ endSession: true })
    s.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: true })
    const signOut = (cookie: string) =>
      s.visit('/umbraco/members/logout', {
        method: 'POST',
        headers: {
          cookie,
          origin: ORIGIN,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'returnUrl=%2F',
      })
    const member = await s.signIn()
    expect((await s.rows())[0]?.id_sealed).toStartWith('v1:')
    const out = await signOut(member)
    const there = await fetch(out.headers.get('location') as string, { redirect: 'manual' })
    expect(there.status).toBe(302)
    expect(there.headers.get('location')).toBe(`${ORIGIN}/`)
    expect(await s.rows()).toHaveLength(0)

    // A sign-in from before the ID token was kept.
    const old = await s.signIn()
    await s.h.server.db.q
      .updateTable('commerce_customer_sign_in')
      .set({ id_sealed: null })
      .execute()
    expect((await signOut(old)).headers.get('location')).toBe('/')
    expect(await s.rows()).toHaveLength(0)
  }, 60_000)

  test('a cart made while signed in is the customer’s', async () => {
    const identified: string[] = []
    const shop = sampleCommerce()
    const carts = siteCarts(
      shop,
      true,
      {},
      {
        current: async () => 'a-token',
        identify: async (cartId: string) => {
          identified.push(cartId)
        },
      },
    )
    const made = await carts.create([{ variantId: 'sample:variant:MUG-S', quantity: 1 }])
    expect(identified).toEqual([made.id])
  })
})

describe('the shop’s sign-in at start', () => {
  test('is refused without a shop offering it, or a secret key to seal its tokens', async () => {
    await expect(
      signedInServer({
        eachPublished: true,
        config: {
          commerce: sampleCommerce(),
          secretKey: SECRET_KEY,
          memberIdentityProviders: [shopCustomers()],
        },
      }),
    ).rejects.toThrow('offers no customer sign-in')
    await expect(
      signedInServer({
        eachPublished: true,
        config: {
          commerce: sampleCommerce({ customers: { issuer: 'https://id.example', clientId: 'c' } }),
          secretKey: undefined,
          memberIdentityProviders: [shopCustomers()],
        },
      }),
    ).rejects.toThrow('CROMBOLO_SECRET_KEY')
  })

  test('the sample passes the customer checks with a token from its issuer', async () => {
    const fake = await startFakeOidc(CLIENT_ID)
    fakes.push(fake)
    fake.as({ sub: 'ada-1', email: 'ada@example.test', name: 'Ada' })
    const left = await fetch(
      `${fake.issuer}/authorize?redirect_uri=http://localhost/cb&state=s&nonce=n`,
      {
        redirect: 'manual',
      },
    )
    const code = new URL(left.headers.get('location') as string).searchParams.get('code') as string
    const tokens = (await (
      await fetch(`${fake.issuer}/token`, {
        method: 'POST',
        body: new URLSearchParams({ code, client_id: CLIENT_ID, code_verifier: 'v' }),
      })
    ).json()) as { access_token: string }
    const report = await commerceConnectorConformance({
      connector: sampleCommerce({ customers: { issuer: fake.issuer, clientId: CLIENT_ID } }),
      product: 'ceramic-mug',
      collection: 'kitchen',
      word: 'coffee',
      cart: { variant: 'sample:variant:MUG-S' },
      customer: { token: tokens.access_token },
    })
    expect(report.checks.filter((c) => !c.ok)).toEqual([])
    expect(report.checks.some((c) => c.name.startsWith('customers:'))).toBe(true)
  })
})
