/**
 * Story 477: members move in a file of their own. A members file is sealed and holds member
 * groups and members alone; `members import` is the only way in, adds unless told to update,
 * never takes a password away, and its runs stay out of the site's runs and the Changes
 * dashboard, reverting as people always have.
 *
 * Each site writes its file before the next boots: on Postgres the next harness resets the
 * database, so the file is the only thing that crosses.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ChangeRepository,
  MediaAccessRepository,
  MemberRepository,
  TransferRunRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  createMembersFileRoutes,
  exportMembers,
  exportSite,
  extractTarball,
  importMembers,
  isMembersRun,
  membersRuns,
  REMOTE_API_PATH,
  type RemoteSettings,
  readBundle,
  revertMembers,
} from '@crombolo/server'
import { loadBundle, membersFilePeople, openBundle } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { typesSavedAt } from './support/types-meanwhile.ts'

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

const CLUB = `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const club = memberType({
  name: 'Club',
  properties: {
    nickname: { type: textstring, name: 'Nickname' },
    phone: { type: textstring, name: 'Phone', sensitive: true },
  },
})
`

/** A site with the Club member type unless told otherwise, and members made in it. */
async function site(
  options: { club?: boolean; config?: Partial<CromboloConfig> } = {},
): Promise<{ h: Harness; add: (name: string, groups?: string[]) => Promise<string> }> {
  const root = temp('site')
  mkdirSync(join(root, 'components'), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    ...(options.club !== false ? { 'schema/member-types/club.type.ts': CLUB } : {}),
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      ...options.config,
    },
  })
  open.push(h)
  const types = await h.json<{ items: Array<{ id: string; name: string }> }>(
    `${V1}/tree/member-type/root?take=100`,
  )
  const club = types.items.find((t) => t.name === 'Club')?.id
  const add = async (name: string, groups: string[] = []) => {
    const made = await h.post(`${V1}/member`, {
      memberType: { id: club },
      email: `${name}@example.test`,
      username: name,
      password: 'correct-horse-battery',
      isApproved: true,
      groups,
      values: [
        { alias: 'nickname', culture: null, segment: null, value: `${name} the bold` },
        { alias: 'phone', culture: null, segment: null, value: '555 0100' },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  return { h, add }
}

const groupNamed = async (h: Harness, name: string): Promise<string> => {
  const made = await h.post(`${V1}/member-group`, { name })
  expect(made.status).toBe(201)
  return made.headers.get('umb-generated-resource') as string
}

/** Writes this site's members file and unpacks it, as `members import` would read it. */
async function written(h: Harness, options: Partial<Parameters<typeof exportMembers>[2]> = {}) {
  const out = join(temp('out'), 'members.tgz')
  const result = await exportMembers(h.server.db, h.server.config, {
    out,
    passphrase: PASSPHRASE,
    ...options,
  })
  const dir = temp('unpacked')
  await extractTarball(out, dir)
  return { result, dir, out }
}

const opened = (dir: string) => {
  const loaded = loadBundle(dir)
  expect(loaded.problems).toEqual([])
  return { loaded, people: openBundle(loaded, PASSPHRASE).people }
}

const memberRows = async (h: Harness) =>
  (await new MemberRepository(h.server.db).filter({ skip: 0, take: 100 })).items

describe(`a members file (${dialectUnderTest}, story 477)`, () => {
  test('is sealed, holds members alone, and carries passwords only when asked', async () => {
    const { h, add } = await site()
    const gold = await groupNamed(h, 'Gold')
    await add('ada', [gold])
    await expect(
      exportMembers(h.server.db, h.server.config, {
        out: join(temp('o'), 'm.tgz'),
        passphrase: '',
      }),
    ).rejects.toThrow('passphrase')

    const { result, dir } = await written(h)
    expect(result).toMatchObject({ members: 1, memberGroups: 1, passwords: false })
    const { loaded, people } = opened(dir)
    expect(loaded.set?.manifest.bundleType).toBe('members')
    expect(loaded.set?.nodes).toEqual([])
    expect(loaded.set?.manifest.people?.counts).toEqual({
      memberGroups: 1,
      members: 1,
      userGroups: 0,
      users: 0,
    })
    for (const path of new Bun.Glob('**/*').scanSync({ cwd: dir, onlyFiles: true }))
      expect(readFileSync(join(dir, path)).toString('latin1'), path).not.toContain('ada@example')
    expect(people?.members[0]).toMatchObject({ email: 'ada@example.test', passwordHash: null })
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))).toMatchObject({
      private: true,
      crombolo: { bundleType: 'members' },
    })

    const withPasswords = opened((await written(h, { withPasswords: true })).dir).people
    expect(withPasswords?.members[0]?.passwordHash).toStartWith('$argon2')
  })

  test('goes in though a type is saved while it does (story 1069)', async () => {
    const a = await site()
    await a.add('ada')
    const { dir: file } = await written(a.h)
    const b = await site()
    const { db, config, schema } = b.h.server
    const started = [TransferRunRepository.prototype, 'start'] as const
    const { answer, meanwhile } = await typesSavedAt(db, schema.nodeState, started, () =>
      importMembers(db, config, { file, passphrase: PASSPHRASE }),
    )
    expect(answer.runId).toBeDefined()
    expect(meanwhile).toBe(false)
    expect(await new MemberRepository(db).byUsername('ada')).toBeDefined()
  })

  test('a group renamed by one keeps what its access opens; a name taken here is left (story 850)', async () => {
    const { h } = await site()
    const gold = await groupNamed(h, 'Gold')
    const staff = await groupNamed(h, 'Staff')
    expect((await h.put(`${V1}/member-group/${gold}`, { name: 'Premium' })).status).toBe(200)
    expect((await h.put(`${V1}/member-group/${staff}`, { name: 'Drivers' })).status).toBe(200)
    const { dir: file } = await written(h)
    for (const [key, name] of [
      [gold, 'Gold'],
      [staff, 'Staff'],
    ])
      expect((await h.put(`${V1}/member-group/${key}`, { name })).status).toBe(200)
    await groupNamed(h, 'drivers')
    const made = await h.post(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Private' }],
    })
    const folder = made.headers.get('umb-generated-resource') as string
    const access = new MediaAccessRepository(h.server.db)
    const group = (name: string) => ({ name, read: true, write: false })
    await access.save({
      nodeKey: folder,
      publicRead: false,
      groups: [group('Gold'), group('Staff')],
      newRead: null,
      newWrite: null,
      memberTypes: [],
      memberMaxBytes: null,
    })
    const done = await importMembers(h.server.db, h.server.config, {
      file,
      passphrase: PASSPHRASE,
      update: true,
    })
    expect(JSON.stringify(done)).toContain('another here is called \\"Drivers\\"')
    expect((await access.byNodeKey(folder))?.groups.map((g) => g.name)).toEqual([
      'Premium',
      'Staff',
    ])
  })

  test('--group carries those groups alone; --anonymise hides who they are', async () => {
    const { h, add } = await site()
    const gold = await groupNamed(h, 'Gold')
    const silver = await groupNamed(h, 'Silver')
    // No stand-in, which is hexadecimal, can hold this name by chance.
    const ada = await add('morwen', [gold, silver])
    await add('grace', [silver])

    const narrowed = opened((await written(h, { groups: ['gold'] })).dir).people
    expect(narrowed?.memberGroups.map((g) => g.name)).toEqual(['Gold'])
    expect(narrowed?.members.map((m) => m.key)).toEqual([ada])
    expect(narrowed?.members[0]?.groupKeys).toEqual([gold])
    await expect(written(h, { groups: ['Bronze'] })).rejects.toThrow('"Bronze"')

    await expect(written(h, { anonymise: true, withPasswords: true })).rejects.toThrow(
      'no passwords',
    )
    const hidden = opened((await written(h, { anonymise: true })).dir).people
    const first = hidden?.members.find((m) => m.key === ada)
    expect(first?.email).not.toContain('morwen')
    expect(first?.username).not.toContain('morwen')
    expect(first?.name).not.toContain('morwen')
    expect(first?.values.map((v) => v.property)).toEqual(['nickname'])
    expect(first?.externalLogins).toBeUndefined()
    // The same member is the same stand-in each time.
    const again = opened((await written(h, { anonymise: true })).dir).people
    expect(again?.members.find((m) => m.key === ada)?.email).toBe(first?.email as string)
  })

  test('is applied only by members import, adding unless told to update', async () => {
    const a = await site()
    const gold = await groupNamed(a.h, 'Gold')
    const ada = await a.add('ada', [gold])
    const { dir: file } = await written(a.h, { withPasswords: true })
    const site_ = join(temp('site-file'), 'site.tgz')
    await exportSite(a.h.server.db, a.h.server.config, { out: site_ })
    const siteDir = temp('site-unpacked')
    await extractTarball(site_, siteDir)
    await a.h.db.close()
    open.length = 0

    const b = await site()
    const config = b.h.server.config
    // Nothing else reads it, and it reads nothing else.
    expect(() => readBundle(file, config.siteDir, PASSPHRASE, { expects: 'site' })).toThrow(
      'members import',
    )
    expect(() => readBundle(file, config.siteDir, PASSPHRASE)).toThrow('members import')
    await expect(
      importMembers(b.h.server.db, config, { file: siteDir, passphrase: PASSPHRASE }),
    ).rejects.toThrow('is a site package')

    const checked = await importMembers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      dryRun: true,
    })
    expect(checked.runId).toBeUndefined()
    expect(checked.counts.members).toMatchObject({ create: 1, left: 0 })
    expect(await memberRows(b.h)).toEqual([])

    const applied = await importMembers(b.h.server.db, config, { file, passphrase: PASSPHRASE })
    expect(applied.outstanding).toEqual([])
    expect(applied.runId).toBeDefined()
    expect(applied.withoutPassword).toBe(0)
    const here = await new MemberRepository(b.h.server.db).byKey(ada)
    expect(here?.email).toBe('ada@example.test')
    expect(await new MemberRepository(b.h.server.db).groupKeys(ada)).toEqual([gold])

    // Again, it changes nothing: Ada is here already, and left as she is.
    await b.h.put(`${V1}/member/${ada}`, {
      email: 'ada@changed.test',
      username: 'ada',
      isApproved: true,
      isLockedOut: false,
      isTwoFactorEnabled: false,
      groups: [gold],
      values: [],
      variants: [{ culture: null, segment: null, name: 'ada' }],
    })
    const again = await importMembers(b.h.server.db, config, { file, passphrase: PASSPHRASE })
    expect(again.counts.members).toMatchObject({ create: 0, update: 0, left: 1 })
    expect((await new MemberRepository(b.h.server.db).byKey(ada))?.email).toBe('ada@changed.test')
    // With --update she takes the file's details.
    const updated = await importMembers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      update: true,
    })
    expect(updated.counts.members).toMatchObject({ update: 1 })
    expect((await new MemberRepository(b.h.server.db).byKey(ada))?.email).toBe('ada@example.test')

    // Its runs are its own: not the site's, and not a change.
    const runs = await membersRuns(b.h.server.db)
    expect(runs.items.map((r) => r.id)).toContain(applied.runId as string)
    expect(await isMembersRun(b.h.server.db, applied.runId as string)).toBe(true)
    const siteRuns = await new TransferRunRepository(b.h.server.db).recent()
    expect(siteRuns.map((r) => r.id)).not.toContain(applied.runId as string)
    const changes = await new ChangeRepository(b.h.server.db).list()
    expect(changes.items.map((c) => c.id)).not.toContain(applied.runId as string)
    expect(await new ChangeRepository(b.h.server.db).byId(applied.runId as string)).toBeUndefined()
  }, 30_000)

  test('a clash is answered by skipping, or by taking the file only with --update', async () => {
    const a = await site()
    await a.add('ada')
    const { dir: file } = await written(a.h)
    await a.h.db.close()
    open.length = 0

    const b = await site()
    const config = b.h.server.config
    const local = await b.add('ada')
    const clash = await importMembers(b.h.server.db, config, { file, passphrase: PASSPHRASE })
    expect(clash.runId).toBeUndefined()
    expect(clash.outstanding.map((f) => f.code)).toEqual(['person-conflict'])

    const taking = await importMembers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      resolveAll: 'take-bundle',
    })
    expect(taking.outstanding.map((f) => f.code)).toEqual(['person-update-needed'])

    const skipped = await importMembers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      resolveAll: 'skip',
    })
    expect(skipped.outstanding).toEqual([])
    expect(skipped.counts.members).toMatchObject({ create: 0, skip: 1 })
    expect((await memberRows(b.h)).map((m) => m.key)).toEqual([local])
  }, 30_000)

  test('a file without a password never takes one away, whatever its form', async () => {
    const a = await site()
    const ada = await a.add('ada')
    const { dir: file } = await written(a.h)
    await a.h.db.close()
    open.length = 0

    const b = await site()
    const config = b.h.server.config
    expect(
      (await importMembers(b.h.server.db, config, { file, passphrase: PASSPHRASE })).runId,
    ).toBeDefined()
    // Ada here, on a password from elsewhere not yet re-hashed to this site's form.
    const umbraco = 'AQAAAAEAACcQAAAAEJ4mZ1Xn1h0eXl2Zx1r0Zx1r0Zx1r0Zx1r0Zx1r0Zx1r0Zx1r0Q=='
    await b.h.server.db.q.updateTable('member').set({ password: umbraco }).execute()
    await importMembers(b.h.server.db, config, { file, passphrase: PASSPHRASE, update: true })
    expect((await new MemberRepository(b.h.server.db).byKey(ada))?.passwordHash).toBe(umbraco)
  }, 30_000)

  test('a member type this site lacks refuses the whole file', async () => {
    const a = await site()
    await a.add('ada')
    const { dir: file } = await written(a.h)
    await a.h.db.close()
    open.length = 0

    const b = await site({ club: false })
    const result = await importMembers(b.h.server.db, b.h.server.config, {
      file,
      passphrase: PASSPHRASE,
    })
    expect(result.runId).toBeUndefined()
    expect(result.outstanding.map((f) => f.code)).toEqual(['missing-member-type'])
    expect(await memberRows(b.h)).toEqual([])
  }, 30_000)

  test('a revert removes what the import made, and only members revert undoes one', async () => {
    const a = await site()
    const gold = await groupNamed(a.h, 'Gold')
    await a.add('ada', [gold])
    await a.add('grace')
    const { dir: file } = await written(a.h)
    await a.h.db.close()
    open.length = 0

    const b = await site()
    const config = b.h.server.config
    const kept = await b.add('linus')
    const applied = await importMembers(b.h.server.db, config, {
      file,
      passphrase: PASSPHRASE,
      sendReset: false,
    })
    expect(applied.withoutPassword).toBe(2)
    expect((await memberRows(b.h)).length).toBe(3)

    const reverted = await revertMembers(b.h.server.db, config, applied.runId as string)
    expect(reverted.runId).toBeDefined()
    expect((await memberRows(b.h)).map((m) => m.key)).toEqual([kept])
    const runs = await membersRuns(b.h.server.db)
    expect(runs.items.map((r) => r.direction)).toEqual(['revert', 'import'])
    expect(await isMembersRun(b.h.server.db, reverted.runId as string)).toBe(true)
  }, 30_000)

  test('refused where another site holds the members, and --send-reset is no dry run', async () => {
    const elsewhere = await site({
      config: {
        liveSite: {
          address: 'https://members.example.test',
          client: { id: 'members', secret: 'a secret long enough to be one' },
        } as CromboloConfig['liveSite'],
      },
    })
    await expect(
      exportMembers(elsewhere.h.server.db, elsewhere.h.server.config, {
        out: join(temp('o'), 'm.tgz'),
        passphrase: PASSPHRASE,
      }),
    ).rejects.toThrow('https://members.example.test')
    await expect(
      importMembers(elsewhere.h.server.db, elsewhere.h.server.config, {
        file: temp('nothing'),
        passphrase: PASSPHRASE,
        sendReset: true,
        dryRun: true,
      }),
    ).rejects.toThrow('https://members.example.test')
  }, 30_000)

  test('--send-reset e-mails a link to each new member without a password', async () => {
    const a = await site()
    await a.add('ada')
    await a.add('grace')
    const { dir: file } = await written(a.h)
    await a.h.db.close()
    open.length = 0

    const plain = await site()
    await expect(
      importMembers(plain.h.server.db, plain.h.server.config, {
        file,
        passphrase: PASSPHRASE,
        sendReset: true,
      }),
    ).rejects.toThrow('resetPasswordPage')
    await plain.h.db.close()
    open.length = 0

    const b = await site({
      config: { members: { resetPasswordPage: '/set-password' } as CromboloConfig['members'] },
    })
    const sent = await importMembers(b.h.server.db, b.h.server.config, {
      file,
      passphrase: PASSPHRASE,
      sendReset: true,
      email: () => ({ provider: 'log' }) as never,
    })
    expect(sent.withoutPassword).toBe(2)
    expect(sent.resets).toEqual({ sent: 2, provider: 0, failed: 0 })
  }, 30_000)

  test('narrowing and anonymising are pure', () => {
    const people = {
      memberGroups: [{ key: 'g1', name: 'Gold' }],
      members: [
        {
          key: 'abcdef12-3456-7890-abcd-ef1234567890',
          name: 'Ada',
          memberTypeAlias: 'club',
          email: 'ada@example.test',
          username: 'ada',
          isApproved: true,
          isLockedOut: false,
          passwordHash: '$argon2id$x',
          passwordConfig: null,
          groupKeys: ['g1'],
          values: [
            { property: 'phone', culture: null, segment: null, editor: '', value: '1' },
            { property: 'nickname', culture: null, segment: null, editor: '', value: 'A' },
          ],
          externalLogins: [{ provider: 'google', subject: 's' }],
        },
      ],
      userGroups: [{ key: 'u', alias: 'x' } as never],
      users: [{ key: 'u1' } as never],
    }
    const shaped = membersFilePeople(people, {
      anonymise: { sensitive: new Map([['club', new Set(['phone'])]]) },
    })
    if ('problem' in shaped) throw new Error(shaped.problem)
    expect(shaped.people.users).toEqual([])
    expect(shaped.people.userGroups).toEqual([])
    expect(shaped.people.members[0]).toMatchObject({
      email: 'member-abcdef123456@example.invalid',
      passwordHash: null,
      values: [{ property: 'nickname' }],
    })
    expect(shaped.people.members[0]?.externalLogins).toBeUndefined()
  })
})

