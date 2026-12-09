/**
 * Story 178: the back office vouches for its user to the host's own service —
 * a short-lived token, signed with the host's key, that the host checks with
 * nothing but that key. Story 554: the site's own live-site handlers are given one too.
 */
import { afterEach, describe, expect, setSystemTime, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management'
import { AuditLog, ExternalLoginRepository, externalLoginProvider } from '@crombolo/data'
import {
  checkHost,
  entra,
  type HostConfig,
  type LiveSiteStatus,
  loadConfig,
  oidc,
  reusedHostTokens,
} from '@crombolo/server'
import { decodeProtectedHeader, jwtVerify } from 'jose'
import type { SiteLiveSiteContext } from '../packages/server/src/site-backoffice.ts'
import {
  BACKOFFICE,
  bootServer,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'

const HOST: HostConfig = {
  origin: 'https://tools.example.com',
  signingKey: 'a key of at least thirty-two bytes, kept by the host',
  keyId: 'installation-7',
}
const key = new TextEncoder().encode(HOST.signingKey)
const PATH = `${BACKOFFICE}/crombolo/api/host-token`

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.close()
      .catch(() => {})
})

async function hosted(host: HostConfig | null = HOST): Promise<Harness> {
  const h = await signedInServer({ config: { host: host ?? undefined } })
  open.push(h.db)
  return h
}

const ask = (h: Harness, headers: Record<string, string> = {}) =>
  h.call(PATH, { method: 'POST', headers })

async function token(h: Harness): Promise<string> {
  const response = await ask(h)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const body = (await response.json()) as { token: string; expiresIn: number }
  expect(body.expiresIn).toBe(300)
  return body.token
}

describe('the configuration', () => {
  test('without a host there is no route', async () => {
    const h = await hosted(null)
    expect((await ask(h)).status).toBe(404)
  })

  test('a host that could not be used refuses to start, naming the field', () => {
    expect(() => checkHost({ ...HOST, origin: 'http://tools.example.com' })).toThrow('host.origin')
    expect(() => checkHost({ ...HOST, origin: 'https://tools.example.com/path' })).toThrow(
      'host.origin',
    )
    expect(() => checkHost({ ...HOST, signingKey: 'too short' })).toThrow('host.signingKey')
    expect(() => checkHost({ ...HOST, keyId: ' ' })).toThrow('host.keyId')
    expect(() => loadConfig({ host: { ...HOST, signingKey: 'short' } })).toThrow('host.signingKey')
    expect(() => checkHost({ ...HOST, origin: 'http://localhost:4000' })).not.toThrow()
  })
})

describe('the token', () => {
  test('a host checks it with the key alone, for its own origin', async () => {
    const h = await hosted()
    const issued = await token(h)
    const { payload, protectedHeader } = await jwtVerify(issued, key, {
      audience: HOST.origin,
      algorithms: ['HS256'],
    })
    expect(protectedHeader.kid).toBe(HOST.keyId)
    expect((payload.exp as number) - (payload.iat as number)).toBeLessThanOrEqual(300)
    const me = await h.json<{ id: string; name: string }>(`${V1}/user/current`)
    expect(payload).toMatchObject({
      sub: me.id,
      name: me.name,
      site: { nodeId: h.server.config.nodeId },
    })
    expect(payload.groups).toContain('admin')
    expect(payload.sections).toContain('Umb.Section.Settings')

    await expect(
      jwtVerify(issued, key, { audience: 'https://elsewhere.example' }),
    ).rejects.toThrow()
    await expect(
      jwtVerify(issued, new TextEncoder().encode('another key that is also long enough!!')),
    ).rejects.toThrow()
    expect(decodeProtectedHeader(issued).alg).toBe('HS256')
  })

  test('says what the person holds now', async () => {
    const h = await hosted()
    const writer = await signInAsGroup(h, 'writer')
    const before = (await jwtVerify(await token(writer), key, { audience: HOST.origin })).payload
    expect(before.groups).toEqual(['writer'])
    const me = await writer.json<{ id: string }>(`${V1}/user/current`)
    const groups = await h.json<{ items: Array<{ id: string; alias: string }> }>(
      `${V1}/user-group?take=100`,
    )
    const editor = groups.items.find((group) => group.alias === 'editor')?.id as string
    expect((await h.post(`${V1}/user-group/${editor}/users`, [{ id: me.id }])).status).toBe(200)
    const after = (await jwtVerify(await token(writer), key, { audience: HOST.origin })).payload
    expect([...(after.groups as string[])].sort()).toEqual(['editor', 'writer'])
  })
})

