/**
 * Story 479: users move in a file of their own, as 477's members do. Only `users import`
 * reads one; it adds unless told to update; a user group here keeps its rights; the user
 * running it is never changed; an import leaving no enabled administrator is refused; and a
 * user whose password, e-mail or disabled flag changed is signed out.
 *
 * Each site writes its file before the next boots: on Postgres the next harness resets the
 * database, so the file is the only thing that crosses.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChangeRepository,
  SUPER_USER_KEY,
  TransferRunRepository,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  createMembersFileRoutes,
  exportUsers,
  extractTarball,
  importUsers,
  isUsersRun,
  REMOTE_API_PATH,
  type RemoteSettings,
  readBundle,
  revertUsers,
  usersRuns,
} from '@crombolo/server'
import { loadBundle, openBundle, usersFilePeople } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, signInAsGroup, V1 } from './support/harness.ts'

const PASSPHRASE = 'a passphrase long enough to use'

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

const temp = (name: string) => {
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

async function site(config: Partial<CromboloConfig> = {}) {
  const h = await signedInServer({ config })
  open.push(h)
  const groupId = async (alias: string) =>
    (
      await h.json<{ items: { id: string; alias: string }[] }>(`${V1}/user-group?take=100`)
    ).items.find((g) => g.alias === alias)?.id as string
  const addUser = async (email: string, alias = 'editor') => {
    const made = await h.post(`${V1}/user`, {
      kind: 'Default',
      email,
      userName: email,
      name: email,
      userGroupIds: [{ id: await groupId(alias) }],
    })
    expect(made.status).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    await h.json(`${V1}/user/${key}/reset-password`, { method: 'POST' })
    return key
  }
  return { h, addUser, groupId }
}

const close = async (s: { h: Harness }) => {
  await s.h.db.close()
  open.length = 0
}

async function written(h: Harness, options: Partial<Parameters<typeof exportUsers>[2]> = {}) {
  const out = join(temp('out'), 'users.tgz')
  const result = await exportUsers(h.server.db, h.server.config, {
    out,
    passphrase: PASSPHRASE,
    ...options,
  })
  const dir = temp('unpacked')
  await extractTarball(out, dir)
  return { result, dir }
}

const opened = (dir: string) => {
  const loaded = loadBundle(dir)
  expect(loaded.problems).toEqual([])
  return { loaded, people: openBundle(loaded, PASSPHRASE).people }
}

const userKeys = async (h: Harness) =>
  (await new UserRepository(h.server.db).all())
    .filter((u) => u.kind === 'Default')
    .map((u) => u.key)
    .sort()

describe(`a users file (${dialectUnderTest}, story 479)`, () => {
  test('is sealed, holds users alone, carries passwords only when asked, narrows and hides', async () => {
    const { h, addUser } = await site()
    const ed = await addUser('ed@example.test')
    const { result, dir } = await written(h)
    expect(result).toMatchObject({ users: 2, passwords: false })
    const { loaded, people } = opened(dir)
    expect(loaded.set?.manifest.bundleType).toBe('users')
    expect(loaded.set?.manifest.people?.counts).toMatchObject({ members: 0, memberGroups: 0 })
    for (const path of new Bun.Glob('**/*').scanSync({ cwd: dir, onlyFiles: true }))
      expect(readFileSync(join(dir, path)).toString('latin1'), path).not.toContain('ed@example')
    expect(people?.users.every((u) => u.passwordHash === null)).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))).toMatchObject({
      private: true,
      crombolo: { bundleType: 'users' },
    })
    const withPasswords = opened((await written(h, { withPasswords: true })).dir).people
    expect(withPasswords?.users.find((u) => u.key === ed)?.passwordHash).toStartWith('$argon2')

    const editors = opened((await written(h, { groups: ['editor'] })).dir).people
    expect(editors?.userGroups.map((g) => g.alias)).toEqual(['editor'])
    expect(editors?.users.map((u) => u.key)).toEqual([ed])
    await expect(written(h, { groups: ['nobody'] })).rejects.toThrow('"nobody"')

    const hidden = opened((await written(h, { anonymise: true })).dir).people
    const stand = hidden?.users.find((u) => u.key === ed)
    expect(stand?.email).not.toContain('ed@example.test')
    expect(stand?.userName).not.toContain('ed@example.test')
    await expect(written(h, { anonymise: true, withPasswords: true })).rejects.toThrow(
      'no passwords',
    )
  }, 30_000)

  test('is applied only by users import: new users and groups arrive, a group here keeps its rights', async () => {
    const a = await site()
    const created = await a.h.post(`${V1}/user-group`, {
      name: 'Reviewers',
      alias: 'reviewers',
      sections: ['Umb.Section.Content'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    })
    expect(created.status).toBe(201)
    const rita = await a.addUser('rita@example.test', 'reviewers')
    // The file's editors may do everything in Settings; this site's editors may not.
    const editors = await new UserGroupRepository(a.h.server.db).byAlias('editor')
    await new UserGroupRepository(a.h.server.db).save({
      ...(editors as NonNullable<typeof editors>),
      sections: [...(editors?.sections ?? []), 'Umb.Section.Settings'],
    } as never)
    const { dir: file } = await written(a.h)
    await close(a)

    const b = await site()
    const config = b.h.server.config
    expect(() => readBundle(file, config.siteDir, PASSPHRASE, { expects: 'site' })).toThrow(
      'users import',
    )
    expect(() => readBundle(file, config.siteDir, PASSPHRASE, { expects: 'members' })).toThrow(
      'users import',
    )
    const checked = await importUsers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      dryRun: true,
    })
    expect(checked.runId).toBeUndefined()
    expect(await userKeys(b.h)).toEqual([SUPER_USER_KEY])

    const applied = await importUsers(b.h.server.db, config, { file, passphrase: PASSPHRASE })
    expect(applied.outstanding).toEqual([])
    expect(applied.counts.userGroups.create).toBe(1)
    expect(applied.counts.users).toMatchObject({ create: 1, left: 1 })
    expect(applied.withoutPassword).toBe(1)
    expect(await userKeys(b.h)).toContain(rita)
    const here = await new UserGroupRepository(b.h.server.db).byAlias('editor')
    expect(here?.sections).not.toContain('Umb.Section.Settings')

    // Its runs are its own.
    expect((await usersRuns(b.h.server.db)).items.map((r) => r.id)).toEqual([
      applied.runId as string,
    ])
    expect(await isUsersRun(b.h.server.db, applied.runId as string)).toBe(true)
    const siteRuns = await new TransferRunRepository(b.h.server.db).recent()
    expect(siteRuns.map((r) => r.id)).not.toContain(applied.runId as string)
    expect((await new ChangeRepository(b.h.server.db).list()).items.map((c) => c.id)).not.toContain(
      applied.runId as string,
    )

    const reverted = await revertUsers(b.h.server.db, config, applied.runId as string)
    expect(reverted.runId).toBeDefined()
    expect(await userKeys(b.h)).toEqual([SUPER_USER_KEY])
  }, 30_000)

  test('a clash is skipped, or taken only with --update', async () => {
    const a = await site()
    await a.addUser('ed@example.test')
    const { dir: file } = await written(a.h)
    await close(a)

    const b = await site()
    const config = b.h.server.config
    await b.addUser('ed@example.test')
    const clash = await importUsers(b.h.server.db, config, { file, passphrase: PASSPHRASE })
    expect(clash.outstanding.map((f) => f.code)).toEqual(['person-conflict'])
    const taking = await importUsers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      resolveAll: 'take-bundle',
    })
    expect(taking.outstanding.map((f) => f.code)).toEqual(['person-update-needed'])
    const skipped = await importUsers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      resolveAll: 'skip',
    })
    expect(skipped.outstanding).toEqual([])
    expect(skipped.counts.users).toMatchObject({ create: 0, skip: 1 })
  }, 30_000)

  test('--update changes a user and signs them out; without it they are left', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer', 'wren@example.test')
    const wren = (await new UserRepository(s.h.server.db).byUserName('wren@example.test'))
      ?.key as string
    const { dir: file } = await written(s.h)
    await s.h.server.db.q
      .updateTable('user_account')
      .set({ email: 'wren@changed.test' })
      .where('key', '=', wren)
      .execute()
    expect((await writer.call(`${V1}/user/current`)).status).toBe(200)

    const left = await importUsers(s.h.server.db, s.h.server.config, {
      file,
      passphrase: PASSPHRASE,
    })
    expect(left.counts.users.update).toBe(0)
    expect((await new UserRepository(s.h.server.db).byKey(wren))?.email).toBe('wren@changed.test')

    const updated = await importUsers(s.h.server.db, s.h.server.config, {
      file,
      passphrase: PASSPHRASE,
      update: true,
    })
    expect(updated.outstanding).toEqual([])
    expect((await new UserRepository(s.h.server.db).byKey(wren))?.email).toBe('wren@example.test')
    expect(updated.signedOut).toBe(1)
    expect((await writer.call(`${V1}/user/current`)).status).toBe(401)
  }, 30_000)

  test('carries handles, and a file with none, or one taken here, changes nobody’s (869)', async () => {
    const a = await site()
    const ann = await a.addUser('ann@example.test')
    const bea = await a.addUser('bea@example.test')
    const theirs = new UserRepository(a.h.server.db)
    await theirs.setHandle(ann, 'annlee')
    await theirs.setHandle(bea, 'queen')
    const { dir: file } = await written(a.h)
    expect(opened(file).people?.users.map((u) => u.handle)).toContain('annlee')
    const hidden = opened((await written(a.h, { anonymise: true })).dir).people
    expect(hidden?.users.some((u) => u.handle)).toBe(false)
    await a.h.server.db.exec('UPDATE user_account SET handle = NULL')
    const { dir: older } = await written(a.h)
    expect(opened(older).people?.users.some((u) => u.handle)).toBe(false)
    await close(a)

    const b = await site()
    const users = new UserRepository(b.h.server.db)
    const here = async (key: string) => (await users.byKey(key))?.handle
    const cat = await b.addUser('cat@example.test')
    await users.setHandle(cat, 'queen')
    const taken = async (from: string, update = false) =>
      (
        await importUsers(b.h.server.db, b.h.server.config, {
          file: from,
          passphrase: PASSPHRASE,
          update,
        })
      ).outstanding
    expect(await taken(file)).toEqual([])
    expect([await here(ann), await here(bea), await here(cat)]).toEqual(['annlee', 'bea', 'queen'])
    await users.setHandle(ann, 'anna')
    expect(await taken(older, true)).toEqual([])
    expect(await here(ann)).toBe('anna')
    await taken(file, true)
    expect([await here(ann), await here(bea)]).toEqual(['annlee', 'bea'])
  }, 60_000)

  test('never leaves the site without an administrator, and never changes the one running it', async () => {
    const a = await site()
    await new UserRepository(a.h.server.db).setApproved([SUPER_USER_KEY], false)
    const { dir: file } = await written(a.h)
    await close(a)

    const b = await site()
    const config = b.h.server.config
    const refused = await importUsers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      update: true,
    })
    expect(refused.runId).toBeUndefined()
    expect(refused.outstanding.map((f) => f.code)).toEqual(['no-administrator'])
    expect((await new UserRepository(b.h.server.db).byKey(SUPER_USER_KEY))?.isApproved).toBe(true)

    const asAdmin = await importUsers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      update: true,
      importer: SUPER_USER_KEY,
    })
    expect(asAdmin.outstanding).toEqual([])
    expect(asAdmin.findings.map((f) => f.code)).toContain('importer-kept')
    expect((await new UserRepository(b.h.server.db).byKey(SUPER_USER_KEY))?.isApproved).toBe(true)
  }, 30_000)

  test('refused where users or their groups are managed outside the site', async () => {
    const { h } = await site({ users: { managedBy: ['https://id.example.test'] } } as never)
    await expect(written(h)).rejects.toThrow('managed outside')
  }, 30_000)

  test('narrowing and anonymising are pure', () => {
    const shaped = usersFilePeople(
      {
        memberGroups: [{ key: 'm', name: 'M' }],
        members: [{ key: 'x' } as never],
        userGroups: [{ alias: 'editor' } as never, { alias: 'admin' } as never],
        users: [
          {
            key: 'abcdef12-3456-7890-abcd-ef1234567890',
            name: 'Ed',
            userName: 'ed',
            email: 'ed@example.test',
            languageIsoCode: null,
            disabled: false,
            passwordHash: '$argon2id$x',
            passwordConfig: null,
            groupAliases: ['editor', 'admin'],
          },
        ],
      },
      { groups: ['editor'], anonymise: true },
    )
    if ('problem' in shaped) throw new Error(shaped.problem)
    expect(shaped.people.members).toEqual([])
    expect(shaped.people.userGroups.map((g) => g.alias)).toEqual(['editor'])
    expect(shaped.people.users[0]).toMatchObject({
      email: 'user-abcdef123456@example.invalid',
      passwordHash: null,
      groupAliases: ['editor'],
    })
  })
})

