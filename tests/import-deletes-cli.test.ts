/**
 * Story 837 from the command line: `site apply` and `site import` with `--delete-file`, in the
 * site's own folder, with `--profile` and as an agent's tool, in words and in JSON; what they
 * refuse, with its exit code; and an older site, told apart before anything is sent.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { BIN, commandBeside } from './support/command.ts'
import {
  CARD,
  deployedFolder,
  deployment,
  FILES,
  LONE,
  OLD_ROUTE,
  PAGE_VIEW,
  sha256,
} from './support/deploying-site.ts'
import { BACKOFFICE, giveAdminsInstallCode, type Harness, V1 } from './support/harness.ts'
import { type LocalSite, localSite, serveSite } from './support/local-site.ts'

const { usage, refused } = ERROR_KINDS
const named = (path: string) => `${path}=${sha256(FILES[path] as string)}`
const KEPT = `${PAGE_VIEW} is kept: 2 pages use it, 1 live.`
const LOST = '2 pages lose their template, 1 live'

describe('files an import deletes, from the command line (story 837)', () => {
  let here: LocalSite
  let h: Harness
  let listening: ReturnType<typeof Bun.serve>
  let token: string
  let file: string

  beforeAll(async () => {
    here = localSite('import-deletes-cli')
    deployedFolder({}, here.dir)
    h = await serveSite(here, {
      workspaces: true,
      schemaWritable: true,
      runtimeInstalls: true,
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 3,
        access: 'all',
      },
    })
    await giveAdminsInstallCode(h)
    listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    mkdirSync(join(here.dir, 'elsewhere'))
    writeFileSync(
      join(here.dir, 'profiles'),
      `[prod]\nurl = "http://localhost:${listening.port}"\n`,
    )
    token = (
      (await (await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'ci' })).json()) as {
        token: string
      }
    ).token
    const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
      ?.key as string
    for (const live of [true, false]) {
      const made = await h.post(`${V1}/document`, {
        documentType: { id: type },
        template: null,
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: live ? 'Live' : 'Draft' }],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      if (live)
        expect(
          (
            await h.put(`${V1}/document/${made.headers.get('umb-generated-resource')}/publish`, {
              publishSchedules: [{ culture: null }],
            })
          ).status,
        ).toBe(200)
    }
    file = join(here.dir, 'deploy.tgz')
    writeFileSync(
      file,
      await deployment(h, (files) => {
        for (const path of [OLD_ROUTE, LONE, PAGE_VIEW]) files.delete(path)
      }),
    )
  }, 60_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.db.close()
    rmSync(here.dir, { recursive: true, force: true })
  })

  const local = () => here.env({ CROMBOLO_WORKSPACES: 'true', CROMBOLO_RUNTIME_INSTALLS: 'true' })
  const inFolder = (...args: string[]) => commandBeside(args, { cwd: here.dir, env: local() })
  const away = () => ({
    ...process.env,
    CROMBOLO_PROFILES_FILE: join(here.dir, 'profiles'),
    CROMBOLO_TOKEN: token,
  })
  const byProfile = (...args: string[]) =>
    commandBeside([...args, '--profile', 'prod'], { cwd: join(here.dir, 'elsewhere'), env: away() })

  for (const [where, run] of [
    ["in the site's own folder", inFolder],
    ['with --profile', byProfile],
  ] as const)
    for (const command of ['apply', 'import'] as const)
      test(`site ${command} deletes what it is given ${where}`, async () => {
        const into = `${command} ${where}`
        const args = ['site', command, file, '--workspace', into]
        const files = [named(OLD_ROUTE), LONE, named(PAGE_VIEW), 'components/shared/never.tsx']
        const deleting = files.flatMap((one) => ['--delete-file', one])

        if (command === 'apply') {
          const dry = await run(...args, ...deleting, '--dry-run')
          expect(dry.code, dry.err).toBe(0)
          expect(dry.out).toContain(`deletes  ${OLD_ROUTE}`)
          expect((await run('workspace', 'list')).out).not.toContain(into)
        }

        const said = await run(...args, ...deleting)
        expect(said.code, said.err).toBe(0)
        expect(said.out).toContain(`deletes  ${OLD_ROUTE}`)
        expect(said.out).toContain('gone     components/shared/never.tsx')
        expect(said.out).toContain(`${into} holds the import.`)
        expect(said.err).toContain(KEPT)
        expect(said.err).toContain(`${LONE} is kept: its last change here was not an import`)

        // Into the same workspace again, in JSON.
        const json = await run(...args, '--delete-file', named(LONE), '-o', 'json')
        expect(json.code, json.err).toBe(0)
        expect(JSON.parse(json.out)).toMatchObject({
          runId: null,
          workspace: { name: into },
          request: null,
          deletes: { deleted: [LONE], kept: [], gone: [] },
        })
        expect(existsSync(join(here.dir, OLD_ROUTE))).toBe(true)

        const importing = await run(...args, '--delete-file', named(CARD))
        expect(importing.code, importing.err).toBe(refused.exitCode)
        expect(importing.err).toContain(`"${CARD}" is in the import too.`)
        for (const wrong of [
          ['site', command, file, '--delete-file', named(LONE)],
          [...args, '--delete-file', `${LONE}=abc`],
          ...(command === 'import' ? [[...args, '--replace', '--delete-file', named(LONE)]] : []),
        ]) {
          const stopped = await run(...wrong)
          expect(stopped.code, stopped.err).toBe(usage.exitCode)
        }
      }, 90_000)

  test('a deleted template is said by status and a publish, here and with --profile', async () => {
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Tidy' })
    const { key } = (await opened.json()) as { key: string }
    const { WorkspaceFileRepository, WorkspaceRepository } = await import('@crombolo/data')
    const workspace = await new WorkspaceRepository(h.server.db).byKey(key)
    await new WorkspaceFileRepository(h.server.db).write(workspace?.id as number, PAGE_VIEW, null)
    for (const run of [inFolder, byProfile]) {
      const status = await run('workspace', 'status', 'Tidy')
      expect(status.code, status.err).toBe(0)
      expect(status.out).toContain(LOST)
      const asked = await run('workspace', 'status', 'Tidy', '-o', 'json')
      expect(JSON.parse(asked.out).toAccept).toMatchObject([
        { id: `file-removed:${PAGE_VIEW}`, loses: LOST, pages: 2, livePages: 1 },
      ])
      const dry = await run('workspace', 'publish', 'Tidy', '--dry-run')
      expect(dry.code).toBe(OUTCOMES.lossy_unaccepted.code)
      expect(dry.out).toContain(LOST)
    }
  }, 60_000)

  test('`crombolo import` names `site import`, and `site import` without files stays here', async () => {
    const moved = await inFolder('import', file, '--delete-file', LONE)
    expect(moved.code).toBe(usage.exitCode)
    expect(moved.err).toContain('crombolo site import')
    const replacing = await byProfile('site', 'import', file, '--replace')
    expect(replacing.code).toBe(usage.exitCode)
    expect(replacing.err).toContain('site apply')
    expect(existsSync(join(here.dir, LONE))).toBe(true)
  }, 60_000)

  test('an agent’s import takes them too, here and at a hosted site', async () => {
    for (const [args, cwd, env] of [
      [['mcp', '--tools', 'all'], here.dir, local()],
      [['mcp', '--tools', 'all', '--profile', 'prod'], join(here.dir, 'elsewhere'), away()],
    ] as const) {
      const client = new Client({ name: 'a test agent', version: '1.0.0' })
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [BIN, ...args],
          cwd,
          env: env as Record<string, string>,
          stderr: 'ignore',
        }),
      )
      try {
        for (const [name, input] of [
          ['site_apply', { bundle: file }],
          ['site_import', { file }],
        ] as const) {
          const called = await client.callTool({
            name,
            arguments: {
              ...input,
              workspace: `Agent ${name} ${args.length}`,
              delete_file: [named(OLD_ROUTE), named(PAGE_VIEW)],
            },
          })
          expect(called.isError, JSON.stringify(called.content)).toBeFalsy()
          expect(called.structuredContent).toMatchObject({
            deletes: { deleted: [OLD_ROUTE], kept: [{ path: PAGE_VIEW, why: 'pages', pages: 2 }] },
          })
        }
      } finally {
        await client.close()
      }
    }
  }, 120_000)

  test('a site too old for it is told apart, and sent nothing', async () => {
    const asked: string[] = []
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request) => {
        const { pathname, origin } = new URL(request.url)
        asked.push(`${request.method} ${pathname}`)
        return pathname === '/.well-known/crombolo-remote'
          ? Response.json({
              protocol: 'crombolo-remote',
              versions: ['1'],
              name: 'Old',
              api: `${origin}/crombolo/remote/v1`,
              auth: { clientId: 'crombolo-cli' },
              capabilities: ['bundle-apply'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : Response.json({})
      },
    })
    try {
      writeFileSync(join(here.dir, 'old-profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
      for (const command of ['apply', 'import']) {
        const done = await commandBeside(
          [
            ...['site', command, file, '--workspace', 'Deploy', '--profile', 'old'],
            ...['--delete-file', named(LONE)],
          ],
          {
            cwd: join(here.dir, 'elsewhere'),
            env: { ...away(), CROMBOLO_PROFILES_FILE: join(here.dir, 'old-profiles') },
          },
        )
        expect(done.code, done.err).toBe(refused.exitCode)
        expect(done.err).toContain('needs a newer crombolo for --delete-file')
      }
      expect(asked.filter((each) => !each.startsWith('GET '))).toEqual([])
    } finally {
      await old.stop(true)
    }
  }, 60_000)
})
