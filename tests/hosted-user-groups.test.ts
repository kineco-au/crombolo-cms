/**
 * Story 1255: a hosted site's user groups listed, shown, made, changed, exported and removed
 * from the command line, with nothing left half done where a step is refused. Taken only from
 * an administrator signed in as themselves.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UserGroupRepository, UserRepository } from '@crombolo/data'
import { type CromboloConfig, REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { createPage, type TreeSite, treeSite, writeTreeSite } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'

const CLIENT = { id: 'crombolo-back-office-pipeline', secret: 'a-pipeline-secret-1' }

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

type Run = { code: number | null; out: string; err: string }

interface Shown {
  alias: string
  name: string
  description?: string
  icon?: string
  sections: string[]
  permissions: string[]
  languages: string[] | 'all'
  source: string
  users: number | null
  startsAt: Record<string, { at: string; path: string | null }>
  sharedFields: boolean
  owners: string[]
}

async function hosted(config: Partial<CromboloConfig> = {}) {
  const root = writeTreeSite()
  writeFiles(root, {
    'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true })
`,
  })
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
        access: 'content',
      },
      ...config,
    },
  })
  const listening = Bun.serve({ port: 0, fetch: (request) => site.h.server.fetch(request) })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'hosted-groups-'))
  cleanup.push(async () => {
    await listening.stop(true)
    await site.close()
    rmSync(root, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  const { token } = (await (
    await site.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'groups' })
  ).json()) as { token: string }
  const run = (...args: string[]): Promise<Run> =>
    commandBeside(['users', 'groups', ...args, '--profile', 'prod'], {
      cwd: dir,
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
        CROMBOLO_TOKEN: token,
      },
    })
  const ok = async (...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}: ${done.err}`).toBe(0)
    return done.out
  }
  const refused = async (kind: keyof typeof ERROR_KINDS, ...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(ERROR_KINDS[kind].exitCode)
    return done.err
  }
  const show = async (alias: string) => JSON.parse(await ok('show', alias, '-o', 'json')) as Shown
  const file = (alias: string) => join(root, 'schema', 'user-groups', `${alias}.ts`)
  const db = site.h.server.db
  return {
    site,
    dir,
    db,
    run,
    ok,
    refused,
    show,
    file,
    text: (alias: string) => (existsSync(file(alias)) ? readFileSync(file(alias), 'utf8') : null),
    settings: () => readFileSync(join(root, 'schema', 'schema.ts'), 'utf8'),
    record: (alias: string) => new UserGroupRepository(db).byAlias(alias),
  }
}

/** The remote's answer to `who`, by their back-office session. */
const asked = (who: Harness, method: string, path: string, body: unknown = {}) =>
  who.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: who.cookie() },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
    }),
  )

const WRITES = [
  ['POST', 'user-groups', { alias: 'mine', name: 'Mine', sections: ['users'], permissions: [] }],
  ['PATCH', 'user-groups/writer', { name: 'Mine' }],
  ['DELETE', 'user-groups/writer', {}],
  ['POST', 'user-groups/writer/export', {}],
] as const