describe(`a users file through the remote protocol (${dialectUnderTest}, story 479)`, () => {
  test('an administrator exports and imports; nobody else, and no CI token, imports', async () => {
    const { h, addUser } = await site({
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 3,
        access: 'all',
      } as RemoteSettings,
    })
    const api = (client: Harness, path: string, init: RequestInit = {}) =>
      client.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/users-file/${path}`, {
          ...init,
          headers: { cookie: client.cookie(), ...(init.headers as Record<string, string>) },
        }),
      )
    const discovery = (await (
      await h.server.fetch(new Request(`${ORIGIN}/.well-known/crombolo-remote`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('users-file')
    const ed = await addUser('ed@example.test')
    const exported = await api(h, 'export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passphrase: PASSPHRASE }),
    })
    expect(exported.status).toBe(200)
    const bytes = new Uint8Array(await exported.arrayBuffer())
    writeFileSync(join(temp('remote-users'), 'users.tgz'), bytes)

    expect((await h.del(`${V1}/user/${ed}`)).status).toBe(200)
    const send = (client: Harness) =>
      api(client, 'import', {
        method: 'POST',
        headers: {
          'content-type': 'application/gzip',
          'crombolo-passphrase': PASSPHRASE,
          'crombolo-options': JSON.stringify({}),
        },
        body: new Blob([bytes]),
      })
    const writer = await signInAsGroup(h, 'writer', 'wren@example.test')
    expect((await send(writer)).status).toBe(403)
    const notAdmin = await api(writer, 'export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passphrase: PASSPHRASE }),
    })
    expect(notAdmin.status).toBe(403)
    const imported = await send(h)
    expect(imported.status).toBe(200)
    const result = (await imported.json()) as { counts: { users: { create: number } } }
    expect(result.counts.users.create).toBe(1)
    expect(await userKeys(h)).toContain(ed)

    const routes = createMembersFileRoutes({
      db: h.server.db,
      config: h.server.config,
      problem: (status, body) => Response.json(body, { status }),
      may: () => true,
      levelRefusal: () => undefined,
      receive: async () => undefined,
      minPassphrase: 12,
    })
    const ci = (await routes.handle(
      new Request('http://x/users-file/import', { method: 'POST' }),
      new URL('http://x/users-file/import'),
      { id: 'ci', name: 'CI', isAdmin: true, ci: true } as never,
      'users-file/import',
    )) as Response
    expect(ci.status).toBe(403)
    expect(((await ci.json()) as { code: string }).code).toBe('person-required')
  }, 30_000)
})
