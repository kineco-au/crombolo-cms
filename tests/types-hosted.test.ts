/**
 * Story 374: a hosted site's schema and a checkout's `schema/` compared from
 * the command line. `types check --against` lists where they differ. Types are
 * code (stories 520 and 527), so the type commands' `--to` is refused: a type
 * reaches a hosted site only with a deploy.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileKeychain, saveSignIn } from '@crombolo/server/remote-credentials'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { laterVersion, schemaDiff } from '../packages/cli/src/support/hosted-schema.ts'
import { ROOT } from '../scripts/packages.ts'
import { ADMIN, BACKOFFICE, bootServer, type Harness, signIn } from './support/harness.ts'
import { SCHEMA_TS, schemaTs, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const SECRET = 'a-test-secret-key-that-is-long-enough-to-use'
const ARTICLE = 'components/media-types/article.type.ts'

describe('comparing two schemas', () => {
  test('lists each file only here, only there or different; the version is not a difference', () => {
    const here = new Map([
      ['schema.ts', schemaTs('1.2.0')],
      ['webhooks/a.ts', 'a'],
      ['webhooks/b.ts', 'b'],
    ])
    const there = new Map([
      ['schema.ts', schemaTs('1.5.0')],
      ['webhooks/b.ts', 'b2'],
      ['webhooks/c.ts', 'c'],
    ])
    expect(schemaDiff(here, there)).toEqual([
      { path: 'webhooks/a.ts', change: 'only-here' },
      { path: 'webhooks/b.ts', change: 'differs' },
      { path: 'webhooks/c.ts', change: 'only-there' },
    ])
  })

  test('a later version is later part by part, not by its text', () => {
    expect(laterVersion('1.10.0', '1.9.0')).toBe(true)
    expect(laterVersion('2', '1.9')).toBe(true)
    expect(laterVersion('1.1.0', '1.1')).toBe(false)
    expect(laterVersion('1.0.9', '1.1.0')).toBe(false)
  })
})

describe('a hosted site and the files, together (story 374)', () => {
  let local: string
  let hosted: string
  let server: Awaited<ReturnType<typeof bootServer>>
  let listening: ReturnType<typeof Bun.serve>
  let admin: Harness
  let token: string

  /** Spawned, not spawnSync: the hosted site answering it runs in this process. */
  const cli = async (...args: string[]) => {
    const proc = Bun.spawn(['bun', BIN, ...args], {
      cwd: local,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...(process.env as Record<string, string>),
        CROMBOLO_DB: 'sqlite',
        CROMBOLO_SQLITE_FILE: join(local, 'site.sqlite'),
        CROMBOLO_MEDIA_DIR: join(local, 'media'),
        CROMBOLO_COMPONENTS_DIR: join(local, 'components'),
        CROMBOLO_SCHEMA_DIR: join(local, 'schema'),
        CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
        CROMBOLO_SECRET_KEY: SECRET,
        CROMBOLO_LOG_TO_CONSOLE: 'false',
        CROMBOLO_PROFILES_FILE: join(local, 'profiles'),
        // Signed in to the hosted site as a person at a checkout is, not by
        // CROMBOLO_TOKEN, which would name this folder's site too.
        CROMBOLO_CREDENTIALS: 'file',
        CROMBOLO_CREDENTIALS_FILE: join(local, 'credentials'),
      },
    })
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ])
    return { code, out: out + err }
  }
  const ok = async (...args: string[]) => {
    const run = await cli(...args)
    expect(run.code, run.out).toBe(0)
    return run
  }

  beforeAll(async () => {
    const schema = {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/contentPage.type.ts':
        "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const contentPage = pageType({ name: 'Page', allowAtRoot: true })\n",
    }
    local = mkdtempSync(join(process.cwd(), 'output', 'types-hosted-here-'))
    hosted = mkdtempSync(join(process.cwd(), 'output', 'types-hosted-there-'))
    writeFiles(local, schema)
    writeFiles(hosted, schema)
    server = await bootServer({
      keepDatabase: true,
      config: {
        dialect: 'sqlite',
        sqliteFile: join(hosted, 'site.sqlite'),
        siteDir: hosted,
        schemaDir: join(hosted, 'schema'),
        componentsDir: join(hosted, 'components'),
        schemaWritable: true,
        development: true,
        secretKey: SECRET,
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          oidcIssuers: [],
        },
      },
    })
    listening = Bun.serve({ port: 0, fetch: (request) => server.fetch(request) })
    admin = await signIn(server, ADMIN)
    token = (
      (await (
        await admin.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'types' })
      ).json()) as {
        token: string
      }
    ).token
    const origin = `http://localhost:${listening.port}`
    writeFileSync(join(local, 'profiles'), `[prod]\nurl = "${origin}"\n`)
    await saveSignIn(fileKeychain(join(local, 'credentials')), origin, {
      accessToken: token,
      refreshToken: '',
      expiresAt: Date.now() + 60 * 60_000,
      tokenUrl: `${origin}/token`,
      clientId: 'crombolo-cli',
    })
    await ok('types', 'sync')
  }, 120_000)

  afterAll(async () => {
    await listening?.stop(true)
    await server?.close()
    for (const dir of [local, hosted]) if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test('the same definitions check as the same', async () => {
    const same = await ok('types', 'check', '--against', 'prod')
    expect(same.out).toContain('prod has the same definitions as the files')
  })

  test('a page type is code, and is refused with --to', async () => {
    const refused = await cli('types', 'new', 'content-type', 'story', '--at-root', '--to', 'prod')
    expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.out).toContain('only with a deploy')
    expect(existsSync(join(local, 'components/content-types/story.type.ts'))).toBe(false)
  })

  test('a media type is code too, and is refused with --to', async () => {
    const refused = await cli('types', 'new', 'media-type', 'article', '--to', 'prod')
    expect(refused.code, refused.out).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.out).toContain('only with a deploy')
    expect(existsSync(join(local, ARTICLE))).toBe(false)
    expect(existsSync(join(hosted, ARTICLE))).toBe(false)
  })

  test('the flags that go with --to are refused without it', async () => {
    const run = await cli('types', 'update', 'contentPage', '--name', 'Pages', '--force')
    expect(run.code, run.out).toBe(ERROR_KINDS.usage.exitCode)
    expect(run.out).toContain('go with --to')
  })
})
