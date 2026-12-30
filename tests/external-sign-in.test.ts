/**
 * Story 031: signing in through an external identity provider, for members on
 * the site and users in the backoffice, against an OpenID Connect provider the
 * test serves itself.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  ExternalLoginRepository,
  externalLoginProvider,
  MemberRepository,
  PublicAccessRepository,
  SYSTEM_MEMBER_TYPE,
} from '@crombolo/data'
import {
  awsIdentityCenter,
  type CromboloConfig,
  decideSignIn,
  entra,
  type IdentityProvider,
  IdentityProviderOverrides,
  oidc,
  syncedGroups,
} from '@crombolo/server'
import { type FakeOidc, startFakeOidc } from './support/fake-oidc.ts'
import { bootServer, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Array<Pick<Harness, 'db'>> = []
const fakes: FakeOidc[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (fakes.length > 0) fakes.pop()?.stop()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

describe('the presets', () => {
  test('know their issuer, scopes and claims', () => {
    const microsoft = entra({ tenantId: 'contoso', clientId: 'c', clientSecret: 's' })
    expect(microsoft.oidc).toMatchObject({
      id: 'entra',
      name: 'Microsoft',
      issuer: 'https://login.microsoftonline.com/contoso/v2.0',
      scopes: ['openid', 'profile', 'email'],
      claims: { email: 'email', name: 'name', groups: 'groups' },
    })
    const aws = awsIdentityCenter({ issuer: 'https://idc.example', clientId: 'c' })
    expect(aws.oidc).toMatchObject({ id: 'aws', name: 'AWS', issuer: 'https://idc.example' })
    const custom = oidc({
      id: 'okta',
      name: 'Okta',
      issuer: 'https://okta.example',
      clientId: 'c',
      claims: { email: 'mail' },
      groups: { claim: 'roles', map: { admin: 'Staff' } },
    })
    expect(custom.oidc.claims).toEqual({ email: 'mail', name: 'name', groups: 'roles' })
    expect(custom.groupMap).toEqual({ admin: 'Staff' })
    expect([custom.autoCreate, custom.linkByEmail, custom.emailsVerified]).toEqual([
      true,
      false,
      false,
    ])
  })

  test('refuse a bad id and missing settings', () => {
    expect(() => oidc({ id: 'Not OK', name: 'x', issuer: 'https://x', clientId: 'c' })).toThrow()
    expect(() => entra({ tenantId: '', clientId: 'c' })).toThrow()
    expect(() => awsIdentityCenter({ issuer: '', clientId: 'c' })).toThrow()
  })
})

describe('what a first sign-in comes to', () => {
  const provider = { autoCreate: true, linkByEmail: false, emailsVerified: false, name: 'Fake' }
  const identity = { email: 'ada@example.test', emailVerified: true }

  test('an account already linked signs in, whatever its email', () => {
    expect(decideSignIn({ linked: 'a', sameEmail: 'b', identity, provider })).toEqual({
      kind: 'signIn',
      ownerKey: 'a',
    })
  })

  test('an email already taken is linked only when allowed and verified', () => {
    expect(decideSignIn({ linked: undefined, sameEmail: 'b', identity, provider }).kind).toBe(
      'refuse',
    )
    const linking = { ...provider, linkByEmail: true }
    expect(
      decideSignIn({ linked: undefined, sameEmail: 'b', identity, provider: linking }),
    ).toEqual({ kind: 'link', ownerKey: 'b' })
    const unverified = { ...identity, emailVerified: false }
    expect(
      decideSignIn({ linked: undefined, sameEmail: 'b', identity: unverified, provider: linking })
        .kind,
    ).toBe('refuse')
    expect(
      decideSignIn({
        linked: undefined,
        sameEmail: 'b',
        identity: unverified,
        provider: { ...linking, emailsVerified: true },
      }).kind,
    ).toBe('link')
  })

  test('nobody yet is created when allowed, and an account with no email never is', () => {
    expect(decideSignIn({ linked: undefined, sameEmail: undefined, identity, provider })).toEqual({
      kind: 'create',
    })
    expect(
      decideSignIn({
        linked: undefined,
        sameEmail: undefined,
        identity,
        provider: { ...provider, autoCreate: false },
      }).kind,
    ).toBe('refuse')
    expect(
      decideSignIn({
        linked: undefined,
        sameEmail: undefined,
        identity: { email: undefined, emailVerified: false },
        provider,
      }).kind,
    ).toBe('refuse')
  })
})

describe('groups that follow the account', () => {
  const map = { 'staff-claim': 'Staff', 'vip-claim': 'VIP' }

  test('match the claim for the mapped groups and keep the rest', () => {
    expect(syncedGroups(['Staff', 'Newsletter'], ['vip-claim'], map)).toEqual(['Newsletter', 'VIP'])
    expect(syncedGroups([], ['staff-claim', 'unmapped'], map)).toEqual(['Staff'])
    expect(syncedGroups(['staff'], ['staff-claim'], map)).toEqual(['Staff'])
  })
})

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`

const VIEW = `export default function Page({ model, member }) {
  return (
    <main>
      <h1>{model.name}</h1>
      <p class="who">{member ? member.username : 'anonymous'}</p>
    </main>
  )
}
`

const CLIENT_ID = 'crombolo-site'
const KEY = 'a-secret-key-for-sealing-client-secrets-305'

/** A site with a members-only page open to the Staff group, and a provider that maps `staff-claim` to it. */
async function memberSite(
  options: Partial<Parameters<typeof oidc>[0]> = {},
  config: Partial<CromboloConfig> = {},
) {
  const fake = await startFakeOidc(CLIENT_ID)
  fakes.push(fake)
  const root = mkdtempSync(join(process.cwd(), 'output', 'external-sign-in-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': VIEW,
  })
  const provider: IdentityProvider = oidc({
    id: 'fake',
    name: 'Fake',
    issuer: fake.issuer,
    clientId: CLIENT_ID,
    clientSecret: 'shh',
    groups: { map: { 'staff-claim': 'Staff' } },
    ...options,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      memberIdentityProviders: [provider],
      ...config,
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const page = async (name: string, parent: string | null = null) => {
    const response = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const key = response.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    return key
  }
  await h.post(`${V1}/member-group`, { name: 'Staff' })
  const home = await page('Home')
  const login = await page('Login', home)
  const secret = await page('Secret', home)
  await new PublicAccessRepository(h.server.db).save({
    nodeKey: secret,
    loginNodeKey: login,
    errorNodeKey: home,
    memberGroupNames: ['Staff'],
    memberUserNames: [],
  })
  h.server.cache.invalidate()

  const visit = (path: string, init: RequestInit = {}) =>
    h.server.fetch(new Request(`http://localhost${path}`, { redirect: 'manual', ...init }))
  const cookieOf = (response: Response, name: string) =>
    response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0] as string)
      .find((c) => c.startsWith(`${name}=`) && c.length > name.length + 1)

  /** The whole round trip: leave for the provider, sign in there, come back. */
  const signIn = async (returnUrl = '/secret') => {
    const started = await visit(
      `/umbraco/members/external/fake?returnUrl=${encodeURIComponent(returnUrl)}`,
    )
    expect(started.status).toBe(302)
    const flow = cookieOf(started, 'crombolo-external-member') as string
    const atProvider = await fetch(started.headers.get('location') as string, {
      redirect: 'manual',
    })
    const callback = new URL(atProvider.headers.get('location') as string)
    const back = await visit(`${callback.pathname}${callback.search}`, {
      headers: { cookie: flow },
    })
    const member = back.headers
      .getSetCookie()
      .map((c) => c.split(';')[0] as string)
      .find((c) => /^(__Host-)?umbMember/.test(c) && !c.endsWith('='))
    return { status: back.status, location: back.headers.get('location') ?? '', member }
  }
  const page_ = async (path: string, cookie?: string) => {
    const response = await visit(path, cookie ? { headers: { cookie } } : {})
    const body = await response.text()
    return {
      heading: /<h1>([^<]*)<\/h1>/.exec(body)?.[1],
      who: /class="who">([^<]*)</.exec(body)?.[1],
    }
  }
  return { h, fake, signIn, page: page_, visit }
}