describe(`a members file through the remote protocol (${dialectUnderTest}, story 477)`, () => {
  /** A site whose remote is on at this level, and its API as the admin signed in. */
  async function hosted(access: RemoteSettings['access']) {
    const made = await site({
      config: {
        remote: {
          enabled: true,
          environment: 'production',
          protected: true,
          approvals: false,
          maxUploadBytes: 1024 ** 3,
          access,
        } as RemoteSettings,
      },
    })
    const api = (path: string, init: RequestInit = {}) =>
      made.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/members-file/${path}`, {
          ...init,
          headers: { cookie: made.h.cookie(), ...(init.headers as Record<string, string>) },
        }),
      )
    return { ...made, api }
  }

  test('exported, imported, listed and reverted by a person with the grants', async () => {
    const { h, add, api } = await hosted('all')
    const discovery = (await (
      await h.server.fetch(new Request(`${ORIGIN}/.well-known/crombolo-remote`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('members-file')
    const ada = await add('ada')

    expect((await api('export', { method: 'POST', body: '{}' })).status).toBe(400)
    const exported = await api('export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passphrase: PASSPHRASE }),
    })
    expect(exported.status).toBe(200)
    const bytes = new Uint8Array(await exported.arrayBuffer())
    const dir = temp('remote-members')
    writeFileSync(join(dir, 'members.tgz'), bytes)
    const unpacked = temp('remote-unpacked')
    await extractTarball(join(dir, 'members.tgz'), unpacked)
    expect(opened(unpacked).people?.members.map((m) => m.key)).toEqual([ada])

    // Ada gone from here, the file brings her back.
    expect((await h.del(`${V1}/member/${ada}`)).status).toBe(200)
    const imported = await api('import', {
      method: 'POST',
      headers: {
        'content-type': 'application/gzip',
        'crombolo-passphrase': PASSPHRASE,
        'crombolo-options': JSON.stringify({}),
      },
      body: new Blob([bytes]),
    })
    expect(imported.status).toBe(200)
    const result = (await imported.json()) as {
      runId: string
      counts: { members: { create: number } }
    }
    expect(result.counts.members.create).toBe(1)
    const listed = (await (await api('runs')).json()) as { items: Array<{ id: string }> }
    expect(listed.items.map((r) => r.id)).toEqual([result.runId])
    const reverted = await api(`runs/${result.runId}/revert`, { method: 'POST' })
    expect(reverted.status).toBe(200)
    expect(await memberRows(h)).toEqual([])
  }, 30_000)

  test('import needs remote access at all, the grant, and a person', async () => {
    const { h, api } = await hosted('content')
    const refused = await api('import', {
      method: 'POST',
      headers: { 'crombolo-passphrase': PASSPHRASE },
      body: new Blob([new Uint8Array([1])]),
    })
    expect(refused.status).toBe(403)

    const routes = createMembersFileRoutes({
      db: h.server.db,
      config: h.server.config,
      problem: (status, body) => Response.json(body, { status }),
      may: (principal, verb) =>
        verb === 'Crombolo.Remote.ImportMembers' && (principal as { id: string }).id !== 'no',
      levelRefusal: () => undefined,
      receive: async () => undefined,
      minPassphrase: 12,
    })
    const ask = (principal: object) =>
      routes.handle(
        new Request('http://x/members-file/import', { method: 'POST' }),
        new URL('http://x/members-file/import'),
        principal as never,
        'members-file/import',
      )
    expect((await ask({ id: 'no', name: 'No' }))?.status).toBe(403)
    const ci = (await ask({ id: 'ci', name: 'CI', ci: true })) as Response
    expect(ci.status).toBe(403)
    expect(((await ci.json()) as { code: string }).code).toBe('person-required')
  }, 30_000)
})
