/**
 * Story 809: the dialog shown when a session ends takes the password itself. What the server
 * says of how someone signed in, and what the dialog asks for, sends and leaves behind.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { cookieNames } from '@crombolo/auth'
import {
  cromboloPlan,
  keptBasesMigration,
  migrate,
  STATE_DEVELOPER_REPORTS,
  sessionSignedInWithMigration,
  userHandlesMigration,
} from '@crombolo/data'
import {
  hasUnsaved,
  leaveWithoutAsking,
  stay,
  watchLeaving,
} from '../packages/backoffice-host/plugin/sign-in/leaving.js'
import {
  askSignedInWith,
  NOT_RECOGNISED,
  sendCode,
  sendPassword,
  WRONG_CODE,
} from '../packages/backoffice-host/plugin/sign-in/requests.js'
import {
  asksFor,
  sessionChanged,
  signedInWith,
} from '../packages/backoffice-host/plugin/sign-in/signed-in-with.js'
import {
  dialectUnderTest,
  EXTENSION_JOBS_REWIND,
  MEDIA_LANGUAGES_REWIND,
  migratedDb,
  SESSION_SIGNED_IN_WITH_REWIND,
} from './support/db.ts'
import { ADMIN, bootServer, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'

const SECURITY = `${V1}/security/back-office`

const open: { close(): Promise<void> }[] = []
const realFetch = globalThis.fetch
afterEach(async () => {
  globalThis.fetch = realFetch
  while (open.length > 0)
    await open
      .pop()
      ?.close()
      .catch(() => {})
})

describe(`migration 170 (${dialectUnderTest})`, () => {
  test('only adds a column, after 169, null for the sessions there are', async () => {
    expect(sessionSignedInWithMigration).toMatchObject({
      name: 'AddSessionSignedInWith',
      kind: 'expand',
      release: '0.112.0',
      from: STATE_DEVELOPER_REPORTS,
    })
    const db = await migratedDb()
    open.push(db)
    for (const statement of [
      ...MEDIA_LANGUAGES_REWIND,
      ...EXTENSION_JOBS_REWIND,
      ...SESSION_SIGNED_IN_WITH_REWIND,
    ])
      await db.exec(statement)
    await db.exec('UPDATE key_value SET value = ? WHERE value = ?', [
      STATE_DEVELOPER_REPORTS,
      userHandlesMigration.to,
      keptBasesMigration.to,
    ])
    await migrate(db, cromboloPlan, { by: 'test' })
    expect(await db.query('SELECT signed_in_with FROM user_login_session')).toEqual([])
  })
})

describe(`how someone signed in (${dialectUnderTest})`, () => {
  const ask = (h: Harness) => h.call(`${SECURITY}/signed-in-with`)

  test('is said while the session lasts, and to nobody after', async () => {
    const h = await signedInServer()
    open.push(h.db)
    const cookie = h.cookie()
    const said = await ask(h)
    expect(await said.json()).toEqual({ password: true, provider: null })
    expect(said.headers.get('cache-control')).toBe('no-store')
    expect(said.headers.get('set-cookie')).toBeNull()

    await h.call(`${SECURITY}/signout`)
    for (const headers of [{}, { cookie }] as Record<string, string>[]) {
      const refused = await h.server.fetch(
        new Request(`${ORIGIN}${SECURITY}/signed-in-with`, { headers }),
      )
      expect(refused.status).toBe(401)
      const body = await refused.text()
      expect(body).not.toContain('password')
      expect(body).not.toContain(ADMIN.username)
    }
  })

  test('asking does not count as using the session', async () => {
    const h = await signedInServer()
    open.push(h.db)
    const before = new Date(Date.now() - 30 * 60_000).toISOString()
    await h.server.db.exec('UPDATE user_login_session SET last_validated_utc = ?', [before])
    const used = () => h.server.db.query('SELECT last_validated_utc FROM user_login_session')
    const was = await used()
    expect((await ask(h)).status).toBe(200)
    expect(await used()).toEqual(was)
  })

  test('is not known for a session from before, or one whose provider is gone', async () => {
    const h = await signedInServer()
    open.push(h.db)
    for (const means of [null, 'provider:gone']) {
      await h.server.db.exec('UPDATE user_login_session SET signed_in_with = ?', [means])
      expect(await (await ask(h)).json()).toEqual({ password: false, provider: null })
    }
  })

  test('is never the password where local sign-in is off', async () => {
    const off = await bootServer({ config: { allowLocalLogin: false } })
    open.push(off.db)
    const [admin] = await off.db.query<{ id: number }>(
      'SELECT id FROM user_account WHERE login = ?',
      [ADMIN.username],
    )
    const now = new Date().toISOString()
    const id = crypto.randomUUID()
    await off.db.exec(
      `INSERT INTO user_login_session
         (session_id, user_id, logged_in_utc, last_validated_utc, signed_in_with)
       VALUES (?, ?, ?, ?, 'password')`,
      [id, admin?.id ?? 0, now, now],
    )
    const said = await off.fetch(
      new Request(`${ORIGIN}${SECURITY}/signed-in-with`, {
        headers: {
          cookie: `${cookieNames({ siteName: off.config.siteName, securePrefix: off.config.secureCookies }).session}=${id}`,
        },
      }),
    )
    expect(await said.json()).toEqual({ password: false, provider: null })
  })
})

describe('what the dialog asks for', () => {
  const provider = { id: 'entra', name: 'Microsoft' }
  const userName = 'maya@example.com'

  test('is the way they signed in this time', () => {
    const means = { password: true, provider: null }
    expect(asksFor({ timedOut: true, means, userName })).toBe('password')
    expect(asksFor({ timedOut: true, means: { password: false, provider }, userName })).toBe(
      'provider',
    )
  })

  test('is the sign-in page where that is not known, or nobody had signed in', () => {
    const means = { password: true, provider: null }
    expect(asksFor({ timedOut: true, means: undefined, userName })).toBe('page')
    expect(asksFor({ timedOut: true, means: { password: false, provider: null }, userName })).toBe(
      'page',
    )
    expect(asksFor({ timedOut: true, means, userName: undefined })).toBe('page')
    expect(asksFor({ timedOut: false, means, userName })).toBe('page')
  })

  test('is learnt as a session starts, kept when it ends, and never from the session before', async () => {
    const first = { password: true, provider: null }
    await sessionChanged(true, async () => first)
    await sessionChanged(false, async () => ({ password: false, provider }))
    expect(signedInWith()).toBe(first)

    let answer: (means: typeof first) => void = () => {}
    const slow = sessionChanged(true, () => new Promise((resolve) => (answer = resolve)))
    expect(signedInWith()).toBeUndefined()
    await sessionChanged(true, async () => undefined)
    answer(first)
    await slow
    expect(signedInWith()).toBeUndefined()
  })
})

describe('what the sign-in page and the dialog send', () => {
  const answering = (status: number, body?: unknown) => {
    const sent: { url: string; init?: RequestInit }[] = []
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      sent.push({ url, init })
      return new Response(body === undefined ? null : JSON.stringify(body), { status })
    }) as unknown as typeof fetch
    return sent
  }

  test('a password goes in the body alone, to the one endpoint', async () => {
    const sent = answering(200)
    expect(await sendPassword('maya@example.com', 'a-secret')).toEqual({ signedIn: true })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe('/umbraco/management/api/v1/security/back-office/login')
    expect(sent[0]?.init).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ username: 'maya@example.com', password: 'a-secret' }),
    })
  })

  test('each refusal has its words, and none repeats what was typed', async () => {
    for (const [status, refused] of [
      [401, NOT_RECOGNISED],
      [403, 'This account is locked or not approved.'],
      [500, 'Sign-in failed. Please try again.'],
    ] as const) {
      answering(status)
      expect(await sendPassword('maya@example.com', 'a-secret')).toEqual({ refused })
    }
    globalThis.fetch = (() => Promise.reject(new Error('a-secret'))) as unknown as typeof fetch
    expect(await sendPassword('maya@example.com', 'a-secret')).toEqual({
      refused: 'Could not reach the server.',
    })
    expect(await askSignedInWith()).toBeUndefined()
  })

  test('two-factor asks for a code, tried again until it is too late', async () => {
    answering(402, { enabledTwoFactorProviderNames: ['App'] })
    expect(await sendPassword('maya@example.com', 'a-secret')).toEqual({
      twoFactor: { provider: 'App' },
    })
    answering(400)
    expect(await sendCode('App', '000000')).toEqual({ refused: WRONG_CODE })
    answering(401)
    expect(await sendCode('App', '000000')).toEqual({
      refused: 'That took too long. Sign in again.',
      startOver: true,
    })
    answering(403)
    expect(await sendCode('App', '000000')).toMatchObject({ startOver: true })
    answering(200)
    expect(await sendCode('App', '123456')).toEqual({ signedIn: true })
  })
})

test('leaving asks what is unsaved without a prompt, then goes without one', () => {
  const page = new EventTarget() as unknown as typeof window
  watchLeaving(page)
  expect(hasUnsaved(page)).toBe(false)
  page.addEventListener('beforeunload', (event) => event.preventDefault())
  expect(hasUnsaved(page)).toBe(true)
  leaveWithoutAsking()
  expect(hasUnsaved(page)).toBe(false)
  stay()
  expect(hasUnsaved(page)).toBe(true)
})
