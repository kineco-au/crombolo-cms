/**
 * The full back-office sign-in flow, end to end through the real server:
 * login → authenticated request → kept alive → sign-out.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  AuthStore,
  cookieNames,
  DEFAULT_AUTH_SETTINGS,
  deriveChallenge,
  generatePassword,
  hashPassword,
  parseCookies,
  resetAdminPassword,
  timingSafeEqual,
  verifyPassword,
} from '@crombolo/auth'
import { DEFAULT_BACKOFFICE_PATH as BACKOFFICE } from '@crombolo/core'
import { resetPostgresSchema } from './support/db.ts'
import { createServer } from './support/harness.ts'

const V1 = '/umbraco/management/api/v1'
const SECURITY = `${V1}/security/back-office`
const ORIGIN = 'http://localhost'
const CLIENT_ID = 'umbraco-back-office'
const ADMIN = { username: 'admin@crombolo.local', password: 'test-password' }

const names = cookieNames({ siteName: 'Crombolo', securePrefix: true })

/** A minimal cookie jar, since the flow depends on cookies being carried. */
class Jar {
  #cookies = new Map<string, string>()

  absorb(response: Response): void {
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(';')
      const parsed = parseCookies(pair ?? '')
      for (const [name, value] of parsed) {
        if (value === '') this.#cookies.delete(name)
        else this.#cookies.set(name, value)
      }
    }
  }

  get header(): string {
    return [...this.#cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ')
  }

  get(name: string): string | undefined {
    return this.#cookies.get(name)
  }

  get size(): number {
    return this.#cookies.size
  }
}

/** Servers opened by a test, closed afterwards so pools are not exhausted. */
const openServers: Array<{ close(): Promise<void> }> = []

afterEach(async () => {
  while (openServers.length > 0) {
    const server = openServers.pop()
    // The whole server, poller and jobs included, not just its database
    await server?.close().catch(() => {})
  }
})

async function freshServer() {
  // Each test needs an untouched database: several of them change the admin
  // password, and on Postgres every test in this file shares one.
  await resetPostgresSchema()
  const server = await createServer()
  openServers.push(server)
  const jar = new Jar()

  const call = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers)
    if (jar.header) headers.set('cookie', jar.header)
    const response = await server.fetch(
      new Request(`${ORIGIN}${path}`, { ...init, headers, redirect: 'manual' }),
    )
    jar.absorb(response)
    return response
  }

  const form = (body: Record<string, string>) => ({
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })

  return { server, jar, call, form }
}

