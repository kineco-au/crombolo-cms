/**
 * Story 166: users made with a password or a link, what a group may do on a page, and API
 * clients, from the command line in a site folder and with --profile, each under the back
 * office's own rules. A secret is on stdout once and in no log; nobody is given more than
 * whoever asks has.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifyPassword } from '@crombolo/auth'
import { DocumentPermissions } from '@crombolo/core'
import { AuditLog, type Db, UserGroupRepository, UserRepository } from '@crombolo/data'
import { bootstrapDatabase, ensureApiClient, REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { reachable } from '../packages/cli/src/support/users.ts'
import { commandBeside } from './support/command.ts'
import { createPage, type TreeSite, treeSite, writeTreeSite } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signIn, signInAsGroup, V1 } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'

const PREFIX = 'crombolo-back-office-'
const SEEDED = { id: `${PREFIX}site`, secret: 'a-seeded-secret-12' }

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}
interface Made {
  key: string
  groups: string[]
  password: string | null
}
interface Client {
  id: string
  account: string
  enabled: boolean
  secret: string | null
  accountDisabled?: boolean
}
interface PageAccess {
  rule: string
  permissions: string[]
  was: string[]
  changed: boolean
  below: Array<{ path: string }>
  setOn: { path: string } | null
}

/** Everything the audit log keeps, for looking for what must not be in it. */
const auditText = async (db: Db) =>
  JSON.stringify((await new AuditLog(db).query({}, { skip: 0, take: 500 })).items)

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

