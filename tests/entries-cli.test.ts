/**
 * Story 743: `crombolo entries add` keeps an entry as `site().entries.store` does, in a site
 * folder and on a hosted site, as the person signed in, its refusals the same.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, FormEntryRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { ADMIN, BACKOFFICE, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')

const APPLICATION = `import {
  checkboxList, email, formType, numeric, textstring, trueFalse, upload,
} from '@crombolo/crombolo/schema'

export const jobApplication = formType({
  name: 'Job application',
  maxEntries: 2,
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    email: { type: email, name: 'Email', mandatory: true },
    years: { type: numeric, name: 'Years', min: 1 },
    days: { type: checkboxList, name: 'Days', choices: ['Monday', 'Tuesday', 'Friday'] },
    news: { type: trueFalse, name: 'News' },
    cv: { type: upload, name: 'CV', accept: ['.txt'] },
  },
})
`
const TRADER = `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const trader = memberType({
  name: 'Trader',
  properties: { tradingName: { type: textstring, name: 'Trading name' } },
})
`

interface Added {
  where: string
  entry: {
    id: string
    form: { key: string; alias: string }
    state: string
    culture: string | null
    values: Record<string, unknown>
  }
  ignored: string[]
}

describe('crombolo entries add (story 743)', () => {
  let here: LocalSite
  const run = (...args: string[]) =>
    cli(here, ['entries', 'add', ...args], { CROMBOLO_CLI_ACCESS: 'sign-in' })
  const added = (...args: string[]) => {
    const done = run(...args, '-o', 'json')
    expect(done.code, done.err).toBe(0)
    return JSON.parse(done.out) as Added
  }
  const mediaFiles = () =>
    existsSync(here.config.mediaDir)
      ? readdirSync(here.config.mediaDir, { recursive: true }).filter((f) =>
          /cv\.txt$/.test(`${f}`),
        )
      : []

  beforeAll(async () => {
    here = localSite('entries-cli')
    writeFiles(here.dir, {
      'components/content-types/jobApplication.type.ts': APPLICATION,
      'schema/member-types/trader.type.ts': TRADER,
      'cv.txt': 'Notes on the engine',
    })
    const h = await serveSite(here)
    try {
      const made = await h.post(`${V1}/user-group`, {
        name: 'reader',
        alias: 'reader',
        sections: ['Umb.Section.Content'],
        languages: [],
        hasAccessToAllLanguages: true,
        documentRootAccess: true,
        documentStartNode: null,
        mediaRootAccess: true,
        mediaStartNode: null,
        elementRootAccess: false,
        elementStartNode: null,
        fallbackPermissions: ['Crombolo.FormEntry.Read'],
        permissions: [],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      await signInAsGroup(h, 'reader', 'reader@example.com')
    } finally {
      await h.db.close()
    }
  }, 120_000)
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('nobody signed in, and someone who may only read them, add none', async () => {
    expect(run('jobApplication', 'name=Ada').code).toBe(ERROR_KINDS.auth.exitCode)
    await keepSignIn(here, await sessionFor(here, 'reader@example.com'))
    const refused = run('jobApplication', 'name=Ada', 'email=ada@example.test')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain('You may not add form entries here')
  }, 60_000)

  test('converted and checked by the type, a file and several choices included, and audited', async () => {
    await keepSignIn(here, await sessionFor(here, ADMIN.username))
    const { entry, ignored } = added(
      ...['jobApplication', 'name=Ada', 'email=ada@example.test', 'years=12', 'news=true'],
      ...['days=Monday', 'days=Friday', 'fax=1', '--file', `cv=${join(here.dir, 'cv.txt')}`],
      ...['--language', 'en-us'],
    )
    expect(entry).toMatchObject({
      form: { alias: 'jobApplication' },
      state: 'submitted',
      culture: 'en-US',
      values: {
        name: 'Ada',
        email: 'ada@example.test',
        years: 12,
        news: true,
        days: ['Monday', 'Friday'],
        cv: expect.stringMatching(/^\/media\/.+\/cv\.txt$/),
      },
    })
    expect(ignored).toEqual(['fax'])
    expect(mediaFiles()).toHaveLength(1)
    await withSiteDb(here, async (db) => {
      expect(await new FormEntryRepository(db).byId(entry.id)).toMatchObject({
        formAlias: 'jobApplication',
        pageKey: null,
      })
      const log = await new AuditLog(db).query({ entityKey: entry.id }, { skip: 0, take: 10 })
      expect(log.items.map((item) => item.action)).toEqual(['Added form entry'])
      expect(JSON.stringify(log.items)).not.toContain('ada@example.test')
    })
  }, 60_000)

  test('a type that is not a form’s, with its fields and a name', () => {
    const args = ['trader', 'email=ada@example.test', 'name=Ada', 'tradingName=Analytical']
    const trade = ['--fields', 'name, email', '--name', 'Trade sign-up']
    const { entry, ignored } = added(...args, ...trade)
    expect(entry.form.alias).toBe('Trade sign-up')
    expect(entry.values).toEqual({ name: 'Ada', email: 'ada@example.test' })
    expect(ignored).toEqual(['tradingName'])
    const said = run(...args, ...trade)
    expect(said.code, said.err).toBe(0)
    expect(said.out).toContain('Trade sign-up  submitted')
    expect(said.out).toContain('left out: tradingName')
  }, 60_000)

  test('each refusal says what is wrong, by its own exit code', () => {
    for (const [args, kind, ...says] of [
      [['jobApplication', 'name'], 'usage', '"name" is not field=value.'],
      [['jobApplication', '--file', 'cv'], 'usage', '"cv" is not field=path.'],
      [['jobApplication', '--file', 'cv=nowhere.txt'], 'io', 'nowhere.txt could not be read'],
      [['nothing', 'name=Ada'], 'not_found', 'There is no type "nothing".'],
      [['jobApplication', '--language', 'fr-FR'], 'usage', 'This site has no language "fr-FR".'],
      [['trader', 'email=a@example.test'], 'usage', '"Trader" is not a form\'s type'],
      [
        ['trader', 'password=x', '--fields', 'password', '--name', 'T'],
        'usage',
        'A password is never kept in an entry',
      ],
      [
        ['jobApplication', 'email=ada', 'years=0'],
        'refused',
        'name: Name is required',
        'email: Email must be an email address',
        'years: Years cannot be less than 1',
      ],
    ] as Array<[string[], keyof typeof ERROR_KINDS, ...string[]]>) {
      const refused = run(...args)
      expect(refused.code, `${args.join(' ')}: ${refused.err}`).toBe(ERROR_KINDS[kind].exitCode)
      for (const said of says) expect(refused.err).toContain(said)
    }
    const errors = run('jobApplication', 'name=Ada', 'email=ada', '-o', 'json')
    expect(errors.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(errors.err + errors.out).toContain('"field":"email"')
    expect(mediaFiles()).toHaveLength(1)
  }, 120_000)

  test('a type is full at its most entries', () => {
    const args = ['jobApplication', 'name=Bo', 'email=bo@example.test']
    expect(run(...args).code).toBe(0)
    const full = run(...args)
    expect(full.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(full.err).toContain('This form is no longer accepting entries.')
  }, 60_000)
})

describe('crombolo entries add --profile (story 743)', () => {
  test('keeps it on the hosted site, and a site from before it says it needs upgrading', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'entries-hosted-'))
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/jobApplication.type.ts': APPLICATION,
      'cv.txt': 'Notes',
    })
    const h = await signedInServer({
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        mediaDir: join(root, 'media'),
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          access: 'content',
        },
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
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
              capabilities: ['form-entries'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : new Response('Not Found', { status: 404 }),
    })
    try {
      const profiles = join(root, 'profiles')
      writeFileSync(
        profiles,
        `[prod]\nurl = "http://localhost:${listening.port}"\n\n[old]\nurl = "http://localhost:${old.port}"\n`,
      )
      const { token } = (await (
        await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'ci' })
      ).json()) as { token: string }
      // Spawned, not run synchronously: the server answering it is in this process.
      const run = async (profile: string, ...args: string[]) => {
        const proc = Bun.spawn(
          ['bun', BIN, 'entries', 'add', ...args, '--profile', profile, '-o', 'json'],
          {
            cwd: root,
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
            env: {
              ...(process.env as Record<string, string>),
              CROMBOLO_PROFILES_FILE: profiles,
              CROMBOLO_TOKEN: token,
            },
          },
        )
        const [out, err, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        return { code, out, err }
      }
      const ada = ['jobApplication', 'name=Ada', 'email=ada@example.test']
      const made = await run('prod', ...ada, '--file', 'cv=cv.txt')
      expect(made.code, made.err).toBe(0)
      const { entry } = JSON.parse(made.out) as Added
      const kept = await new FormEntryRepository(h.server.db).byId(entry.id)
      expect(kept?.values.find((v) => v.fieldAlias === 'cv')?.values).toEqual([
        entry.values.cv as string,
      ])
      const wrong = await run('prod', 'jobApplication', 'name=Ada', 'email=ada')
      expect(wrong.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(wrong.err + wrong.out).toContain('Email must be an email address')

      const upgrade = await run('old', ...ada)
      expect(upgrade.code).toBe(ERROR_KINDS.refused.exitCode)
      expect(upgrade.err + upgrade.out).toContain(
        'This site needs a newer crombolo to add an entry',
      )
    } finally {
      old.stop(true)
      await listening.stop(true)
      await h.db.close()
      rmSync(root, { recursive: true, force: true })
    }
  }, 120_000)
})
