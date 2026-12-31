/**
 * Story 356 from the command line: `users update`, `users remove`, `users
 * sessions [end]`, and a group's start nodes and owners on `users groups
 * new|update`, in a site folder and on a hosted site with --profile. The `users`
 * commands act as the person signed in: a non-administrator is refused the
 * group commands, another person's sign-ins, and an administrator's account.
 * CI is refused on each route, and a site too old for them is told apart.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import {
  RemoteTrustRepository,
  SUPER_USER_KEY,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import {
  bootstrapDatabase,
  JWT_TOKEN_TYPE,
  REMOTE_API_PATH,
  signInId,
  TOKEN_EXCHANGE_GRANT,
} from '@crombolo/server'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { createPage, type TreeSite, treeSite, writeTreeSite } from './support/content-tree.ts'
import { contains, jpegWithExif } from './support/exif.ts'
import { ADMIN, BACKOFFICE, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { png } from './support/media-commands.ts'

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** A wide photo that says where it was taken. */
const photoOf = async () =>
  jpegWithExif(new Uint8Array(await new Bun.Image(await png(1200, 800)).jpeg().bytes()), {
    make: 'SecretCamera',
    latitude: 55.6761,
    longitude: 12.5683,
  })

type Run = { code: number | null; out: string; err: string }
const json = <T>(run: Run): T => {
  expect(run.code, run.err).toBe(0)
  return JSON.parse(run.out) as T
}

interface User {
  key: string
  name: string
  email: string
  userName: string
  groups: string[]
  changed?: string[]
}
interface SignIn {
  id: string
  kind: string
  device: string | null
  current: boolean
  user: { key: string }
}
interface StartAt {
  at: string
  path: string | null
}
interface Placed {
  key: string
  alias: string
  content: StartAt
  media: StartAt
  library: StartAt
  blueprints: StartAt
  sharedFields: boolean
  owners: string[]
}