describe(`members signing in through a provider (${process.env.CROMBOLO_DB ?? 'sqlite'})`, () => {
  test('exit: a page protected by a member group is served after signing in through the provider', async () => {
    const { h, fake, signIn, page } = await memberSite()
    expect((await page('/secret')).heading).toBe('Login')

    fake.as({ sub: 'ada-1', email: 'Ada@Example.test', name: 'Ada', groups: ['staff-claim'] })
    const result = await signIn()
    expect(result.status).toBe(302)
    expect(result.location).toBe('/secret')
    expect(result.member).toBeDefined()
    expect(await page('/secret', result.member)).toEqual({
      heading: 'Secret',
      who: 'ada@example.test',
    })

    // A member was created, linked, and put in the mapped group, with no password.
    const member = await new MemberRepository(h.server.db).byEmail('ada@example.test')
    expect(member?.roles).toEqual(['Staff'])
    expect(member?.passwordHash).toBeNull()
    const links = await new ExternalLoginRepository(h.server.db).forOwner(member?.key as string)
    expect(links.map((l) => [l.loginProvider, l.providerKey])).toEqual([
      [externalLoginProvider('member', 'fake'), 'ada-1'],
    ])
    // Story 364: what names the person, `sub` here, and the issuer it came from.
    expect(links[0]?.identity).toEqual({ value: 'ada-1', issuer: fake.issuer })
    expect(fake.lastAuthorize()?.get('code_challenge_method')).toBe('S256')
  })

  test('the next sign-in finds the same member, and their groups follow the claim', async () => {
    const { h, fake, signIn, page } = await memberSite()
    fake.as({ sub: 'ada-1', email: 'ada@example.test', groups: ['staff-claim'] })
    await signIn()
    // A link made before story 364 has no identity; the next sign-in records it.
    const logins = new ExternalLoginRepository(h.server.db)
    await logins.recordIdentity(externalLoginProvider('member', 'fake'), 'ada-1', undefined)
    fake.as({ sub: 'ada-1', email: 'ada@example.test', groups: [] })
    const again = await signIn()
    expect(again.status).toBe(302)
    expect((await logins.find(externalLoginProvider('member', 'fake'), 'ada-1'))?.identity).toEqual(
      { value: 'ada-1', issuer: fake.issuer },
    )
    const members = await new MemberRepository(h.server.db).filter({ skip: 0, take: 10 })
    expect(members.total).toBe(1)
    expect(members.items[0]?.roles).toEqual([])
    // No longer in Staff: the page is the error page now.
    expect((await page('/secret', again.member)).heading).toBe('Home')
  })

  test('an email already taken is refused unless linking by verified email is on', async () => {
    const refused = await memberSite()
    await refused.h.post(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: 'ada@example.test',
      username: 'ada',
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: 'Ada' }],
    })
    refused.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: true })
    const no = await refused.signIn()
    expect(no.member).toBeUndefined()
    expect(no.location).toContain('memberLoginFailed=1')
    expect(decodeURIComponent(no.location)).toContain('already exists')
    // Closed before the next site boots: on Postgres the next one resets the
    // schema this one is still connected to.
    await refused.h.db.close()
    open.splice(open.indexOf(refused.h), 1)

    const linking = await memberSite({ linkByEmail: true })
    await linking.h.post(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: 'ada@example.test',
      username: 'ada',
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: 'Ada' }],
    })
    linking.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: false })
    expect((await linking.signIn()).member).toBeUndefined()
    linking.fake.as({ sub: 'ada-1', email: 'ada@example.test', email_verified: true })
    const yes = await linking.signIn('/')
    expect(yes.member).toBeDefined()
    expect((await linking.page('/', yes.member)).who).toBe('ada')
  })

  test('a member created with no password is linked at their first sign-in through the provider', async () => {
    const { h, fake, signIn } = await memberSite({ linkByEmail: true })
    const created = await h.post(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: 'grace@example.test',
      username: 'grace',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: 'Grace' }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    fake.as({ sub: 'grace-1', email: 'grace@example.test', email_verified: true })
    expect((await signIn('/')).member).toBeDefined()
    const logins = await new ExternalLoginRepository(h.server.db).forOwner(key)
    expect(logins).toHaveLength(1)
    expect(
      (await new MemberRepository(h.server.db).byUsername('grace'))?.passwordHash ?? null,
    ).toBeNull()
  })

  test('the login form refuses a member with no password, and guesses never lock them out', async () => {
    const { h, fake, signIn, visit } = await memberSite({ linkByEmail: true })
    await h.post(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: 'alan@example.test',
      username: 'alan',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: 'Alan' }],
    })
    const formLogin = (password: string) =>
      visit('/umbraco/members/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ username: 'alan', password }),
      })
    for (const password of ['', 'guess', 'another guess', 'x', 'y', 'z', 'still guessing'])
      expect((await formLogin(password)).status).toBe(401)
    const stored = await new MemberRepository(h.server.db).byUsername('alan')
    expect(stored?.isLockedOut).toBe(false)
    expect(stored?.failedPasswordAttempts ?? 0).toBe(0)
    // The provider sign-in still works, which a lockout would have stopped.
    fake.as({ sub: 'alan-1', email: 'alan@example.test', email_verified: true })
    expect((await signIn('/')).member).toBeDefined()
  })

  test('a forged, stale or misdirected token signs nobody in', async () => {
    const { fake, signIn } = await memberSite()
    fake.as({ sub: 'eve', email: 'eve@example.test' })
    for (const change of [
      { foreignKey: true },
      { expired: true },
      { audience: 'someone-else' },
      { nonce: 'replayed' },
    ]) {
      fake.tamper(change)
      const result = await signIn('/')
      expect([JSON.stringify(change), result.member]).toEqual([JSON.stringify(change), undefined])
      expect(result.location).toContain('memberLoginFailed=1')
    }
  })

  test('the callback is on the address the visitor used, as the proxy in front says it', async () => {
    const { visit } = await memberSite()
    const started = await visit('/umbraco/members/external/fake?returnUrl=%2F', {
      headers: { 'x-forwarded-host': 'members.example.test', 'x-forwarded-proto': 'https' },
    })
    const sent = new URL(started.headers.get('location') as string)
    expect(sent.searchParams.get('redirect_uri')).toBe(
      'https://members.example.test/umbraco/members/external/fake/callback',
    )
  })

  test('a callback without the flow it started from is refused', async () => {
    const { visit } = await memberSite()
    const response = await visit('/umbraco/members/external/fake/callback?code=x&state=y')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('memberLoginFailed=1')
    expect((await visit('/umbraco/members/external/nope')).status).toBe(404)
  })

  test("an administrator's override applies at the next sign-in", async () => {
    // The code names the wrong client, which the provider refuses.
    const { h, fake, signIn } = await memberSite({ clientId: 'wrong-client' }, { secretKey: KEY })
    fake.as({ sub: 'ada-1', email: 'ada@example.test', groups: ['staff-claim'] })
    expect((await signIn('/')).member).toBeUndefined()

    // Story 305: a new client id comes with its own secret.
    const code = oidc({ id: 'fake', name: 'Fake', issuer: fake.issuer, clientId: 'wrong-client' })
    const store = new IdentityProviderOverrides(h.server.db, KEY)
    const withSecret = { ...code, oidc: { ...code.oidc, clientSecret: 'shh' } }
    expect(await store.update('member', withSecret, { clientId: CLIENT_ID })).toMatchObject({
      ok: false,
      error: expect.stringContaining('A new issuer needs its own secret'),
    })
    expect(
      await store.update('member', withSecret, { clientId: CLIENT_ID, clientSecret: 'shh' }),
    ).toMatchObject({ ok: true })
    expect((await signIn('/')).member).toBeDefined()
  })

  test('a locked provider signs in by the config, whatever was stored before (305)', async () => {
    for (const [options, config] of [
      [{ locked: true }, {}],
      [{}, { lockedIdentityProviders: ['fake'] }],
      [{}, { lockedIdentityProviders: 'all' as const }],
    ] as const) {
      const { h, fake, signIn } = await memberSite(options, { secretKey: KEY, ...config })
      fake.as({ sub: 'ada-1', email: 'ada@example.test', groups: ['staff-claim'] })
      // Stored while it was not locked: a client the provider refuses.
      const unlocked = oidc({
        id: 'fake',
        name: 'Fake',
        issuer: fake.issuer,
        clientId: CLIENT_ID,
        clientSecret: 'shh',
      })
      await new IdentityProviderOverrides(h.server.db, KEY).update('member', unlocked, {
        clientId: 'wrong-client',
        clientSecret: 'shh',
      })
      expect((await signIn('/')).member, JSON.stringify(config)).toBeDefined()
      const locked = new IdentityProviderOverrides(
        h.server.db,
        KEY,
        'lockedIdentityProviders' in config ? config.lockedIdentityProviders : [],
      )
      const refused = await locked.update(
        'member',
        { ...unlocked, locked: 'locked' in options },
        {
          name: 'Other',
        },
      )
      expect(refused.ok ? '' : refused.error).toContain('is locked by the')
    }
  }, 20_000)

  test('a provider sent to an issuer the config did not name, with no secret of its own, signs nobody in (305)', async () => {
    const { h, visit } = await memberSite({}, { secretKey: KEY })
    // As an override from before 305 could be: a new issuer and no secret kept for it.
    await h.server.db.q
      .insertInto('key_value')
      .values({
        key: 'crombolo:identity-provider:member:fake',
        value: JSON.stringify({ issuer: 'https://elsewhere.example.test' }),
        update_date: new Date().toISOString(),
      })
      .execute()
    const started = await visit('/umbraco/members/external/fake?returnUrl=%2F')
    expect(started.status).toBe(302)
    const location = started.headers.get('location') as string
    expect(location).toContain('memberLoginFailed=1')
    expect(decodeURIComponent(location)).toContain('not available')
    expect(location).not.toContain('elsewhere.example.test')
  })

  test("an app's sign-in naming the provider goes straight to it", async () => {
    const app = 'https://app.example.test/callback'
    const { visit } = await memberSite(
      {},
      {
        deliveryApi: {
          enabled: true,
          memberAuthorization: {
            authorizationCodeFlow: { enabled: true, loginRedirectUrls: [app], loginPage: '/login' },
          },
        },
      },
    )
    const authorize = `/umbraco/delivery/api/v1/security/member/authorize?client_id=umbraco-member&redirect_uri=${encodeURIComponent(app)}&response_type=code&code_challenge=abc&code_challenge_method=S256&scope=openid`
    const named = await visit(`${authorize}&identity_provider=UmbracoMembers.fake`)
    expect(named.status).toBe(302)
    const location = new URL(named.headers.get('location') as string, 'http://localhost')
    expect(location.pathname).toBe('/umbraco/members/external/fake')
    expect(location.searchParams.get('returnUrl')).toContain(
      '/umbraco/delivery/api/v1/security/member/authorize',
    )
    expect((await visit(`${authorize}&identity_provider=nope`)).status).toBe(400)
  })
})