describe('in a site folder', () => {
  let here: LocalSite
  const signedIn = { CROMBOLO_CLI_ACCESS: 'sign-in' }
  const run = (args: string[], env: Record<string, string> = {}) => cli(here, args, env)
  const piped = (args: string[], stdin: string) =>
    commandBeside(args, { cwd: here.dir, env: here.env({}), stdin })
  const user = (email: string) =>
    withSiteDb(here, async (db) =>
      (await new UserRepository(db).all()).find((u) => u.email === email),
    )
  const signsIn = async (email: string, password: string) => {
    const row = await withSiteDb(here, (db) =>
      db.q
        .selectFrom('user_account')
        .select(['password_hash'])
        .where('email', '=', email)
        .executeTakeFirst(),
    )
    return verifyPassword(password, row?.password_hash ?? '')
  }

  beforeAll(async () => {
    here = localSite('people-and-access')
    for (const [alias, sections] of [
      ['keepers', ['users', 'settings', 'site']],
      ['developers', ['users', 'settings', 'site', 'code']],
    ] as const) {
      const made = run([
        ...['users', 'groups', 'new', alias, '--name', alias],
        ...sections.flatMap((s) => ['--section', s]),
      ])
      expect(made.code, made.err).toBe(0)
    }
    await (await bootstrapDatabase(here.config)).db.close()
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      await signInAsGroup(h, 'keepers', 'keeper@example.com')
    } finally {
      await h.db.close()
    }
    const owned = run([...['users', 'groups', 'update', 'keepers', '--owner', 'keepers']])
    expect(owned.code, owned.err).toBe(0)
    const owns = run(['users', 'groups', 'update', 'developers', '--owner', 'keepers'])
    expect(owns.code, owns.err).toBe(0)
  }, 180_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('users new: a password alone on stdout, kept nowhere else, that signs them in', async () => {
    const dry = run([
      'users',
      'new',
      'dry@example.com',
      '--group',
      'writer',
      '--password',
      '--dry-run',
    ])
    expect(dry.code, dry.err).toBe(0)
    expect(dry.out).toContain('would make dry@example.com')
    expect(await user('dry@example.com')).toBeUndefined()

    const made = run([
      ...['users', 'new', 'ada@example.com', '--name', 'Ada Lovelace'],
      ...['--group', 'writer', '--group', 'editor', '--password'],
    ])
    expect(made.code, made.err).toBe(0)
    const password = made.out.trim()
    expect(password).toMatch(/^\S{12}$/)
    expect(made.err).toContain('made Ada Lovelace <ada@example.com>')
    expect(made.err).not.toContain(password)
    expect(await signsIn('ada@example.com', password)).toBe(true)
    expect(await withSiteDb(here, auditText)).not.toContain(password)

    const asJson = run([
      'users',
      'new',
      'bo@example.com',
      '--group',
      'writer',
      '--password',
      '-o',
      'json',
    ])
    const bo = json<Made>(asJson)
    expect(bo.groups).toEqual(['writer'])
    expect(asJson.out.split(bo.password as string)).toHaveLength(2)
    expect(asJson.err).not.toContain(bo.password as string)
    const entry = await withSiteDb(here, async (db) =>
      (await new AuditLog(db).query({ action: 'Create' }, { skip: 0, take: 50 })).items.find(
        (e) => e.entityKey === bo.key,
      ),
    )
    expect(entry).toMatchObject({ detail: 'crombolo users new', source: 'cli' })
  }, 120_000)

  test('users new --stdin takes one the rules allow, and says nothing of it', async () => {
    const good = await piped(
      ['users', 'new', 'cy@example.com', '--group', 'writer', '--stdin', '-o', 'json'],
      'correct-horse-battery',
    )
    expect(json<Made>(good).password).toBeNull()
    expect(good.out + good.err).not.toContain('correct-horse-battery')
    expect(await signsIn('cy@example.com', 'correct-horse-battery')).toBe(true)
    const short = await piped(
      ['users', 'new', 'di@example.com', '--group', 'writer', '--stdin'],
      'short',
    )
    expect(short.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(short.err).toContain('password rules')
    expect(await user('di@example.com')).toBeUndefined()
  }, 60_000)

  test('users new: refused with no way to sign in, no such group, or an address in use', async () => {
    const none = run(['users', 'new', 'di@example.com', '--group', 'writer'])
    expect(none.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(none.err).toContain('They need a password')
    expect(run(['users', 'new', 'di@example.com', '--group', 'nope', '--password']).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    expect(run(['users', 'new', 'ada@example.com', '--group', 'writer', '--password']).code).toBe(
      ERROR_KINDS.conflict.exitCode,
    )
    expect(await user('di@example.com')).toBeUndefined()
  }, 60_000)

  test('what a group may do on a page: a page that is not there, and a permission no page has', () => {
    expect(run(['users', 'groups', 'access', 'show', 'writer', '/Nowhere']).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    const wrong = run([
      ...['users', 'groups', 'access', 'set', 'writer', '/Nowhere'],
      ...['--permission', 'media:read'],
    ])
    expect(wrong.code).not.toBe(0)
  }, 60_000)

  test('api-client: made, listed, rotated and removed; its account stays, disabled', async () => {
    expect(
      json<Client>(
        run(['api-client', 'new', 'feed', '--group', 'editor', '--dry-run', '-o', 'json']),
      ).secret,
    ).toBeNull()
    const made = run(['api-client', 'new', 'feed', '--group', 'editor'])
    expect(made.code, made.err).toBe(0)
    const secret = made.out.trim()
    expect(secret).toMatch(/^\S{40,}$/)
    expect(made.err).not.toContain(secret)
    const stored = () =>
      withSiteDb(
        here,
        async (db) =>
          (await new UserRepository(db).clientCredentialOwner(`${PREFIX}feed`))?.secretHash,
      )
    expect(await verifyPassword(secret, (await stored()) ?? '')).toBe(true)
    expect(run(['api-client', 'new', `${PREFIX}feed`, '--group', 'editor']).code).toBe(
      ERROR_KINDS.conflict.exitCode,
    )
    expect(run(['api-client', 'new', 'bad id', '--group', 'editor']).code).toBe(
      ERROR_KINDS.usage.exitCode,
    )

    const listed = run(['api-client', 'list', '-o', 'json'])
    const client = json<{ items: Client[] }>(listed).items.find((c) => c.id === `${PREFIX}feed`)
    expect(client).toMatchObject({ enabled: true, groups: ['editor'], usedFor: [], lastUsed: null })
    expect(listed.out).not.toContain(secret)
    expect(listed.out).not.toContain((await stored()) as string)

    expect(
      json<Client>(run(['api-client', 'rotate', '--client', 'feed', '--dry-run', '-o', 'json']))
        .secret,
    ).toBeNull()
    expect(await verifyPassword(secret, (await stored()) ?? '')).toBe(true)
    const rotated = run(['api-client', 'rotate', '--client', 'feed'])
    expect(rotated.code, rotated.err).toBe(0)
    const second = rotated.out.trim()
    expect(await verifyPassword(second, (await stored()) ?? '')).toBe(true)
    expect(rotated.err).not.toContain(second)

    expect(run(['api-client', 'remove', 'feed', '--dry-run']).out).toContain('would be disabled')
    expect(await stored()).toBeDefined()
    const removed = json<Client>(run(['api-client', 'remove', 'feed', '-o', 'json']))
    expect(removed).toMatchObject({ enabled: false, accountDisabled: true })
    expect(await stored()).toBeUndefined()
    const account = await withSiteDb(here, (db) => new UserRepository(db).byKey(removed.account))
    expect(account).toMatchObject({ isApproved: false, kind: 'Api' })
    expect(run(['api-client', 'remove', 'feed']).code).toBe(ERROR_KINDS.not_found.exitCode)

    const entries = await withSiteDb(here, async (db) =>
      (await new AuditLog(db).query({}, { skip: 0, take: 500 })).items.filter(
        (e) => e.entityKey === removed.account,
      ),
    )
    expect(entries.map((e) => e.action).sort()).toEqual([
      'AddClientCredentials',
      'Create',
      'DeleteClientCredentials',
      'Disable',
      'RotateClientSecret',
    ])
    const text = await withSiteDb(here, auditText)
    for (const kept of [secret, second]) expect(text).not.toContain(kept)
  }, 180_000)

  test('api-client: the one the settings use stays, and one of two leaves its account enabled', async () => {
    const env = {
      CROMBOLO_API_CLIENT_ID: SEEDED.id,
      CROMBOLO_API_CLIENT_SECRET: SEEDED.secret,
    }
    await withSiteDb(here, (db) => ensureApiClient(db, SEEDED))
    const refused = run(['api-client', 'remove', SEEDED.id], env)
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain("The site's settings use")
    await withSiteDb(here, async (db) => {
      const users = new UserRepository(db)
      const owner = await users.clientCredentialOwner(SEEDED.id)
      await users.addClientCredential(owner?.userId as number, `${PREFIX}other`, 'x')
    })
    expect(json<Client>(run(['api-client', 'remove', 'other', '-o', 'json'])).accountDisabled).toBe(
      false,
    )
    const gone = json<Client>(run(['api-client', 'remove', SEEDED.id, '-o', 'json']))
    expect(gone.accountDisabled).toBe(true)
    // Named again in the settings, a new account is made beside the one kept.
    await withSiteDb(here, (db) => ensureApiClient(db, SEEDED))
    const again = json<{ items: Client[] }>(run(['api-client', 'list', '-o', 'json'], env)).items
    const seeded = again.find((c) => c.id === SEEDED.id)
    expect(seeded).toMatchObject({ enabled: true, groups: ['admin'] })
    expect(seeded?.account).not.toBe(gone.account)
  }, 120_000)

  test('api-client: the last administrator is not removed', async () => {
    const admin = await withSiteDb(here, async (db) => {
      const key = (await new UserGroupRepository(db).byAlias('admin'))?.key as string
      const users = new UserRepository(db)
      const people = (await users.all())
        .filter((u) => u.kind === 'Default' && u.groupKeys.includes(key))
        .map((u) => u.key)
      await users.removeFromGroup(key, people)
      return { key, people }
    })
    try {
      const last = run(['api-client', 'remove', SEEDED.id])
      expect(last.code, last.out).toBe(ERROR_KINDS.refused.exitCode)
      expect(last.err).toContain('That would leave the site with no administrator.')
    } finally {
      await withSiteDb(here, (db) => new UserRepository(db).addToGroup(admin.key, admin.people))
    }
  }, 60_000)

  test('someone who is no administrator gives nobody more than they have', async () => {
    await keepSignIn(here, await sessionFor(here, 'keeper@example.com'))
    const peer = run(
      ['users', 'new', 'peer@example.com', '--group', 'keepers', '--password'],
      signedIn,
    )
    expect(peer.code, peer.err).toBe(0)
    const invited = run(['users', 'invite', 'pal@example.com', '--group', 'keepers'], signedIn)
    expect(invited.code, invited.err).toBe(0)
    for (const [args, words] of [
      // They own the group, and do not have what it gives.
      [
        ['users', 'new', 'up@example.com', '--group', 'developers', '--password'],
        "access you don't",
      ],
      [['users', 'invite', 'up@example.com', '--group', 'developers'], "access you don't"],
      [['users', 'new', 'up@example.com', '--group', 'editor', '--password'], 'groups you own'],
      [['users', 'new', 'up@example.com', '--group', 'admin', '--password'], ''],
      [
        ['users', 'groups', 'access', 'set', 'keepers', '/Any', '--permission', 'pages:read'],
        'is for administrators',
      ],
      [['users', 'groups', 'access', 'clear', 'keepers', '/Any'], 'is for administrators'],
      [['api-client', 'list'], 'is for administrators'],
      [['api-client', 'new', 'mine', '--group', 'keepers'], 'is for administrators'],
      [['api-client', 'rotate', '--client', SEEDED.id], 'is for administrators'],
      [['api-client', 'remove', SEEDED.id], 'is for administrators'],
    ] as const) {
      const refused = run([...args], signedIn)
      expect(refused.code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err, args.join(' ')).toContain(words)
      expect(refused.out).toBe('')
    }
    expect(await user('up@example.com')).toBeUndefined()
    const tried = await withSiteDb(
      here,
      async (db) =>
        (await new AuditLog(db).query({ action: 'SignInChangeRefused' }, { skip: 0, take: 50 }))
          .items,
    )
    expect(tried).toHaveLength(2)
  }, 180_000)
})

describe(`on a hosted site, with --profile (${dialectUnderTest})`, () => {
  async function hosted(config: Record<string, unknown> = {}) {
    const root = writeTreeSite()
    const site: TreeSite = await treeSite({
      root,
      config: {
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
        },
        ...config,
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => site.h.server.fetch(request) })
    cleanup.push(async () => {
      await listening.stop(true)
      await site.close()
      rmSync(root, { recursive: true, force: true })
    })
    const url = `http://localhost:${listening.port}`
    const dir = mkdtempSync(join(process.cwd(), 'output', 'people-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "${url}"\n`)
    const made = (await (
      await site.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'people' })
    ).json()) as { token: string }
    const run = (args: string[], stdin?: string): Promise<Run> =>
      commandBeside([...args, '--profile', 'prod'], {
        cwd: dir,
        stdin,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: made.token,
        },
      })
    const remote = (as: Harness, method: string, path: string, body?: unknown) =>
      site.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
          method,
          headers: { cookie: as.cookie(), 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
    return { site, db: site.h.server.db, run, remote, url }
  }

  test('users made and invited there can sign in, and the log names no password or link', async () => {
    const { site, db, run, url } = await hosted()
    const made = await run(['users', 'new', 'ada@example.com', '--group', 'writer', '--password'])
    expect(made.code, made.err).toBe(0)
    const password = made.out.trim()
    await signIn(site.h.server, { username: 'ada@example.com', password })
    const given = await run(
      ['users', 'new', 'bo@example.com', '--group', 'writer', '--stdin'],
      'correct-horse-battery',
    )
    expect(given.code, given.err).toBe(0)
    await signIn(site.h.server, { username: 'bo@example.com', password: 'correct-horse-battery' })
    expect(
      (await run(['users', 'new', 'di@example.com', '--group', 'writer', '--stdin'], 'short')).code,
    ).toBe(ERROR_KINDS.refused.exitCode)

    const dry = await run(['users', 'invite', 'cy@example.com', '--group', 'writer', '--dry-run'])
    expect(dry.out).toContain('would invite')
    const invited = json<{ id: string; link: string }>(
      await run(['users', 'invite', 'cy@example.com', '--group', 'writer', '-o', 'json']),
    )
    const link = new URL(invited.link)
    expect(invited.link).toStartWith(url)
    expect((await new UserRepository(db).byKey(invited.id))?.email).toBe('cy@example.com')
    expect(reachable('https://cms.example/crombolo/login?x=1', url)).toBe(
      'https://cms.example/crombolo/login?x=1',
    )

    const text = await auditText(db)
    expect(text).not.toContain(password)
    for (const value of link.searchParams.values())
      if (value.length > 20 && value !== invited.id) expect(text).not.toContain(value)
    const actions = (await new AuditLog(db).query({}, { skip: 0, take: 500 })).items
    expect(
      actions.find((e) => e.action === 'Invite' && e.entityKey === invited.id)?.detail,
    ).toContain('through the token people')
  }, 180_000)

  test('what a group may do on a page and below, in place of what it may do elsewhere', async () => {
    const { site, db, run } = await hosted()
    const news = await createPage(site, 'News')
    const sport = await createPage(site, 'Sport', news)
    const golf = await createPage(site, 'Golf', sport)
    const show = async (page: string) =>
      json<PageAccess>(
        await run(['users', 'groups', 'access', 'show', 'writer', page, '-o', 'json']),
      )
    const set = async (page: string, permissions: string[], ...more: string[]) =>
      json<PageAccess>(
        await run([
          ...['users', 'groups', 'access', 'set', 'writer', page],
          ...permissions.flatMap((p) => ['--permission', p]),
          ...more,
          ...['-o', 'json'],
        ]),
      )
    const before = await show('/News')
    expect(before.rule).toBe('none')
    // An exception on a Library item, which the group port shows nobody, is not lost.
    const library = crypto.randomUUID()
    const groups = new UserGroupRepository(db)
    const writer = await groups.byAlias('writer')
    if (!writer) throw new Error('no writers')
    await groups.save({
      ...writer,
      granular: [{ key: library, permission: 'Umb.Element.Read', context: 'Element' }],
    })

    const read = ['pages:read', 'pages:update']
    expect(await set('/News', read, '--dry-run')).toMatchObject({ rule: 'own', changed: true })
    expect((await show('/News')).rule).toBe('none')
    expect(await set('/News', read)).toMatchObject({
      rule: 'own',
      permissions: read,
      was: before.permissions,
      changed: true,
      below: [],
    })
    expect((await set('/News', read)).changed).toBe(false)
    expect(await show(golf)).toMatchObject({
      rule: 'ancestor',
      permissions: read,
      setOn: { path: '/News' },
    })
    expect(await set(sport, ['none'])).toMatchObject({ permissions: [], was: read })
    expect(await set('/News', ['pages:read'])).toMatchObject({
      permissions: ['pages:read'],
      was: read,
      below: [{ path: '/News/Sport' }],
    })
    expect((await show(golf)).permissions).toEqual([])

    // The back office's own answer for someone in the group.
    const person = await signInAsGroup(site.h, 'writer', 'wren@example.com')
    const may = await person.json<{
      permissions: Array<{ nodeKey: string; permissions: string[] }>
    }>(`${V1}/user/current/permissions/document?id=${news}&id=${golf}`)
    expect(may.permissions.find((p) => p.nodeKey === news)?.permissions).toEqual([
      DocumentPermissions.Read,
    ])
    expect(may.permissions.find((p) => p.nodeKey === golf)?.permissions).toEqual([])

    const cleared = json<PageAccess>(
      await run(['users', 'groups', 'access', 'clear', 'writer', sport, '-o', 'json']),
    )
    expect(cleared).toMatchObject({ rule: 'ancestor', permissions: ['pages:read'], changed: true })
    const text = await run(['users', 'groups', 'access', 'clear', 'writer', sport])
    expect(text.out).toContain('Nothing was set on it')
    expect((await groups.byAlias('writer'))?.granular).toContainEqual(
      expect.objectContaining({ key: library, permission: 'Umb.Element.Read', context: 'Element' }),
    )
    for (const wrong of [['media:read'], ['none', 'pages:read'], ['pages:nope']])
      expect(
        (
          await run([
            ...['users', 'groups', 'access', 'set', 'writer', '/News'],
            ...wrong.flatMap((p) => ['--permission', p]),
          ])
        ).code,
        wrong.join(),
      ).toBe(ERROR_KINDS.refused.exitCode)
    expect((await run(['users', 'groups', 'access', 'show', 'writer', '/Nowhere'])).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    const saves = (await new AuditLog(db).query({ action: 'Save' }, { skip: 0, take: 50 })).items
    expect(saves.filter((e) => e.category === 'permission')).toHaveLength(4)
  }, 240_000)

  test('API clients looked after there; a removed one no longer signs in', async () => {
    const { site, db, run } = await hosted()
    const signs = async (id: string, secret: string) =>
      (
        await site.h.server.fetch(
          new Request(`${ORIGIN}${V1}/security/back-office/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              grant_type: 'client_credentials',
              client_id: id,
              client_secret: secret,
            }),
          }),
        )
      ).status
    const made = await run(['api-client', 'new', 'feed', '--group', 'editor'])
    expect(made.code, made.err).toBe(0)
    const first = made.out.trim()
    const id = `${PREFIX}feed`
    expect(await signs(id, first)).toBe(200)
    expect((await run(['api-client', 'list'])).out).toContain(`${id}  editor`)
    const unnamed = await run(['api-client', 'rotate'])
    expect(unnamed.code).toBe(ERROR_KINDS.usage.exitCode)
    const rotated = json<Client & { oldSecretUntil: string | null }>(
      await run(['api-client', 'rotate', '--client', 'feed', '--old-stops', 'day', '-o', 'json']),
    )
    expect(rotated.oldSecretUntil).not.toBeNull()
    expect(await signs(id, first)).toBe(200)
    expect(await signs(id, rotated.secret as string)).toBe(200)
    expect((await run(['api-client', 'remove', 'feed'])).out).toContain('disabled')
    expect(await signs(id, rotated.secret as string)).not.toBe(200)
    const text = await auditText(db)
    for (const secret of [first, rotated.secret as string]) expect(text).not.toContain(secret)
  }, 180_000)

  test('one the settings use is refused, and so is anyone without the rights', async () => {
    const { site, db, remote } = await hosted({ apiClient: SEEDED })
    const used = await remote(site.h, 'DELETE', `api-clients/${SEEDED.id}`, {})
    expect(used.status).toBe(403)
    expect(((await used.json()) as { title: string }).title).toContain("The site's settings use")

    const group = async (alias: string, sections: string[], owners: string[] = []) => {
      const made = await site.h.post(`${V1}/user-group`, {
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
      })
      expect(made.status, await made.clone().text()).toBe(201)
      for (const owner of owners) {
        const owned = await remote(site.h, 'PATCH', `user-groups/${alias}`, { addOwners: [owner] })
        expect(owned.status, await owned.clone().text()).toBe(200)
      }
    }
    const USERS = ['Umb.Section.Content', 'Umb.Section.Settings', 'Umb.Section.Users']
    await group('keepers', USERS)
    await remote(site.h, 'PATCH', 'user-groups/keepers', { addOwners: ['keepers'] })
    await group('developers', [...USERS, 'Crombolo.Section.Code'], ['keepers'])
    const keeper = await signInAsGroup(site.h, 'keepers', 'keeper@example.com')
    const writer = await signInAsGroup(site.h, 'writer', 'writer@example.com')
    const page = await createPage(site, 'News')
    const before = (await new UserRepository(db).all()).length
    const granular = JSON.stringify(
      (await new UserGroupRepository(db).byAlias('keepers'))?.granular,
    )

    const up = { email: 'up@example.com', groups: ['developers'] }
    const permissions = { page, permissions: ['pages:read'] }
    for (const [method, path, body] of [
      ['POST', 'users', { ...up, password: 'correct-horse-battery' }],
      ['POST', 'users', { ...up, invite: true }],
      ['POST', 'users', { ...up, groups: ['admin'], password: 'correct-horse-battery' }],
      ['POST', 'users', { ...up, groups: ['editor'], invite: true }],
      ['PUT', 'user-groups/keepers/access', permissions],
      ['PUT', 'user-groups/keepers/access', { ...permissions, dryRun: true }],
      ['DELETE', 'user-groups/keepers/access', { page }],
      ['GET', 'api-clients', undefined],
      ['POST', 'api-clients', { id: 'mine', groups: ['keepers'] }],
      ['POST', `api-clients/${SEEDED.id}/secret`, {}],
      ['DELETE', `api-clients/${SEEDED.id}`, {}],
    ] as const) {
      const answer = await remote(keeper, method, path, body)
      expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBe(403)
      // Without the Users section, not at all.
      expect((await remote(writer, method, path, body)).status, `${method} ${path}`).toBe(403)
    }
    expect((await new UserRepository(db).all()).length).toBe(before)
    expect(JSON.stringify((await new UserGroupRepository(db).byAlias('keepers'))?.granular)).toBe(
      granular,
    )
    const own = await remote(keeper, 'POST', 'users', {
      email: 'peer@example.com',
      groups: ['keepers'],
      password: 'correct-horse-battery',
    })
    expect(own.status, await own.clone().text()).toBe(201)
    expect(own.headers.get('cache-control')).toBe('no-store')
    expect(await own.text()).not.toContain('correct-horse-battery')
    await signIn(site.h.server, {
      username: 'peer@example.com',
      password: 'correct-horse-battery',
    })
  }, 180_000)
})