describe('in a site folder', () => {
  let here: LocalSite
  const run = (args: string[], env: Record<string, string> = {}) => cli(here, args, env)
  const ok = (...args: string[]) => {
    const done = run(args)
    expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
    return done
  }

  beforeAll(async () => {
    here = localSite('users-cli')
    // A group with the Users section that is no administrator's, made before the server
    // starts so a person can be put in it.
    ok(
      'users',
      'groups',
      'new',
      'keepers',
      '--name',
      'Keepers',
      '--section',
      'users',
      '--section',
      'settings',
    )
    await (await bootstrapDatabase(here.config)).db.close()
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      await signInAsGroup(h, 'writer', 'writer@example.com')
      await signInAsGroup(h, 'admin', 'second@example.com')
      await signInAsGroup(h, 'keepers', 'keeper@example.com')
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('update: what changed is said, what is not named is kept, and "no change"', async () => {
    const done = json<User>(
      run([
        'users',
        'update',
        'writer@example.com',
        '--name',
        'Wren Writer',
        '--group',
        'editor',
        '-o',
        'json',
      ]),
    )
    expect(done).toMatchObject({
      name: 'Wren Writer',
      groups: ['writer', 'editor'],
      changed: ['name', 'groups'],
    })
    expect(ok('users', 'update', 'writer@example.com', '--remove-group', 'editor').out).toContain(
      'saved    Wren Writer <writer@example.com>: groups',
    )
    expect(ok('users', 'update', 'WRITER@example.com', '--name', 'Wren Writer').out).toContain(
      'no change',
    )
    const moved = json<User>(
      run(['users', 'update', 'writer@example.com', '--email', 'wren@example.com', '-o', 'json']),
    )
    expect(moved).toMatchObject({ email: 'wren@example.com', userName: 'wren@example.com' })
    expect(run(['users', 'update', 'wren@example.com', '--group', 'nope']).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    const audited = await withSiteDb(here, (db) =>
      db.query<{ action: string; entity_key: string | null; detail: string | null }>(
        "SELECT action, entity_key, detail FROM audit_entry WHERE category = 'user' AND action = 'Save'",
      ),
    )
    expect(audited).toHaveLength(3)
    expect(audited[0]).toMatchObject({ entity_key: done.key, detail: 'crombolo users update' })
  }, 120_000)

  test("update: a person's picture is kept as a plain square, and taken away (868)", async () => {
    const photo = join(here.dir, 'photo.jpg')
    writeFileSync(photo, await photoOf())
    writeFileSync(join(here.dir, 'notes.txt'), 'Not a picture')
    const update = ['users', 'update', 'wren@example.com']
    const avatar = () =>
      withSiteDb(here, async (db) => {
        const users = new UserRepository(db)
        const key = (await users.all()).find((u) => u.email === 'wren@example.com')?.key ?? ''
        return (await users.picture(key))?.avatar ?? null
      })
    expect(ok(...update, '--no-picture').out).toContain('no change')
    expect(json<User>(run([...update, '--picture', 'photo.jpg', '-o', 'json'])).changed).toEqual([
      'picture',
    ])
    const src = await avatar()
    expect(src).toMatch(/^\/media\/people\/[0-9a-f]{32}\.webp$/)

    const refused = run([...update, '--name', 'Nobody', '--picture', 'notes.txt'])
    expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(refused.err).toContain('The picture could not be read.')
    expect(run([...update, '--picture', 'gone.jpg']).code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run([...update, '--picture', 'photo.jpg', '--no-picture']).code).not.toBe(0)
    expect(await avatar()).toBe(src)
    expect(ok('users', 'show', 'wren@example.com').out).not.toContain('Nobody')

    expect(ok(...update, '--no-picture').out).toContain(': picture')
    expect(await avatar()).toBeNull()
  })

  test('a handle is taken by new, invite and update, and given by show and list (869)', () => {
    type Handled = { handle: string | null; changed?: string[] }
    const made = json<Handled>(
      run(['users', 'new', 'hana@example.com', '--group', 'writer', '--password', '-o', 'json']),
    )
    expect(made.handle).toBe('hana')
    const invited = run([
      ...['users', 'invite', 'hugo@example.com', '--group', 'writer'],
      ...['--handle', '@Hugo', '-o', 'json'],
    ])
    expect(json<Handled>(invited).handle).toBe('hugo')
    const update = ['users', 'update', 'hana@example.com']
    expect(json<Handled>(run([...update, '--handle', 'hanaito', '-o', 'json']))).toMatchObject({
      handle: 'hanaito',
      changed: ['handle'],
    })
    expect(ok(...update, '--handle', '@hanaito').out).toContain('no change')
    const taken = run([...update, '--name', 'Nobody', '--handle', 'hugo'])
    expect(taken.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(taken.err).toContain('Another user has that handle.')
    const refused = run([...update, '--name', 'Nobody', '--handle', 'hana2'])
    expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(refused.err).toContain('A handle is 2 to 30 letters, a to z.')
    const shown = ok('users', 'show', '@hanaito').out
    expect(shown).toContain('handle     @hanaito')
    expect(shown).not.toContain('Nobody')
    expect(ok('users', 'list', '--find', '@hanai').out).toContain('@hanaito')
  }, 120_000)

  test('remove: someone who never signed in; refused for one who has, the built-in and the last administrator', async () => {
    ok('users', 'invite', 'never@example.com', '--group', 'writer')
    expect(ok('users', 'remove', 'never@example.com').out).toContain('removed  never@example.com')
    expect(run(['users', 'remove', 'never@example.com']).code).toBe(ERROR_KINDS.not_found.exitCode)
    const signedIn = run(['users', 'remove', 'wren@example.com'])
    expect(signedIn.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(signedIn.err).toContain('has signed in before, so they can be disabled but not removed')
    expect(signedIn.err).toContain('crombolo users disable wren@example.com')
    const builtIn = run(['users', 'remove', ADMIN.username])
    expect(builtIn.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(builtIn.err).toContain("built-in administrator can't be removed")

    // With the built-in administrator out of the group, the second is the last one.
    const admin = await withSiteDb(here, async (db) => {
      const key = (await new UserGroupRepository(db).byAlias('admin'))?.key as string
      await new UserRepository(db).removeFromGroup(key, [SUPER_USER_KEY])
      return key
    })
    try {
      const last = run([
        'users',
        'update',
        'second@example.com',
        '--remove-group',
        'admin',
        '--group',
        'editor',
      ])
      expect(last.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(last.err).toContain('That would leave the site with no administrator.')
    } finally {
      await withSiteDb(here, (db) => new UserRepository(db).addToGroup(admin, [SUPER_USER_KEY]))
    }
  }, 120_000)

  test('sessions: listed and ended, with nobody signed in naming whose', () => {
    const nobody = run(['users', 'sessions'])
    expect(nobody.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(nobody.err).toContain('name whose sign-ins')
    const listed = json<{ items: SignIn[] }>(
      run(['users', 'sessions', 'wren@example.com', '-o', 'json']),
    )
    expect(listed.items.length).toBeGreaterThan(0)
    expect(listed.items[0]).toMatchObject({ kind: 'browser', current: false })
    const id = (listed.items[0] as SignIn).id
    expect(ok('users', 'sessions', 'wren@example.com').out).toContain(
      `${id.slice(0, 8)}  a browser`,
    )
    expect(ok('users', 'sessions', 'end', id.slice(0, 8)).out).toContain(
      "ended    Wren Writer's sign-in in a browser",
    )
    expect(
      json<{ items: SignIn[] }>(
        run(['users', 'sessions', 'wren@example.com', '-o', 'json']),
      ).items.map((s) => s.id),
    ).not.toContain(id)
    expect(run(['users', 'sessions', 'end', id.slice(0, 8)]).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
  }, 60_000)

  test('groups: start nodes and owners on new and update, --no-apply refused, --dry-run, a back-office group placed', async () => {
    const refused = run([
      'users',
      'groups',
      'new',
      'nope',
      '--name',
      'Nope',
      '--start-at',
      'root',
      '--no-apply',
    ])
    expect(refused.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(refused.err).toContain('need the change applied')
    const dry = ok(
      'users',
      'groups',
      'new',
      'bloggers',
      '--name',
      'Bloggers',
      '--start-at',
      'root',
      '--dry-run',
    )
    expect(dry.out).toContain('starts in content at all of it')
    expect(dry.out).toContain('Nothing was changed (--dry-run).')

    const made = json<{ applied: boolean; placed: Placed }>(
      run([
        'users',
        'groups',
        'new',
        'bloggers',
        '--name',
        'Bloggers',
        '--section',
        'site',
        '--start-at',
        'root',
        '--media-start-at',
        'none',
        '--owner',
        'editor',
        '-o',
        'json',
      ]),
    )
    expect(made).toMatchObject({
      applied: true,
      placed: {
        alias: 'bloggers',
        content: { at: 'root' },
        media: { at: 'none' },
        owners: ['editor'],
      },
    })
    // Owners set in the database, so the file does not name them.
    const groups = join(here.dir, 'schema', 'user-groups')
    const file = readdirSync(groups).find((name) => name.startsWith('bloggers.')) as string
    expect(readFileSync(join(groups, file), 'utf8')).not.toContain('owners')

    const preview = ok(
      'users',
      'groups',
      'update',
      'bloggers',
      '--name',
      'Blog',
      '--library-start-at',
      'root',
      '--dry-run',
    )
    expect(preview.out).toContain('named "Blog"')
    expect(preview.out).toContain('starts in the Library at all of it')
    expect(preview.out).toContain('Nothing was changed')
    const both = json<{ applied: boolean; placed: Placed }>(
      run([
        'users',
        'groups',
        'update',
        'bloggers',
        '--name',
        'Blog',
        '--library-start-at',
        'root',
        '--remove-owner',
        'editor',
        '-o',
        'json',
      ]),
    )
    expect(both).toMatchObject({ applied: true, placed: { library: { at: 'root' }, owners: [] } })
    expect(
      run(['users', 'groups', 'update', 'bloggers', '--media-start-at', 'root', '--no-apply']).code,
    ).toBe(ERROR_KINDS.usage.exitCode)
    expect(run(['users', 'groups', 'update', 'bloggers', '--start-at', '/Nowhere']).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )

    // Shared fields and blueprints are the environment's until the file names them.
    const shared = json<{ placed: Placed }>(
      run([
        ...['users', 'groups', 'update', 'bloggers', '--shared-fields'],
        ...['--blueprints-start-at', 'root', '-o', 'json'],
      ]),
    )
    expect(shared.placed).toMatchObject({ sharedFields: true, blueprints: { at: 'root' } })
    const source = join(groups, file)
    expect(readFileSync(source, 'utf8')).not.toContain('sharedFields')
    expect(
      run(['users', 'groups', 'update', 'bloggers', '--blueprints-start-at', '/Nowhere']).code,
    ).toBe(ERROR_KINDS.not_found.exitCode)
    expect(
      run(['users', 'groups', 'update', 'bloggers', '--no-shared-fields', '--no-apply']).code,
    ).toBe(ERROR_KINDS.usage.exitCode)
    const asShown = json<{ sharedFields: boolean; startsAt: Placed }>(
      run(['users', 'groups', 'show', 'bloggers', '-o', 'json']),
    )
    expect(asShown).toMatchObject({ sharedFields: true, startsAt: { blueprints: { at: 'root' } } })
    writeFileSync(
      source,
      readFileSync(source, 'utf8').replace(
        /\n\}\)\s*$/,
        "\n  sharedFields: true,\n  blueprints: 'all',\n})\n",
      ),
    )
    ok('types', 'sync')
    ok(
      ...['users', 'groups', 'update', 'bloggers', '--no-shared-fields'],
      ...['--blueprints-start-at', 'none'],
    )
    expect(readFileSync(source, 'utf8')).toContain('sharedFields: false')
    expect(readFileSync(source, 'utf8')).toContain("blueprints: 'none'")
    expect(ok('users', 'groups', 'show', 'bloggers').out).toContain(
      'leaves the fields every language shares',
    )

    // A group made in the back office: placed, though its file fields are refused.
    const writer = json<{ placed: Placed }>(
      run([
        'users',
        'groups',
        'update',
        'writer',
        '--media-start-at',
        'none',
        '--owner',
        'editor',
        '-o',
        'json',
      ]),
    )
    expect(writer.placed).toMatchObject({ media: { at: 'none' }, owners: ['editor'] })
    expect(ok('users', 'groups', 'update', 'writer', '--owner', 'editor').out).toContain(
      'already so',
    )
    expect(run(['users', 'groups', 'update', 'writer', '--name', 'Writers']).code).toBe(
      ERROR_KINDS.refused.exitCode,
    )
    const shown = ok('users', 'groups', 'show', 'writer').out
    expect(shown).toContain('media        none of it')
    expect(shown).toContain('owners       editor')
    expect(shown).toContain("kept with this environment's database")
    const audited = await withSiteDb(here, (db) =>
      db.query<{ entity_key: string | null }>(
        "SELECT entity_key FROM audit_entry WHERE category = 'permission' AND action = 'Save' AND entity_type = 'UserGroup'",
      ),
    )
    expect(audited.map((a) => a.entity_key)).toContain(writer.placed.key)
  }, 180_000)

  test('list narrowed by group, text and state, and show by e-mail, username or key (577)', () => {
    type Row = {
      id: string
      email: string
      userName: string
      kind: string
      state: string
      groups: string[]
    }
    const listed = (...args: string[]) =>
      json<{ items: Row[]; total: number }>(run(['users', 'list', ...args, '-o', 'json']))
    expect(listed('--group', 'keepers').items.map((u) => u.email)).toEqual(['keeper@example.com'])
    expect(listed('--find', 'keep').items.map((u) => u.email)).toContain('keeper@example.com')
    expect(listed('--find', 'nobody-has-this').total).toBe(0)
    const active = listed('--state', 'Active', '--state', 'Invited').items
    expect(active.length).toBeGreaterThan(0)
    expect(active.every((u) => u.state === 'Active' || u.state === 'Invited')).toBe(true)
    expect(run(['users', 'list', '--group', 'nobody']).code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run(['users', 'list', '--state', 'Sleeping']).code).toBe(ERROR_KINDS.usage.exitCode)

    const shown = json<Row>(run(['users', 'show', 'keeper@example.com', '-o', 'json']))
    expect(shown).toMatchObject({
      email: 'keeper@example.com',
      kind: 'Default',
      groups: ['keepers'],
    })
    expect(json<Row>(run(['users', 'show', shown.id, '-o', 'json'])).email).toBe(
      'keeper@example.com',
    )
    expect(ok('users', 'show', 'keeper@example.com').out).toContain('groups     keepers')
    const missing = run(['users', 'show', 'nobody@example.com'])
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
  }, 60_000)

  test('signed in: a non-administrator is refused the group commands, another’s sign-ins and an administrator’s account', async () => {
    const env = { CROMBOLO_CLI_ACCESS: 'sign-in' }
    await keepSignIn(here, await sessionFor(here, 'wren@example.com'))
    for (const args of [
      ['users', 'groups', 'update', 'writer', '--start-at', 'root'],
      ['users', 'groups', 'new', 'others', '--name', 'Others'],
      ['users', 'groups', 'remove', 'bloggers'],
    ]) {
      const refused = run(args, env)
      expect(refused.code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
      expect(refused.err).toContain('is for administrators')
    }
    const mine = json<{ items: SignIn[] }>(run(['users', 'sessions', '-o', 'json'], env))
    const current = mine.items.find((s) => s.current)
    expect(current).toMatchObject({ kind: 'terminal', device: 'crombolo in a test' })
    expect(ok('users', 'sessions').out).toContain('(this terminal)')
    const theirs = run(['users', 'sessions', 'keeper@example.com'], env)
    expect(theirs.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(theirs.err).toContain('Only an administrator can see or end someone else')
    const second = await withSiteDb(here, (db) =>
      db.query<{ session_id: string }>(
        "SELECT s.session_id FROM user_login_session s JOIN user_account u ON u.id = s.user_id WHERE u.email = 'second@example.com' AND s.logged_out_utc IS NULL",
      ),
    )
    const ending = run(
      ['users', 'sessions', 'end', signInId(second[0]?.session_id ?? '').slice(0, 8)],
      env,
    )
    expect(ending.code).toBe(ERROR_KINDS.refused.exitCode)

    const ended = ok('users', 'sessions', 'end', (current as SignIn).id)
    expect(ended.out).toContain('crombolo logout')
    expect(run(['users', 'sessions'], env).code).toBe(ERROR_KINDS.auth.exitCode)

    // Someone with the Users section who is no administrator: not an administrator's account.
    await keepSignIn(here, await sessionFor(here, 'keeper@example.com'))
    const disable = run(['users', 'disable', 'second@example.com'], env)
    expect(disable.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(disable.err).toContain("Only an administrator can change an administrator's account.")
    const listed = json<{ items: Array<{ email: string }> }>(
      run(['users', 'list', '-o', 'json'], env),
    )
    expect(listed.items.map((u) => u.email)).not.toContain('second@example.com')
    expect(listed.items.map((u) => u.email)).toContain('wren@example.com')
    expect(run(['users', 'remove', 'keeper@example.com'], env).err).toContain(
      "You can't remove yourself.",
    )
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    expect(run(['users', 'sessions', 'second@example.com'], env).code).toBe(0)
  }, 120_000)
})

describe('on a hosted site, with --profile', () => {
  let issuer = ''
  let oidc: ReturnType<typeof Bun.serve>
  let privateKey: CryptoKey
  beforeAll(async () => {
    const pair = await generateKeyPair('RS256')
    privateKey = pair.privateKey
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256', use: 'sig' }
    oidc = Bun.serve({
      port: 0,
      fetch(request) {
        const { pathname } = new URL(request.url)
        if (pathname === '/.well-known/openid-configuration')
          return Response.json({ issuer, jwks_uri: `${issuer}/jwks` })
        if (pathname === '/jwks') return Response.json({ keys: [jwk] })
        return new Response('Not Found', { status: 404 })
      },
    })
    issuer = `http://localhost:${oidc.port}`
  })
  afterAll(() => oidc.stop(true))

  async function hosted() {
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
          oidcIssuers: [issuer],
        },
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => site.h.server.fetch(request) })
    cleanup.push(async () => {
      await listening.stop(true)
      await site.close()
      rmSync(root, { recursive: true, force: true })
    })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'users-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const made = (await (
      await site.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'people' })
    ).json()) as { token: string }
    const run = async (args: string[]): Promise<Run> => {
      return commandBeside([...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: made.token,
        },
      })
    }
    return { site, run }
  }

  test('a user changed and removed, sign-ins listed and ended, and a group placed; file fields refused', async () => {
    const { site, run } = await hosted()
    const ok = async (...args: string[]) => {
      const done = await run(args)
      expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
      return done
    }
    await signInAsGroup(site.h, 'writer', 'writer@example.com')
    const changed = json<User>(
      await run([
        'users',
        'update',
        'writer@example.com',
        '--name',
        'Wren',
        '--group',
        'editor',
        '-o',
        'json',
      ]),
    )
    expect(changed).toMatchObject({
      name: 'Wren',
      groups: ['writer', 'editor'],
      changed: ['name', 'groups'],
    })
    expect((await ok('users', 'update', 'writer@example.com', '--name', 'Wren')).out).toContain(
      'no change',
    )
    const refused = await run(['users', 'remove', 'writer@example.com'])
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain('has signed in before')
    await site.h.post(`${V1}/user`, {
      kind: 'Default',
      email: 'never@example.com',
      userName: 'never@example.com',
      name: 'Never',
      userGroupIds: [
        { id: (await new UserGroupRepository(site.h.server.db).byAlias('writer'))?.key },
      ],
    })
    const gone = json<User>(await run(['users', 'remove', 'never@example.com', '-o', 'json']))
    expect(gone.email).toBe('never@example.com')

    const theirs = json<{ items: SignIn[] }>(
      await run(['users', 'sessions', 'writer@example.com', '-o', 'json']),
    )
    expect(theirs.items.length).toBeGreaterThan(0)
    const id = (theirs.items[0] as SignIn).id
    expect((await ok('users', 'sessions', 'end', id)).out).toContain('sign-in in a browser')
    const mine = json<{ items: SignIn[] }>(await run(['users', 'sessions', '-o', 'json']))
    expect(mine.items.every((s) => s.user.key === SUPER_USER_KEY)).toBe(true)

    const page = await createPage(site, 'Blog')
    const handled = json<User & { handle: string }>(
      await run(['users', 'update', 'writer@example.com', '--handle', 'wren', '-o', 'json']),
    )
    expect(handled).toMatchObject({ handle: 'wren', changed: ['handle'] })
    expect((await ok('users', 'show', '@wren')).out).toContain('handle     @wren')
    const placed = json<{ placed: Placed }>(
      await run([
        'users',
        'groups',
        'update',
        'writer',
        '--start-at',
        page,
        '--owner',
        'editor',
        '-o',
        'json',
      ]),
    )
    expect(placed.placed).toMatchObject({
      content: { at: 'node', path: '/Blog' },
      owners: ['editor'],
    })
    const dry = await ok('users', 'groups', 'update', 'writer', '--start-at', 'root', '--dry-run')
    expect(dry.out).toContain('Nothing was changed (--dry-run).')
    expect(
      (await new UserGroupRepository(site.h.server.db).byAlias('writer'))?.startNodes.document.key,
    ).toBe(page)
    const file = await run(['users', 'groups', 'update', 'writer', '--name', 'Writers'])
    expect(file.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(file.err).toContain('crombolo users groups export writer')

    const entries = await site.h.server.db.query<{
      action: string
      category: string
      entity_key: string | null
      detail: string | null
    }>(
      "SELECT action, category, entity_key, detail FROM audit_entry WHERE source = 'request' AND detail LIKE 'Through the remote protocol%'",
    )
    expect(entries.map((e) => `${e.category} ${e.action}`)).toEqual(
      expect.arrayContaining(['user Save', 'user Delete', 'user EndSession', 'permission Save']),
    )
    expect(entries.filter((e) => e.action === 'Save' && e.category === 'user')).toHaveLength(2)
    for (const entry of entries) {
      expect(entry.detail).toContain('through the token people')
      expect(JSON.stringify(entry)).not.toContain('example.com')
    }
  }, 180_000)

  test('someone there is mentioned by handle, in the text and with --mention (869)', async () => {
    const { site, run } = await hosted()
    await signInAsGroup(site.h, 'editor', 'kit@example.com')
    const page = await createPage(site, 'Blog')
    for (const said of [
      ['--text', 'Shorter, @kit?'],
      ['--text', 'Shorter?', '--mention', '@kit'],
    ]) {
      const posted = await run(['content', 'comment', page, ...said, '-o', 'json'])
      const { thread } = json<{ thread: { comments: Array<{ mentions: object[] }> } }>(posted)
      expect(thread.comments[0]?.mentions).toMatchObject([{ handle: 'kit' }])
    }
  }, 120_000)

  test("a person's picture set and taken away there (868)", async () => {
    const { site, run } = await hosted()
    await signInAsGroup(site.h, 'writer', 'writer@example.com')
    const photo = join(mkdtempSync(join(process.cwd(), 'output', 'users-photo-')), 'photo.jpg')
    cleanup.push(() => rmSync(dirname(photo), { recursive: true, force: true }))
    writeFileSync(photo, await photoOf())
    const update = async (...args: string[]) =>
      json<User>(await run(['users', 'update', 'writer@example.com', ...args, '-o', 'json']))
    const found = await update('--picture', photo, '--name', 'Wren')
    expect(found.changed).toEqual(['name', 'picture'])
    const users = new UserRepository(site.h.server.db)
    const src = (await users.picture(found.key))?.avatar as string
    expect(src).toStartWith('/media/people/')
    const kept = new Uint8Array(await (await site.h.call(src)).arrayBuffer())
    const { width, height, format } = await new Bun.Image(kept).metadata()
    expect([width, height, format]).toEqual([512, 512, 'webp'])
    expect(contains(kept, 'SecretCamera')).toBe(false)

    expect((await update('--no-picture')).changed).toEqual(['picture'])
    expect((await update('--no-picture')).changed).toEqual([])
    expect((await users.picture(found.key))?.avatar).toBeNull()
    const entries = await site.h.server.db.query<{ action: string }>(
      "SELECT action FROM audit_entry WHERE entity_type = 'User' AND action LIKE '%Avatar' ORDER BY id",
    )
    expect(entries.map((e) => e.action)).toEqual(['SetAvatar', 'RemoveAvatar'])
  }, 60_000)

  test('users listed and shown, narrowed and paged, with the same fields as here (577)', async () => {
    const { site, run } = await hosted()
    await signInAsGroup(site.h, 'writer', 'writer@example.com')
    type Row = {
      id: string
      email: string
      kind: string
      state: string
      groups: string[]
      failedLoginAttempts: number
    }
    const listed = json<{ items: Row[]; total: number }>(await run(['users', 'list', '-o', 'json']))
    const writer = listed.items.find((u) => u.email === 'writer@example.com')
    expect(writer).toMatchObject({ kind: 'Default', groups: ['writer'], failedLoginAttempts: 0 })
    const narrowed = json<{ items: Row[] }>(
      await run([
        'users',
        'list',
        '--group',
        'writer',
        '--find',
        'writer',
        '--state',
        'Active',
        '-o',
        'json',
      ]),
    )
    expect(narrowed.items.map((u) => u.email)).toEqual(['writer@example.com'])
    const paged = json<{ items: Row[]; total: number }>(
      await run(['users', 'list', '--limit', '1', '-o', 'json']),
    )
    expect([paged.items.length, paged.total]).toEqual([1, listed.total])
    const shown = json<Row>(await run(['users', 'show', 'writer@example.com', '-o', 'json']))
    expect(shown).toEqual(writer as Row)
    const unknown = await run(['users', 'list', '--group', 'nobody'])
    expect(unknown.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect((await run(['users', 'show', 'nobody@example.com'])).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )

    const API = `${ORIGIN}${REMOTE_API_PATH}/environments/production`
    const made = (await (
      await site.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'reads' })
    ).json()) as { token: string }
    const get = (path: string) =>
      site.h.server.fetch(
        new Request(`${API}/${path}`, { headers: { authorization: `Bearer ${made.token}` } }),
      )
    const one = await get('users?find=writer@example.com')
    expect(one.status).toBe(200)
    expect(((await one.json()) as { email: string }).email).toBe('writer@example.com')
    expect((await get('users?state=Sleeping')).status).toBe(400)
  }, 120_000)

  test('CI is refused on each route, as these act for a person', async () => {
    const { site } = await hosted()
    await new RemoteTrustRepository(site.h.server.db).create(
      {
        name: 'Deploys',
        issuer,
        repository: 'acme/site',
        refKind: 'branch',
        refValue: 'main',
        permissions: [RemotePermissions.Pull, RemotePermissions.Push],
      },
      'test',
    )
    const now = Math.floor(Date.now() / 1000)
    const identity = await new SignJWT({
      project_path: 'acme/site',
      ref: 'main',
      ref_type: 'branch',
      pipeline_id: '42',
      job_id: '7',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer(issuer)
      .setAudience(ORIGIN)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .setJti(randomUUID())
      .sign(privateKey)
    const API = `${ORIGIN}${REMOTE_API_PATH}`
    const exchanged = await site.h.server.fetch(
      new Request(`${API}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: TOKEN_EXCHANGE_GRANT,
          subject_token: identity,
          subject_token_type: JWT_TOKEN_TYPE,
        }),
      }),
    )
    expect(exchanged.status).toBe(200)
    const token = ((await exchanged.json()) as { access_token: string }).access_token
    const env = `${API}/environments/production`
    for (const [method, path] of [
      ['GET', 'users?find=admin@crombolo.local'],
      ['GET', 'users'],
      ['PATCH', `users/${SUPER_USER_KEY}`],
      ['DELETE', `users/${randomUUID()}`],
      ['GET', 'sign-ins'],
      ['DELETE', 'sign-ins/abcdefgh'],
      ['PATCH', 'user-groups/writer'],
      // Story 1255.
      ['GET', 'user-groups'],
      ['GET', 'user-groups/writer'],
      ['POST', 'user-groups'],
      ['DELETE', 'user-groups/writer'],
      ['POST', 'user-groups/writer/export'],
      // Story 166.
      ['POST', 'users'],
      ['GET', 'user-groups/writer/access?page=/Blog'],
      ['PUT', 'user-groups/writer/access'],
      ['DELETE', 'user-groups/writer/access'],
      ['GET', 'api-clients'],
      ['POST', 'api-clients'],
      ['DELETE', 'api-clients/feed'],
      ['POST', 'api-clients/feed/secret'],
    ] as const) {
      const answer = await site.h.server.fetch(
        new Request(`${env}/${path}`, {
          method,
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }),
        }),
      )
      expect(answer.status, `${method} ${path}`).toBe(403)
      expect(await answer.json()).toMatchObject({
        code: 'ci-cannot-change-people',
        title: 'Changing people needs a person',
      })
    }
  }, 120_000)

  test('a site from before these routes is told apart, and the command says it needs upgrading', async () => {
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request): Response =>
        new URL(request.url).pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Old site',
              api: `http://localhost:${old.port}${REMOTE_API_PATH}`,
              auth: {},
              capabilities: ['content-query', 'members'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : new Response('Not Found', { status: 404 }),
    })
    cleanup.push(() => old.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'users-old-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
    for (const args of [
      ['users', 'update', 'ada@example.com', '--name', 'Ada'],
      ['users', 'show', 'ada@example.com'],
      ['users', 'list'],
      ['users', 'sessions'],
      ['users', 'groups', 'update', 'writer', '--start-at', 'root'],
      ['users', 'invite', 'ada@example.com', '--group', 'writer'],
      ['api-client', 'list'],
    ]) {
      const { err, code } = await commandBeside([...args, '--profile', 'old'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: 'crombolo_pat_unused',
        },
      })
      expect(code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
      expect(err).toContain('This site needs a newer crombolo to look after its users')
    }
  }, 60_000)

  test('a site from before the list is told apart, and lists nothing (577), nor does what story 166 adds', async () => {
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request): Response =>
        new URL(request.url).pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Older site',
              api: `http://localhost:${old.port}${REMOTE_API_PATH}`,
              auth: {},
              capabilities: ['content-query', 'members', 'users'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : new Response('Not Found', { status: 404 }),
    })
    cleanup.push(() => old.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'users-older-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
    const person = ['ada@example.com', '--group', 'writer']
    for (const [args, words] of [
      [['users', 'list'], 'list its users'],
      [['users', 'new', ...person, '--password'], 'make a user'],
      [['users', 'invite', ...person], 'make a user'],
      [
        ['users', 'update', 'ada@example.com', '--name', 'Ada', '--no-picture'],
        "change a person's picture",
      ],
      [
        ['users', 'update', 'ada@example.com', '--name', 'Ada', '--handle', 'ada'],
        'give a person a handle',
      ],
      [['users', 'new', ...person, '--password', '--handle', 'ada'], 'give a person a handle'],
      [['users', 'groups', 'access', 'show', 'writer', '/Blog'], 'set what a group may do'],
      [
        ['users', 'groups', 'access', 'set', 'writer', '/Blog', '--permission', 'none'],
        'set what a group may do',
      ],
      [['users', 'groups', 'access', 'clear', 'writer', '/Blog'], 'set what a group may do'],
      [['api-client', 'list'], 'look after its API clients'],
      [['api-client', 'new', 'feed', '--group', 'writer'], 'look after its API clients'],
      [['api-client', 'rotate', '--client', 'feed'], 'look after its API clients'],
      [['api-client', 'remove', 'feed'], 'look after its API clients'],
    ] as const) {
      const { err, out, code } = await commandBeside([...args, '--profile', 'old'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: 'crombolo_pat_unused',
        },
      })
      expect(code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
      expect(err).toContain(`This site needs a newer crombolo to ${words}`)
      expect(out).toBe('')
    }
  }, 60_000)
})
