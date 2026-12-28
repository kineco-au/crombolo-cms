/**
 * Story 857: looking after users does not let someone sign in as them. How a person signs in
 * is changed only by someone who has everything that person has, or an administrator; every
 * way there is asked the same, and a refusal is in the audit log.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import type { Principal } from '@crombolo/api-management/domain'
import { base32Decode, totpCode, totpStep } from '@crombolo/auth'
import { AuditLog, type Db, UserGroupRepository, UserRepository } from '@crombolo/data'
import {
  bootstrapDatabase,
  createNodeLookup,
  createUserPorts,
  MediaFileStore,
  mediaStoreFor,
  REMOTE_API_PATH,
  type RemoteSettings,
  type UserLinkSender,
} from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  ADMIN,
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signIn,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'

const AUTHENTICATOR = 'UmbracoUserAppAuthenticator'
const DIRECTORY = { id: 'crombolo-back-office-directory', secret: 'a-directory-secret-1' }

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

const groupBody = (alias: string, sections: string[], more: Record<string, unknown> = {}) => ({
  name: alias,
  alias,
  sections,
  languages: [],
  hasAccessToAllLanguages: false,
  documentRootAccess: false,
  documentStartNode: null,
  mediaRootAccess: false,
  mediaStartNode: null,
  elementRootAccess: false,
  elementStartNode: null,
  fallbackPermissions: [],
  permissions: [],
  ...more,
})

const LOOKS_AFTER = ['Umb.Section.Content', 'Umb.Section.Settings', 'Umb.Section.Users']

async function site(config: Record<string, unknown> = {}) {
  const sent: Parameters<UserLinkSender>[0][] = []
  const h = await signedInServer({
    config: {
      secretKey: 'a-test-secret-key-that-is-long-enough-to-use',
      applicationUrl: '',
      sendUserLink: async (message: Parameters<UserLinkSender>[0]) => {
        sent.push(message)
      },
      ...config,
    },
  })
  open.push(h)
  const db = h.server.db
  const group = async (alias: string, sections: string[], more: Record<string, unknown> = {}) => {
    const made = await h.post(`${V1}/user-group`, groupBody(alias, sections, more))
    if (made.status !== 201) throw new Error(await made.text())
    return made.headers.get('umb-generated-resource') as string
  }
  const person = async (name: string, groups: string[]) => {
    const email = `${name}@example.com`
    const made = await h.post(`${V1}/user`, {
      kind: 'Default',
      email,
      userName: email,
      name,
      userGroupIds: groups.map((id) => ({ id })),
    })
    if (made.status !== 201) throw new Error(await made.text())
    const key = made.headers.get('umb-generated-resource') as string
    const reset = await h.json<{ resetPassword: string }>(`${V1}/user/${key}/reset-password`, {
      method: 'POST',
    })
    return { key, email, name, groups, password: reset.resetPassword }
  }
  type Person = Awaited<ReturnType<typeof person>>
  const as = (who: Person) => signIn(h.server, { username: who.email, password: who.password })
  const body = (who: Person, change: Record<string, unknown> = {}) => ({
    email: who.email,
    userName: who.email,
    name: who.name,
    languageIsoCode: '',
    userGroupIds: who.groups.map((id) => ({ id })),
    documentStartNodeIds: [],
    hasDocumentRootAccess: false,
    mediaStartNodeIds: [],
    hasMediaRootAccess: false,
    elementStartNodeIds: [],
    hasElementRootAccess: false,
    ...change,
  })
  const refusals = async () =>
    (await new AuditLog(db).query({ action: 'SignInChangeRefused' }, { skip: 0, take: 50 })).items
  return { h, db, sent, group, person, as, body, refusals }
}

/** Someone with Settings and Users (and Content, which Code needs), a colleague with the same, and someone with Code too. */
async function desk(config: Record<string, unknown> = {}) {
  const s = await site(config)
  const helpers = await s.group('helpers', LOOKS_AFTER)
  const developers = await s.group('developers', [...LOOKS_AFTER, 'Crombolo.Section.Code'])
  const helper = await s.person('helper', [helpers])
  const peer = await s.person('peer', [helpers])
  const dev = await s.person('dev', [developers])
  return { ...s, helpers, developers, helper, peer, dev, hands: await s.as(helper) }
}