describe(`a hosted site's user groups from the command line (${dialectUnderTest}, story 1255)`, () => {
  test('a group is made with every part of it, read back, changed and removed', async () => {
    const s = await hosted()
    const blog = await createPage(s.site, 'Blog')
    const made = JSON.parse(
      await s.ok(
        ...['new', 'reviewers', '--name', 'Reviewers', '--description', 'They review'],
        ...['--icon', 'icon-eye', '--section', 'site', '--permission', 'pages:read'],
        ...['--language', 'en-US', '--start-at', blog, '--owner', 'editor', '-o', 'json'],
      ),
    )
    expect(made).toMatchObject({ type: 'reviewers', changed: true, applied: true })
    expect(made.placed).toMatchObject({ content: { path: '/Blog' }, owners: ['editor'] })
    expect(s.text('reviewers')).toContain("name: 'Reviewers'")
    expect(readdirSync(s.dir)).toEqual(['profiles'])

    const listed = JSON.parse(await s.ok('list', '-o', 'json')) as { items: Shown[] }
    expect(listed.items).toContainEqual({
      alias: 'reviewers',
      name: 'Reviewers',
      source: 'site',
      users: 0,
    } as Shown)
    expect(listed.items.find((g) => g.alias === 'writer')?.source).toBe('back office')

    const shown = await s.show('reviewers')
    expect(shown).toMatchObject({
      name: 'Reviewers',
      description: 'They review',
      icon: 'icon-eye',
      languages: ['en-US'],
      source: 'site',
      users: 0,
      owners: ['editor'],
    })
    expect(shown.permissions).toHaveLength(1)
    expect(shown.startsAt.content).toMatchObject({ at: 'node', path: '/Blog' })

    const out = await s.ok(
      ...['update', 'reviewers', '--name', 'Readers', '--description', '', '--icon', 'icon-book'],
      ...['--section', 'media', '--permission', 'pages:publish'],
      ...['--remove-permission', 'pages:read', '--all-languages', '--no-shared-fields'],
      ...['--start-at', 'root', '--remove-owner', 'editor'],
    )
    expect(out).toContain('named "Readers"')
    expect(out).toContain('may open media')
    const after = await s.show('reviewers')
    expect(after).toMatchObject({
      name: 'Readers',
      icon: 'icon-book',
      languages: 'all',
      sharedFields: false,
      owners: [],
    })
    expect(after.description).toBeUndefined()
    expect(after.sections).toHaveLength(2)
    expect(after.permissions).toHaveLength(1)
    expect(after.permissions).not.toEqual(shown.permissions)
    expect(after.startsAt.content?.at).toBe('root')
    // A sync finds nothing left to do: the file and the database say the same.
    expect((await s.record('reviewers'))?.name).toBe('Readers')

    expect(await s.ok('update', 'reviewers', '--name', 'Readers')).toContain('already so')

    expect(await s.ok('remove', 'reviewers')).toContain('is removed')
    expect(s.text('reviewers')).toBeNull()
    expect(await s.record('reviewers')).toBeUndefined()
    expect(await s.refused('not_found', 'show', 'reviewers')).toContain('no user group "reviewers"')

    const entries = await s.db.query<{ action: string; entity_name: string; detail: string }>(
      "SELECT action, entity_name, detail FROM audit_entry WHERE entity_type = 'UserGroup' AND source = 'request' AND detail LIKE 'Through the remote protocol%' ORDER BY id",
    )
    expect(entries.map((e) => [e.action, e.entity_name])).toEqual([
      ['Create', 'Reviewers'],
      ['Save', 'Readers'],
      ['Delete', 'Readers'],
    ])
    for (const entry of entries) expect(entry.detail).toContain('through the token groups')
  }, 180_000)

  test('a group of the back office is refused until it is exported, and its people move when it goes', async () => {
    const s = await hosted()
    await signInAsGroup(s.site.h, 'writer', 'wren@example.com')
    for (const args of [
      ['update', 'writer', '--name', 'Writers'],
      ['remove', 'writer'],
    ]) {
      const { err, code } = await s.run(...args)
      expect(code).toBe(ERROR_KINDS.refused.exitCode)
      expect(err).toContain('was made in the back office')
      expect(err).toContain('crombolo users groups export writer')
    }
    // What the database keeps is still changed without a file.
    await s.ok('update', 'writer', '--no-shared-fields')
    expect(s.text('writer')).toBeNull()

    const before = await s.record('writer')
    expect(await s.ok('export', 'writer', '--dry-run')).toContain('Nothing was changed (--dry-run)')
    expect(s.text('writer')).toBeNull()
    expect(await s.ok('export', 'writer')).toContain("one of the site's own")
    expect(s.text('writer')).not.toBeNull()
    // The starter groups hold a verb that allows nothing, which no file may name.
    expect(await s.record('writer')).toEqual({
      ...(before as NonNullable<typeof before>),
      permissions: before?.permissions.filter((verb) => verb !== ':') as string[],
    })
    for (const starter of ['editor', 'translator']) await s.ok('export', starter, '--dry-run')
    expect(await s.refused('conflict', 'export', 'writer')).toContain('already one of')

    expect(await s.refused('refused', 'remove', 'writer')).toContain('has 1 user')
    expect(await s.refused('not_found', 'remove', 'writer', '--move-users-to', 'nobody')).toContain(
      'nobody',
    )
    expect(await s.refused('refused', 'remove', 'writer', '--move-users-to', 'writer')).toContain(
      'another group',
    )
    expect(await s.ok('remove', 'writer', '--move-users-to', 'editor', '--dry-run')).toContain(
      'Nothing was changed (--dry-run)',
    )
    expect(s.text('writer')).not.toBeNull()
    expect(await s.record('writer')).toBeDefined()

    expect(await s.ok('remove', 'writer', '--move-users-to', 'editor')).toContain(
      'moving to editor',
    )
    expect(await s.record('writer')).toBeUndefined()
    const editor = await s.record('editor')
    const wren = (await new UserRepository(s.db).all()).find((u) => u.email === 'wren@example.com')
    expect(wren?.groupKeys).toEqual([editor?.key as string])
  }, 180_000)

  test('a refused step, and a dry run, leave the group, its file and the version as they were', async () => {
    const s = await hosted()
    await s.ok('new', 'reviewers', '--name', 'Reviewers', '--section', 'site')
    const [text, settings, record] = [
      s.text('reviewers'),
      s.settings(),
      await s.record('reviewers'),
    ]
    const same = async (why: string) => {
      expect(s.text('reviewers'), why).toBe(text)
      expect(s.settings(), why).toBe(settings)
      expect(await s.record('reviewers'), why).toEqual(record as NonNullable<typeof record>)
    }
    const cases: Array<[keyof typeof ERROR_KINDS, string, string[]]> = [
      ['not_found', 'Nowhere', ['--name', 'Other', '--start-at', '/Nowhere']],
      ['not_found', 'nobody', ['--name', 'Other', '--owner', 'nobody']],
      ['refused', 'xx-XX', ['--language', 'xx-XX']],
      ['refused', 'has no permission', ['--name', 'Other', '--remove-permission', 'pages:publish']],
      ['refused', 'form-entries:sensitive', ['--permission', 'form-entries:manage']],
      ['usage', '--no-apply', ['--name', 'Other', '--no-apply']],
      ['usage', 'Nothing to change', []],
    ]
    for (const [kind, words, args] of cases) {
      expect(await s.refused(kind, 'update', 'reviewers', ...args), args.join(' ')).toContain(words)
      await same(args.join(' '))
    }
    expect(
      await s.ok(...['update', 'reviewers', '--name', 'Other', '--start-at', 'root', '--dry-run']),
    ).toContain('Nothing was changed (--dry-run)')
    await same('a dry run')

    for (const [kind, words, args] of [
      ['not_found', 'Nowhere', ['--start-at', '/Nowhere']],
      ['not_found', 'nobody', ['--owner', 'nobody']],
      ['refused', 'xx-XX', ['--language', 'xx-XX']],
    ] as const) {
      expect(
        await s.refused(kind, 'new', 'others', '--name', 'Others', '--section', 'site', ...args),
      ).toContain(words)
      expect(s.text('others'), args.join(' ')).toBeNull()
      expect(await s.record('others'), args.join(' ')).toBeUndefined()
    }
    await s.ok('new', 'others', '--name', 'Others', '--dry-run')
    expect(s.text('others')).toBeNull()
    expect(await s.record('others')).toBeUndefined()
    expect(await s.refused('conflict', 'new', 'reviewers', '--name', 'R')).toContain('already has')
    expect(await s.refused('conflict', 'new', 'writer', '--name', 'W')).toContain('back office')
    for (const args of [
      ['new', 'admin', '--name', 'A'],
      ['update', 'admin', '--name', 'A'],
      ['remove', 'admin', '--move-users-to', 'editor'],
      ['export', 'admin'],
    ])
      expect(await s.refused('refused', ...args), args[0]).toContain('administrators group')
    await same('the others')
  }, 240_000)

  test('two people changing one group at once both have their change', async () => {
    const s = await hosted()
    await s.ok('new', 'reviewers', '--name', 'Reviewers', '--section', 'site')
    const admin = s.site.h
    const answers = await Promise.all([
      asked(admin, 'PATCH', 'user-groups/reviewers', { addSections: ['media'] }),
      asked(admin, 'PATCH', 'user-groups/reviewers', { name: 'Readers', content: 'root' }),
      asked(admin, 'PATCH', 'user-groups/reviewers', { addSections: ['library'] }),
    ])
    for (const answer of answers) expect(answer.status, await answer.clone().text()).toBe(200)
    const shown = await s.show('reviewers')
    expect(shown.name).toBe('Readers')
    expect(shown.sections).toHaveLength(3)
    expect(shown.startsAt.content?.at).toBe('root')
    const record = await s.record('reviewers')
    expect(record?.name).toBe('Readers')
    expect(record?.sections).toHaveLength(3)
  }, 120_000)

  test('only an administrator signed in as themselves changes one', async () => {
    const s = await hosted({ apiClient: CLIENT })
    const made = await s.site.h.post(`${V1}/user-group`, {
      name: 'Keepers',
      alias: 'keepers',
      sections: ['Umb.Section.Content', 'Umb.Section.Settings', 'Umb.Section.Users'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Crombolo.Remote.Pull', 'Crombolo.Remote.Push'],
      permissions: [],
    })
    expect(made.status).toBe(201)
    const keeper = await signInAsGroup(s.site.h, 'keepers')
    expect((await asked(keeper, 'GET', 'user-groups')).status).toBe(200)

    const granted = await s.site.h.server.fetch(
      new Request(`${ORIGIN}${V1}/security/back-office/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: CLIENT.id,
          client_secret: CLIENT.secret,
        }).toString(),
      }),
    )
    const { access_token } = (await granted.json()) as { access_token: string }
    for (const [method, path, body] of WRITES) {
      const answers = [
        await asked(keeper, method, path, body),
        await s.site.h.server.fetch(
          new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
            method,
            headers: {
              authorization: `Bearer ${access_token}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify(body),
          }),
        ),
      ]
      for (const answer of answers) {
        expect(answer.status, `${method} ${path}`).toBe(403)
        expect(((await answer.json()) as { code: string }).code, `${method} ${path}`).toBe(
          'groups-need-administrator',
        )
      }
    }
    const writer = await signInAsGroup(s.site.h, 'writer')
    expect((await asked(writer, 'GET', 'user-groups')).status).toBe(403)
    expect((await s.record('writer'))?.name).not.toBe('Mine')
    expect(await s.record('mine')).toBeUndefined()
  }, 120_000)

  test('a site whose groups are defined elsewhere, or whose files are its own code, refuses', async () => {
    const steps = [
      ['new', 'others', '--name', 'Others'],
      ['export', 'writer'],
    ]
    const elsewhere = await hosted({
      apiClient: CLIENT,
      groups: { managedBy: [CLIENT.id], managedAt: 'https://people.example.test/{alias}' },
    })
    for (const args of steps)
      expect(await elsewhere.refused('refused', ...args), args[0]).toContain('defined outside it')
    // One site at a time: on Postgres each has the one test database.
    const coded = await hosted({ schemaWritable: false })
    for (const args of steps) {
      expect(await coded.refused('refused', ...args), args[0]).toContain(
        "User groups can't be changed here, as this site's code sets them. Change them in schema/user-groups/ then restart the server.",
      )
      expect(coded.text(args[1] as string)).toBeNull()
    }
    expect(await coded.record('others')).toBeUndefined()
    expect(await coded.ok('list')).toContain('writer')
  }, 120_000)

  test('an older site is told apart, and what works there goes on', async () => {
    const s = await hosted()
    const real = s.site.h.server
    const older = Bun.serve({
      port: 0,
      async fetch(request) {
        const answer = await real.fetch(request)
        if (new URL(request.url).pathname !== '/.well-known/crombolo-remote') return answer
        const said = (await answer.json()) as { capabilities: string[] }
        return Response.json({
          ...said,
          capabilities: said.capabilities.filter((c) => c !== 'user-group-edits'),
        })
      },
    })
    cleanup.push(() => older.stop(true))
    writeFileSync(join(s.dir, 'profiles'), `[prod]\nurl = "http://localhost:${older.port}"\n`)
    for (const args of [
      ['new', 'others', '--name', 'Others'],
      ['update', 'writer', '--name', 'Writers'],
      ['remove', 'writer'],
      ['export', 'writer'],
    ]) {
      const err = await s.refused('refused', ...args)
      expect(err, args[0]).toContain(
        'needs a newer crombolo to change user groups from the command line.',
      )
      expect(err).not.toContain('deploy')
    }
    for (const args of [['list'], ['show', 'writer']])
      expect(await s.refused('refused', ...args)).toContain('needs a newer crombolo')
    await s.ok('update', 'writer', '--start-at', 'root')
  }, 120_000)
})