describe('who gets one', () => {
  test('nobody signed in, signed out, or disabled', async () => {
    const h = await hosted()
    const server = await bootServer({ config: { host: HOST }, keepDatabase: true })
    open.push(server)
    expect((await server.fetch(new Request(`${ORIGIN}${PATH}`, { method: 'POST' }))).status).toBe(
      401,
    )

    const writer = await signInAsGroup(h, 'writer')
    await token(writer)
    const me = await writer.json<{ id: string }>(`${V1}/user/current`)
    expect((await h.post(`${V1}/user/disable`, { userIds: [{ id: me.id }] })).status).toBe(200)
    expect((await ask(writer)).status).toBe(401)

    const out = await h.call(
      `${V1}/security/back-office/signout?post_logout_redirect_uri=${encodeURIComponent(`${ORIGIN}${BACKOFFICE}/logout`)}`,
    )
    expect(out.status).toBe(302)
    expect((await ask(h)).status).toBe(401)
  })

  test('not a request from another site', async () => {
    const h = await hosted()
    expect((await ask(h, { origin: 'https://evil.example' })).status).toBe(403)
  })

  test('no more than ten a minute each', async () => {
    const h = await hosted()
    for (let i = 0; i < 10; i++) expect((await ask(h)).status).toBe(200)
    const limited = await ask(h)
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('60')
  })

  test('an issue is not an audit entry', async () => {
    const h = await hosted()
    const before = (await new AuditLog(h.server.db).query({}, { skip: 0, take: 500 })).total
    await token(h)
    const after = (await new AuditLog(h.server.db).query({}, { skip: 0, take: 500 })).total
    expect(after).toBe(before)
  })
})

describe('the person at the host’s own provider (372)', () => {
  const ISSUER = 'https://login.corp.example'
  const corp = (locked = true) =>
    oidc({ id: 'corp', name: 'Corp', issuer: ISSUER, clientId: 'back-office-app', locked })
  const linked = async (identity?: { value: string; issuer: string }) => {
    const h = await signedInServer({
      config: { host: { ...HOST, provider: 'corp' }, backofficeIdentityProviders: [corp()] },
    })
    open.push(h.db)
    const me = await h.json<{ id: string }>(`${V1}/user/current`)
    await new ExternalLoginRepository(h.server.db).link(
      me.id,
      externalLoginProvider('user', 'corp'),
      'sign-in-sub',
      identity,
    )
    return (await jwtVerify(await token(h), key, { audience: HOST.origin })).payload
  }

  test('names them by the subject and issuer their link recorded', async () => {
    const payload = await linked({ value: 'subject-1', issuer: ISSUER })
    expect(payload.host_sub).toBe('subject-1')
    expect(payload.host_iss).toBe(ISSUER)
  })

  test('says nothing for a link with no value, or one from another issuer, or none', async () => {
    expect((await linked(undefined)).host_sub).toBeUndefined()
    const elsewhere = await linked({ value: 'subject-1', issuer: 'https://other.example' })
    expect(elsewhere.host_sub).toBeUndefined()
    expect(elsewhere.host_iss).toBeUndefined()
    const h = await signedInServer({
      config: { host: { ...HOST, provider: 'corp' }, backofficeIdentityProviders: [corp()] },
    })
    open.push(h.db)
    const payload = (await jwtVerify(await token(h), key, { audience: HOST.origin })).payload
    expect(payload.host_sub).toBeUndefined()
    expect(payload.name).toBeDefined()
  })

  test('a provider that is unknown or not locked stops the site starting', () => {
    expect(() => checkHost({ ...HOST, provider: 'corp' }, [])).toThrow(/not one of/)
    expect(() => checkHost({ ...HOST, provider: 'corp' }, [corp(false)])).toThrow(/must be locked/)
    expect(() => checkHost({ ...HOST, provider: 'corp' }, [corp(false)], ['corp'])).not.toThrow()
    expect(() => checkHost({ ...HOST, provider: 'corp' }, [corp()])).not.toThrow()
    expect(() =>
      loadConfig({
        host: { ...HOST, provider: 'corp' },
        backofficeIdentityProviders: [corp(false)],
      }),
    ).toThrow(/must be locked/)
    const tenant = entra({ tenantId: 't', clientId: 'c', locked: true })
    expect(() => checkHost({ ...HOST, provider: 'entra' }, [tenant])).not.toThrow()
  })
})