/** Signs in as a browser does, the jar keeping the session. */
async function signIn({ call }: Awaited<ReturnType<typeof freshServer>>) {
  const login = await call(`${SECURITY}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(ADMIN),
  })
  expect(login.status).toBe(200)
  return login
}

/** Makes the signed-in session last used that long ago. */
async function idleFor(harness: Awaited<ReturnType<typeof freshServer>>, seconds: number) {
  await new AuthStore(harness.server.db).touchSession(
    harness.jar.get(names.session) as string,
    new Date(Date.now() - seconds * 1000),
  )
}

const lastUsed = async (harness: Awaited<ReturnType<typeof freshServer>>) =>
  (await new AuthStore(harness.server.db).findSession(harness.jar.get(names.session) as string))
    ?.usedAt as Date

describe('password hashing', () => {
  test('argon2id round-trips and rejects a wrong password', async () => {
    const hash = await hashPassword('correct horse battery staple')
    expect(hash).toStartWith('$argon2id$')
    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true)
    expect(await verifyPassword('wrong', hash)).toBe(false)
  })

  test('a missing or malformed hash never verifies', async () => {
    expect(await verifyPassword('anything', null)).toBe(false)
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false)
  })
})

describe('PKCE', () => {
  test('challenges are base64url, with no padding to confuse a query string', () => {
    expect(deriveChallenge('abc')).not.toContain('=')
    expect(deriveChallenge('abc')).not.toContain('+')
    expect(deriveChallenge('abc')).not.toContain('/')
  })

  test('comparison is length-safe', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true)
    expect(timingSafeEqual('abc', 'abd')).toBe(false)
    expect(timingSafeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('sign-in flow', () => {
  test('login rejects bad credentials with 401 and sets no session', async () => {
    const { call, jar } = await freshServer()
    const response = await call(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: ADMIN.username, password: 'wrong' }),
    })
    expect(response.status).toBe(401)
    expect(jar.get(names.session)).toBeUndefined()
  })

  test('login rejects an unknown user with the same shape', async () => {
    const { call } = await freshServer()
    const response = await call(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'nobody@example.com', password: 'whatever' }),
    })
    expect(response.status).toBe(401)
  })

  test('signing in sets the session, httpOnly, and nothing else', async () => {
    const harness = await freshServer()
    const login = await signIn(harness)
    const cookies = login.headers.getSetCookie()
    expect(cookies).toHaveLength(1)
    expect(cookies[0]).toStartWith(`${names.session}=`)
    expect(cookies[0]).toContain('HttpOnly')
    expect(cookies[0]).toContain('Secure')
  })

  test('the issued session authenticates Management API requests', async () => {
    const harness = await freshServer()
    await signIn(harness)

    const response = await harness.call(`${V1}/user/current`)
    expect(response.status).toBe(200)
    const user = await response.json()
    expect(user.userName).toBe(ADMIN.username)
    expect(user.isAdmin).toBe(true)
    // Seeded from the admin group's section rows, translated to manifest aliases.
    expect(user.allowedSections).toContain('Umb.Section.Content')
    expect(user.allowedSections).toContain('Umb.Section.Users')
    expect(user.userGroupIds.length).toBeGreaterThan(0)
  })

  test('a write relying on the session from another site is refused', async () => {
    const harness = await freshServer()
    await signIn(harness)
    const from = (origin: string) =>
      harness.call(`${SECURITY}/keep-alive`, { method: 'POST', headers: { origin } })
    expect((await from('https://evil.example')).status).toBe(403)
    expect((await from(ORIGIN)).status).toBe(200)
    const upload = await harness.call(`${V1}/temporary-file`, {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    })
    expect(upload.status).toBe(401)
  })

  test('a back office loaded before an upgrade is sent to start over, and its tokens are refused', async () => {
    const harness = await freshServer()
    await signIn(harness)
    const authorize = await harness.call(`${SECURITY}/authorize?client_id=${CLIENT_ID}`)
    expect(authorize.status).toBe(302)
    expect(authorize.headers.get('location')).toBe(BACKOFFICE)
    const refresh = await harness.call(
      `${SECURITY}/token`,
      harness.form({ client_id: CLIENT_ID, grant_type: 'refresh_token', refresh_token: 'x' }),
    )
    expect(refresh.status).toBe(400)
    expect((await refresh.json()).error).toBe('invalid_client')
  })

  test('the login page goes back only to somewhere on this site', async () => {
    const { call } = await freshServer()
    const page = async (query: string) => (await call(`${BACKOFFICE}/login?${query}`)).text()
    const deep = `${BACKOFFICE}/section/media`
    expect(await page(`ReturnUrl=${encodeURIComponent(deep)}`)).toContain(`return-url="${deep}"`)
    expect(await page(`returnUrl=${encodeURIComponent(deep)}`)).toContain(`return-url="${deep}"`)
    for (const away of ['https://evil.example/', '//evil.example', 'javascript:alert(1)']) {
      const html = await page(`ReturnUrl=${encodeURIComponent(away)}`)
      expect(html).toContain(`return-url="${BACKOFFICE}"`)
      expect(html).not.toContain('evil.example')
    }
  })
})

describe('session lifetime', () => {
  const WINDOW = DEFAULT_AUTH_SETTINGS.sessionSeconds

  test('says when it ends, a full length from being asked', async () => {
    const harness = await freshServer()
    expect((await harness.call(`${V1}/user/current/configuration`)).status).toBe(401)
    await signIn(harness)
    const { timeoutUtc } = await (await harness.call(`${V1}/user/current/configuration`)).json()
    const left = (new Date(timeoutUtc).getTime() - Date.now()) / 1000
    expect(left).toBeGreaterThan(WINDOW - 30)
    expect(left).toBeLessThanOrEqual(WINDOW)
  })

  test('using the back office keeps it, writing that at most once a minute', async () => {
    const harness = await freshServer()
    await signIn(harness)
    await idleFor(harness, 30)
    const before = await lastUsed(harness)
    const soon = await harness.call(`${V1}/user/current`)
    expect(soon.headers.getSetCookie()).toEqual([])
    expect(await lastUsed(harness)).toEqual(before)

    await idleFor(harness, WINDOW - 60)
    const later = await harness.call(`${V1}/user/current`)
    expect(later.status).toBe(200)
    expect(later.headers.getSetCookie()[0]).toStartWith(`${names.session}=`)
    expect(Date.now() - (await lastUsed(harness)).getTime()).toBeLessThan(30_000)
  })

  test('the plugin’s own calls use it without keeping it', async () => {
    const harness = await freshServer()
    await signIn(harness)
    await idleFor(harness, WINDOW - 60)
    const before = await lastUsed(harness)
    const response = await harness.call(`${BACKOFFICE}/crombolo/api/notices/mine`)
    expect(response.status).toBe(200)
    expect(await lastUsed(harness)).toEqual(before)
  })

  test('staying signed in extends it, and nothing revives it once it has ended', async () => {
    const harness = await freshServer()
    await signIn(harness)
    const keepAlive = () => harness.call(`${SECURITY}/keep-alive`, { method: 'POST' })
    await idleFor(harness, WINDOW - 60)
    const kept = await keepAlive()
    expect(kept.status).toBe(200)
    expect(kept.headers.getSetCookie()[0]).toStartWith(`${names.session}=`)
    expect(Date.now() - (await lastUsed(harness)).getTime()).toBeLessThan(30_000)

    await idleFor(harness, WINDOW + 120)
    expect((await keepAlive()).status).toBe(401)
    expect((await harness.call(`${V1}/user/current`)).status).toBe(401)
  })

  test('sign-out ends the session, clears the cookies and lands on the signed-out page', async () => {
    const harness = await freshServer()
    await signIn(harness)
    const session = harness.jar.get(names.session) as string
    const signout = await harness.call(
      `${SECURITY}/signout?post_logout_redirect_uri=${encodeURIComponent('https://evil.example.com')}`,
    )
    expect(signout.status).toBe(302)
    expect(signout.headers.get('location')).toBe(`${ORIGIN}${BACKOFFICE}/logout`)
    expect(harness.jar.size).toBe(0)
    const kept = await harness.server.fetch(
      new Request(`${ORIGIN}${V1}/user/current`, {
        headers: { cookie: `${names.session}=${encodeURIComponent(session)}` },
      }),
    )
    expect(kept.status).toBe(401)
  })
})

describe('administrator recovery', () => {
  /**
   * A seeded password is printed once, on the run that creates the database, and
   * seeding is idempotent — so without this there is no way back in. This is what
   * `bun run start:local` uses to guarantee the credentials it prints are valid.
   */
  test('sets a password that works and invalidates the old one', async () => {
    const harness = await freshServer()
    const store = new AuthStore(harness.server.db)

    const reset = await resetAdminPassword(store, ADMIN.username, 'brand-new-password')
    expect(reset?.login).toBe(ADMIN.username)
    expect(reset?.password).toBe('brand-new-password')

    const withNew = await harness.call(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: ADMIN.username, password: 'brand-new-password' }),
    })
    expect(withNew.status).toBe(200)

    const withOld = await harness.call(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ADMIN),
    })
    expect(withOld.status).toBe(401)
  })

  test('generates a password when none is given', async () => {
    const harness = await freshServer()
    const store = new AuthStore(harness.server.db)
    const reset = await resetAdminPassword(store, ADMIN.username)
    expect(reset?.password).toBeTruthy()
    expect(reset?.password.length).toBeGreaterThanOrEqual(12)

    const response = await harness.call(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: ADMIN.username, password: reset?.password }),
    })
    expect(response.status).toBe(200)
  })

  test('ends existing sessions, so a change really is a change', async () => {
    const harness = await freshServer()
    await signIn(harness)
    expect((await harness.call(`${V1}/user/current`)).status).toBe(200)

    const reset = await resetAdminPassword(
      new AuthStore(harness.server.db),
      ADMIN.username,
      'rotated',
    )
    expect(reset?.sessionsEnded).toBeGreaterThan(0)
    expect((await harness.call(`${V1}/user/current`)).status).toBe(401)
  })

  test('keeps sessions when the password is unchanged, so a restart does not sign editors out', async () => {
    const harness = await freshServer()
    await signIn(harness)

    const reset = await resetAdminPassword(
      new AuthStore(harness.server.db),
      ADMIN.username,
      ADMIN.password,
    )
    expect(reset?.sessionsEnded).toBe(0)
    expect((await harness.call(`${V1}/user/current`)).status).toBe(200)
  })

  test('clears a lockout', async () => {
    const harness = await freshServer()
    const store = new AuthStore(harness.server.db)
    const user = await store.findUserByLogin(ADMIN.username)
    await store.lockOut(user?.id as number)
    expect((await store.findUserByLogin(ADMIN.username))?.isLockedOut).toBe(true)

    await resetAdminPassword(store, ADMIN.username, 'unlocked-me')
    expect((await store.findUserByLogin(ADMIN.username))?.isLockedOut).toBe(false)

    const response = await harness.call(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: ADMIN.username, password: 'unlocked-me' }),
    })
    expect(response.status).toBe(200)
  })

  test('reports an unknown login rather than creating an account', async () => {
    const harness = await freshServer()
    const store = new AuthStore(harness.server.db)
    expect(await resetAdminPassword(store, 'nobody@example.com', 'x')).toBeUndefined()
  })

  test('generated passwords are URL-safe and distinct', () => {
    const passwords = new Set(Array.from({ length: 20 }, () => generatePassword()))
    expect(passwords.size).toBe(20)
    for (const password of passwords) expect(password).toMatch(/^[A-Za-z0-9]+$/)
  })
})