const refused = async (response: Response) => {
  expect(response.status).toBe(403)
  expect(await response.json()).toMatchObject({
    operationStatus: 'HasMoreAccess',
    detail: expect.stringContaining('only an administrator'),
  })
}

async function turnOnTwoFactor(client: Harness) {
  const { secret } = await client.json<{ secret: string }>(
    `${V1}/user/current/2fa/${AUTHENTICATOR}`,
  )
  const on = await client.post(`${V1}/user/current/2fa/${AUTHENTICATOR}`, {
    secret,
    code: totpCode(base32Decode(secret), totpStep()),
  })
  expect(on.status).toBe(200)
}

describe(`someone with Settings and Users, and someone with Code (${dialectUnderTest})`, () => {
  test('their password is not reset', async () => {
    const { hands, dev, as } = await desk()
    await refused(await hands.post(`${V1}/user/${dev.key}/reset-password`, {}))
    await as(dev)
  })

  test('their password is not set', async () => {
    const { hands, dev, as } = await desk()
    await refused(
      await hands.post(`${V1}/user/${dev.key}/change-password`, {
        newPassword: 'chosen-by-the-helper',
      }),
    )
    await as(dev)
  })

  test('their e-mail address and user name are not changed; their name and language are', async () => {
    const { hands, dev, body, db } = await desk({ usernameIsEmail: false })
    const put = (change: Record<string, unknown>) =>
      hands.put(`${V1}/user/${dev.key}`, body(dev, change))
    await refused(await put({ email: 'mine@example.com' }))
    await refused(await put({ userName: 'mine' }))
    expect((await put({ name: 'Devon', languageIsoCode: 'da-DK' })).status).toBe(200)
    expect(await new UserRepository(db).byKey(dev.key)).toMatchObject({
      email: dev.email,
      userName: dev.email,
      name: 'Devon',
      languageIsoCode: 'da-DK',
    })
  })

  test('their two-factor is not reset', async () => {
    const { h, hands, dev, as } = await desk()
    await turnOnTwoFactor(await as(dev))
    await refused(await hands.del(`${V1}/user/${dev.key}/2fa/${AUTHENTICATOR}`))
    const listed = await h.json<{ isEnabledOnUser: boolean }[]>(`${V1}/user/${dev.key}/2fa`)
    expect(listed.some((p) => p.isEnabledOnUser)).toBe(true)
    expect((await h.del(`${V1}/user/${dev.key}/2fa/${AUTHENTICATOR}`)).status).toBe(200)
  })

  test('their invitation is not sent again', async () => {
    const { h, hands, developers, helpers, sent } = await desk()
    const invite = async (email: string, group: string) => {
      const made = await h.post(`${V1}/user/invite`, {
        email,
        userName: email,
        name: email,
        userGroupIds: [{ id: group }],
      })
      expect(made.status).toBe(201)
      return made.headers.get('umb-generated-resource') as string
    }
    const guest = await invite('guest@example.com', developers)
    const other = await invite('other@example.com', helpers)
    sent.length = 0
    await refused(await hands.post(`${V1}/user/invite/resend`, { user: { id: guest } }))
    expect(sent).toEqual([])
    expect((await hands.post(`${V1}/user/invite/resend`, { user: { id: other } })).status).toBe(200)
    expect(sent).toHaveLength(1)
  })

  test('nor on a live site looked at from another copy', async () => {
    const { hands, dev, db, refusals } = await desk({
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'all',
      } as RemoteSettings,
    })
    const patch = (body: unknown) =>
      hands.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/users/${dev.key}`, {
          method: 'PATCH',
          headers: { cookie: hands.cookie(), 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      )
    const answer = await patch({ email: 'mine@example.com' })
    expect(answer.status).toBe(403)
    expect(((await answer.json()) as { title: string }).title).toContain('only an administrator')
    expect((await new UserRepository(db).byKey(dev.key))?.email).toBe(dev.email)
    expect(await refusals()).toHaveLength(1)
    expect((await patch({ name: 'Devon' })).status).toBe(200)
  })

  test('disabling, enabling, unlocking and seeing them stay with Users', async () => {
    const { hands, dev } = await desk()
    const userIds = [{ id: dev.key }]
    for (const act of ['disable', 'enable', 'unlock'])
      expect((await hands.post(`${V1}/user/${act}`, { userIds })).status, act).toBe(200)
    expect((await hands.call(`${V1}/user/${dev.key}`)).status).toBe(200)
  })

  test('a refusal is in the audit log, naming who tried and whose account', async () => {
    const { hands, dev, helper, body, refusals } = await desk()
    expect((await hands.post(`${V1}/user/${dev.key}/reset-password`, {})).status).toBe(403)
    const changed = body(dev, { email: 'mine@example.com' })
    expect((await hands.put(`${V1}/user/${dev.key}`, changed)).status).toBe(403)
    const written = await refusals()
    expect(written).toHaveLength(2)
    for (const entry of written)
      expect(entry).toMatchObject({
        category: 'user',
        source: 'request',
        userKey: helper.key,
        userName: 'helper',
        entityType: 'User',
        entityKey: dev.key,
        entityName: 'dev',
      })
  })
})

describe(`who may (${dialectUnderTest})`, () => {
  test('someone who has everything they have does each, as does an administrator', async () => {
    const { h, hands, peer, dev, helper, body, refusals } = await desk({ usernameIsEmail: false })
    for (const [client, who] of [
      [hands, peer],
      [h, dev],
      [h, helper],
    ] as const) {
      expect((await client.post(`${V1}/user/${who.key}/reset-password`, {})).status).toBe(200)
      expect(
        (
          await client.post(`${V1}/user/${who.key}/change-password`, {
            newPassword: 'another-long-password',
          })
        ).status,
      ).toBe(200)
      expect((await client.del(`${V1}/user/${who.key}/2fa/${AUTHENTICATOR}`)).status).toBe(200)
      expect(
        (
          await client.put(
            `${V1}/user/${who.key}`,
            body(who, { email: `new-${who.email}`, userName: `new-${who.name}` }),
          )
        ).status,
      ).toBe(200)
    }
    expect(await refusals()).toEqual([])
  })

  test('someone changes their own password, name and e-mail address as before', async () => {
    const { hands, helper, body } = await desk()
    expect(
      (
        await hands.put(
          `${V1}/user/${helper.key}`,
          body(helper, {
            name: 'Helper',
            email: 'helper2@example.com',
            userName: 'helper2@example.com',
          }),
        )
      ).status,
    ).toBe(200)
    expect(
      (
        await hands.post(`${V1}/user/current/change-password`, {
          oldPassword: helper.password,
          newPassword: 'another-long-password',
        })
      ).status,
    ).toBe(200)
  })

  test("a client named as managing the site's users goes on as it did", async () => {
    const s = await site({
      apiClient: DIRECTORY,
      users: { managedBy: [DIRECTORY.id] },
    })
    const key = (await new UserGroupRepository(s.db).byAlias('editor'))?.key as string
    const narrow = {
      id: crypto.randomUUID(),
      name: 'The directory',
      isAdmin: false,
      viaClient: DIRECTORY.id,
      groupKeys: [key],
      allowedSections: [],
      groups: [],
    } as unknown as Principal
    const { users } = createUserPorts(s.db, {
      config: s.h.server.config,
      mediaFiles: new MediaFileStore(await mediaStoreFor(s.h.server.config)),
      nodes: createNodeLookup(s.db),
      endSessions: async () => {},
    })
    await new UserGroupRepository(s.db).setOwners(key, [key])
    const made = await users.create(narrow, {
      kind: 'Default',
      email: 'ada@example.com',
      userName: 'ada@example.com',
      name: 'Ada',
      groupKeys: [key],
    })
    const ada = made.status === 'Success' ? made.value : ''
    expect((await users.resetPassword(narrow, ada)).status).toBe('Success')
    expect((await users.resetPassword({ ...narrow, viaClient: 'another' }, ada)).status).toBe(
      'ManagedOutside',
    )
  })

  test('the back office is told whose sign-in may be changed', async () => {
    const { hands, peer, dev, helper, refusals } = await desk()
    const asked = [peer, dev, helper].map((p) => `signIn=${p.key}`).join('&')
    expect(await hands.json<unknown>(`${BACKOFFICE}/crombolo/api/users-managed?${asked}`)).toEqual({
      signIn: [peer.key, helper.key],
    })
    expect(await refusals()).toEqual([])
  })
})

describe('from the command line', () => {
  let here: LocalSite
  const env = { CROMBOLO_CLI_ACCESS: 'sign-in' }
  const run = (...args: string[]) => cli(here, args, env)
  const emails = (db: Db) =>
    db.q.selectFrom('user_account').select(['email', 'password_hash']).orderBy('id').execute()

  beforeAll(async () => {
    here = localSite('sign-in-changes')
    for (const [alias, sections] of [
      ['helpers', ['site', 'settings', 'users']],
      ['developers', ['site', 'settings', 'users', 'code']],
    ] as const) {
      const made = cli(here, [
        'users',
        'groups',
        'new',
        alias,
        '--name',
        alias,
        ...sections.flatMap((s) => ['--section', s]),
      ])
      expect(made.code, made.err).toBe(0)
    }
    await (await bootstrapDatabase(here.config)).db.close()
    const h = await serveSite(here)
    try {
      await signInAsGroup(h, 'helpers', 'helper@example.com')
      await signInAsGroup(h, 'helpers', 'peer@example.com')
      await signInAsGroup(h, 'developers', 'dev@example.com')
    } finally {
      await h.db.close()
    }
    await keepSignIn(here, await sessionFor(here, 'helper@example.com'))
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test.each([
    [['users', 'reset-password', 'dev@example.com']],
    [['users', 'reset-2fa', 'dev@example.com']],
    [['users', 'update', 'dev@example.com', '--email', 'mine@example.com']],
  ])(
    '%p is refused, and audited',
    async (args) => {
      const before = await withSiteDb(here, emails)
      const count = () =>
        withSiteDb(here, async (db) =>
          (
            await new AuditLog(db).query({ action: 'SignInChangeRefused' }, { skip: 0, take: 50 })
          ).items.filter((e) => e.source === 'cli' && e.entityName === 'dev@example.com'),
        )
      const had = (await count()).length
      const done = run(...args)
      expect(done.code, done.out).toBe(ERROR_KINDS.refused.exitCode)
      expect(done.err).toContain('only an administrator')
      expect(await withSiteDb(here, emails)).toEqual(before)
      expect(await count()).toHaveLength(had + 1)
    },
    60_000,
  )

  test('a colleague with the same is reset, and a name changed', () => {
    expect(run('users', 'reset-password', 'peer@example.com').code).toBe(0)
    expect(run('users', 'reset-2fa', 'peer@example.com').code).toBe(0)
    expect(run('users', 'update', 'dev@example.com', '--name', 'Devon').code).toBe(0)
  }, 60_000)

  test('an import, its undoing and inviting into a group they do not own are refused', () => {
    for (const args of [
      ['users', 'import', 'users.tgz', '--update'],
      ['users', 'revert', crypto.randomUUID()],
      ['users', 'invite', 'mine@example.com', '--group', 'developers'],
    ])
      expect(run(...args).code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
  }, 60_000)

  test('an administrator does each', async () => {
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    expect(run('users', 'reset-password', 'dev@example.com').code).toBe(0)
    expect(run('users', 'reset-2fa', 'dev@example.com').code).toBe(0)
  }, 60_000)
})