describe('the site’s own live-site handlers (554)', () => {
  const PLUGIN = `${BACKOFFICE}/crombolo/api`
  type Context = SiteLiveSiteContext

  async function handled(
    options: {
      host?: HostConfig | null
      state?: (context: Context) => unknown
      between?: (context: Context) => unknown
      config?: Record<string, unknown>
    } = {},
  ) {
    const h = await signedInServer({
      config: {
        ...(options.host === null ? {} : { host: options.host ?? HOST }),
        liveSite: {
          address: 'http://127.0.0.1:9',
          client: { id: 'crombolo-back-office-working-copy', secret: 'a-working-copy-secret-1' },
        },
        backoffice: {
          liveSite: {
            ...(options.state ? { state: options.state as never } : {}),
            ...(options.between ? { between: options.between as never } : {}),
          },
        },
        ...options.config,
      },
    })
    open.push(h.db)
    return h
  }
  const status = (h: Harness) => h.json<LiveSiteStatus>(`${PLUGIN}/live-site`)

  afterEach(() => setSystemTime())

  test('between and state are given a token the host accepts as the person', async () => {
    const given: Array<string | undefined> = []
    const h = await handled({
      between: async ({ hostToken }) => {
        given.push(await hostToken())
        return { label: '3 waiting', href: 'section/changes' }
      },
      state: async ({ hostToken }) => {
        given.push(await hostToken())
        return undefined
      },
    })
    expect((await status(h)).between).toEqual({ label: '3 waiting', href: 'section/changes' })
    expect(given).toHaveLength(2)
    expect(given[0]).toBe(given[1] as string)
    const { payload } = await jwtVerify(given[0] as string, key, { audience: HOST.origin })
    const me = await h.json<{ id: string; name: string }>(`${V1}/user/current`)
    expect(payload).toMatchObject({ sub: me.id, name: me.name })
    expect(payload.groups).toContain('admin')
  })

  test('names the person’s account at the host, where their link recorded it (372)', async () => {
    const ISSUER = 'https://login.corp.example'
    const given: Array<string | undefined> = []
    const h = await handled({
      host: { ...HOST, provider: 'corp' },
      config: {
        backofficeIdentityProviders: [
          oidc({ id: 'corp', name: 'Corp', issuer: ISSUER, clientId: 'app', locked: true }),
        ],
      },
      between: async ({ hostToken }) => {
        given.push(await hostToken())
        return undefined
      },
    })
    const me = await h.json<{ id: string }>(`${V1}/user/current`)
    await new ExternalLoginRepository(h.server.db).link(
      me.id,
      externalLoginProvider('user', 'corp'),
      'sign-in-sub',
      { value: 'subject-1', issuer: ISSUER },
    )
    await status(h)
    const { payload } = await jwtVerify(given[0] as string, key, { audience: HOST.origin })
    expect(payload.host_sub).toBe('subject-1')
    expect(payload.host_iss).toBe(ISSUER)
  })

  test('without a host there is none', async () => {
    const given: Array<string | undefined> = ['unset']
    const h = await handled({
      host: null,
      between: async ({ hostToken }) => {
        given[0] = await hostToken()
        return { label: 'Changes', href: 'section/changes' }
      },
    })
    expect((await status(h)).between?.label).toBe('Changes')
    expect(given[0]).toBeUndefined()
  })

  test('past the person’s rate there is none, and the handler’s answer is still shown', async () => {
    const given: Array<string | undefined> = ['unset']
    const h = await handled({
      between: async ({ hostToken }) => {
        given[0] = await hostToken()
        return { label: 'Changes', href: 'section/changes' }
      },
    })
    for (let i = 0; i < 10; i++) expect((await ask(h)).status).toBe(200)
    expect((await status(h)).between?.label).toBe('Changes')
    expect(given[0]).toBeUndefined()
  })

  test('the same token within four minutes, counting nothing; a new one after', async () => {
    const start = new Date()
    setSystemTime(start)
    const given: Array<string | undefined> = []
    const h = await handled({
      between: async ({ hostToken }) => {
        given.push(await hostToken())
        return undefined
      },
    })
    await status(h)
    setSystemTime(new Date(start.getTime() + 30_000))
    await status(h)
    // One issue in all: the route has nine of the person's ten left in this minute.
    for (let i = 0; i < 9; i++) expect((await ask(h)).status).toBe(200)
    expect((await ask(h)).status).toBe(429)
    setSystemTime(new Date(start.getTime() + 239_000))
    await status(h)
    expect(given).toHaveLength(3)
    expect(new Set(given).size).toBe(1)

    setSystemTime(new Date(start.getTime() + 241_000))
    await status(h)
    expect(given).toHaveLength(4)
    expect(given[3]).toBeDefined()
    expect(given[3]).not.toBe(given[0])
    const { payload } = await jwtVerify(given[3] as string, key, { audience: HOST.origin })
    expect(payload.iat).toBe(Math.floor((start.getTime() + 241_000) / 1000))
  })

  test('the same groups and sections in another order keep the token', async () => {
    let issued = 0
    const tokens = reusedHostTokens(async () => `token ${++issued}`)
    const as = (groups: string[], sections: string[]) =>
      ({
        id: 'p',
        name: 'P',
        groups: groups.map((alias) => ({ alias })),
        allowedSections: sections,
      }) as unknown as Principal
    expect(await tokens(as(['editor', 'admin'], ['content', 'media']))).toBe('token 1')
    expect(await tokens(as(['admin', 'editor'], ['media', 'content']))).toBe('token 1')
    expect(issued).toBe(1)
  })

  test('CI and an API client are not people, and are given none', async () => {
    let issued = 0
    const tokens = reusedHostTokens(async () => {
      issued++
      return 'a token'
    })
    const person = { id: 'p', name: 'P', groups: [], allowedSections: [] } as unknown as Principal
    expect(await tokens({ ...person, ci: { rule: 'r', claims: {} } })).toBeUndefined()
    expect(await tokens({ ...person, viaClient: 'directory' })).toBeUndefined()
    expect(issued).toBe(0)
    expect(await tokens(person)).toBe('a token')
  })

  test('a refused or failed issue is none, and the next call tries again', async () => {
    const answers: Array<() => Promise<string | undefined>> = [
      async () => undefined,
      async () => {
        throw new Error('it broke')
      },
      async () => 'a token',
    ]
    const tokens = reusedHostTokens(() => (answers.shift() as () => Promise<string>)())
    const person = { id: 'p', name: 'P', groups: [], allowedSections: [] } as unknown as Principal
    expect(await tokens(person)).toBeUndefined()
    expect(await tokens(person)).toBeUndefined()
    expect(await tokens(person)).toBe('a token')
    expect(await tokens(person)).toBe('a token')
  })

  test('a person whose groups changed is issued a new one', async () => {
    let issued = 0
    const tokens = reusedHostTokens(async () => `token ${++issued}`)
    const person = { id: 'p', name: 'P', groups: [], allowedSections: [] } as unknown as Principal
    expect(await tokens(person)).toBe('token 1')
    const promoted = { ...person, groups: [{ alias: 'editor' }] } as unknown as Principal
    expect(await tokens(promoted)).toBe('token 2')
  })
})