describe(`backoffice users signing in through a provider (${process.env.CROMBOLO_DB ?? 'sqlite'})`, () => {
  test('a new user is created in the mapped group, and the session carries the OAuth flow on', async () => {
    const fake = await startFakeOidc(CLIENT_ID)
    fakes.push(fake)
    // Nobody can sign in with a password here, so the checks below go through a pipeline's client.
    const pipeline = { id: 'crombolo-back-office-pipeline', secret: 'a-pipeline-secret-1' }
    const server = await bootServer({
      eachPublished: true,
      config: {
        allowLocalLogin: false,
        apiClient: pipeline,
        backofficeIdentityProviders: [
          oidc({
            id: 'fake',
            name: 'Fake',
            issuer: fake.issuer,
            clientId: CLIENT_ID,
            groups: { map: { 'editors-claim': 'editor' } },
          }),
        ],
      },
    })
    open.push({ db: { close: () => server.close() } })
    const visit = (path: string, init: RequestInit = {}) =>
      server.fetch(new Request(`http://localhost${path}`, { redirect: 'manual', ...init }))
    const security = '/umbraco/management/api/v1/security/back-office'
    const granted = await visit(`${security}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: pipeline.id,
        client_secret: pipeline.secret,
      }).toString(),
    })
    const { access_token } = (await granted.json()) as { access_token: string }
    const asAdmin = async <T>(path: string): Promise<T> => {
      const response = await visit(path, { headers: { authorization: `Bearer ${access_token}` } })
      expect(response.status).toBe(200)
      return (await response.json()) as T
    }

    // Turning local login off closes the password endpoints, not only the form.
    const json = { 'content-type': 'application/json' }
    const password = await visit(`${security}/login`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ username: 'admin@crombolo.local', password: 'test-password' }),
    })
    expect(password.status).toBe(403)
    expect(password.headers.get('set-cookie')).toBeNull()
    const code = await visit(`${security}/verify-2fa`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ provider: 'x', code: '1' }),
    })
    expect(code.status).toBe(403)

    // The login page goes straight to the provider with one way in (story 446), and is
    // shown after a refusal.
    const deep = `${server.config.backOfficePath}/section/media`
    const loginUrl = `${server.config.backOfficePath}/login?ReturnUrl=${encodeURIComponent(deep)}`
    const straight = await visit(loginUrl)
    expect(straight.status).toBe(303)
    expect(straight.headers.get('location')).toBe(
      `${security}/external/fake?returnUrl=${encodeURIComponent(deep)}`,
    )
    const loginPage = await (await visit(`${loginUrl}&externalLoginError=Refused`)).text()
    expect(loginPage).toContain('disable-local-login')
    expect(loginPage).toContain('Fake')
    expect(loginPage).toContain(`${security}/external/fake?returnUrl=`)

    fake.as({
      sub: 'grace-1',
      email: 'grace@example.test',
      name: 'Grace',
      groups: ['editors-claim'],
    })
    const started = await visit(`${security}/external/fake?returnUrl=${encodeURIComponent(deep)}`)
    const flow = started.headers
      .getSetCookie()
      .map((c) => c.split(';')[0] as string)
      .find((c) => c.startsWith('crombolo-external-user=')) as string
    const atProvider = await fetch(started.headers.get('location') as string, {
      redirect: 'manual',
    })
    const callback = new URL(atProvider.headers.get('location') as string)
    const back = await visit(`${callback.pathname}${callback.search}`, {
      headers: { cookie: flow },
    })
    expect(back.status).toBe(302)
    expect(back.headers.get('location')).toBe(deep)
    const session = back.headers
      .getSetCookie()
      .map((c) => c.split(';')[0] as string)
      .find((c) => /umbSession/.test(c) && !c.endsWith('=')) as string
    expect(session).toBeDefined()

    // Story 809: the page is told which provider, and its pop-up starts there.
    const means = await visit(`${security}/signed-in-with`, { headers: { cookie: session } })
    expect(await means.json()).toEqual({ password: false, provider: { id: 'fake', name: 'Fake' } })
    const lander = `${server.config.backOfficePath}/auth-callback`
    const popUp = async (query: string) => visit(`${security}/external-login?${query}`)
    const direct = await popUp(`provider=fake&returnUrl=${encodeURIComponent(deep)}`)
    expect(direct.status).toBe(303)
    expect(direct.headers.get('location')).toBe(
      `${security}/external/fake?returnUrl=${encodeURIComponent(`${lander}?returnUrl=${encodeURIComponent(deep)}`)}`,
    )
    const elsewhere = await popUp('provider=fake&returnUrl=https://elsewhere.example.test')
    expect(elsewhere.headers.get('location')).toBe(
      `${security}/external/fake?returnUrl=${encodeURIComponent(lander)}`,
    )
    expect((await popUp('provider=nobody')).status).toBe(404)

    // The session is the whole sign-in.
    const me = await visit(`${V1}/user/current`, { headers: { cookie: session } })
    expect(me.status).toBe(200)
    expect(((await me.json()) as { email: string }).email).toBe('grace@example.test')

    const users = await asAdmin<{
      items: Array<{ email: string; userGroupIds: Array<{ id: string }> }>
    }>(`${V1}/user?skip=0&take=50`)
    const grace = users.items.find((u) => u.email === 'grace@example.test')
    expect(grace).toBeDefined()
    const groups = await asAdmin<{ items: Array<{ id: string; alias: string }> }>(
      `${V1}/user-group?skip=0&take=50`,
    )
    const editor = groups.items.find((g) => g.alias === 'editor')
    expect(grace?.userGroupIds.map((g) => g.id)).toEqual([editor?.id as string])

    const providers = await asAdmin<Array<{ providerSchemeName: string; isLinkedOnUser: boolean }>>(
      `${V1}/user/current/login-providers`,
    )
    expect(providers).toEqual([
      expect.objectContaining({ providerSchemeName: 'Umbraco.fake', isLinkedOnUser: false }),
    ])
  })
})
