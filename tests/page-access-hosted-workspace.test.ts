/**
 * Story 683: who may see a page a workflow covers, changed on a hosted site from the command
 * line with `--workspace` and `--profile`: the remote access routes take `Crombolo-Workspace`,
 * the workspace is opened when there is none, Main still refuses the change, and a site from
 * before these routes says it needs upgrading.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readWorkflows, WorkspaceRepository, writeWorkflows } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { createPage, type TreeSite, treeSite, writeTreeSite } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')

const SIGN_OFF = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'review', approvers: ['admin'] }],
})
`

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

type Run = { code: number | null; out: string; err: string }
type Access = { rule: string; groups: string[]; page: { key: string } }

async function spawn(dir: string, profile: string, args: string[], token: string): Promise<Run> {
  const proc = Bun.spawn(['bun', BIN, ...args, '--profile', profile], {
    cwd: dir,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      ...(process.env as Record<string, string>),
      CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
      CROMBOLO_TOKEN: token,
    },
  })
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { code, out, err }
}

/** A hosted site whose pages a workflow covers, and the command line pointed at it. */
async function hosted() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = writeTreeSite()
  writeFiles(root, { 'components/workflows/signOff.ts': SIGN_OFF })
  const site: TreeSite = await treeSite({
    root,
    config: {
      siteDir: root,
      workspaces: true,
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    },
  })
  const listening = Bun.serve({ port: 0, fetch: (request) => site.h.server.fetch(request) })
  cleanup.push(async () => {
    await listening.stop(true)
    await site.close()
    rmSync(root, { recursive: true, force: true })
  })
  // The pages are made before the workflow covers them, as on a site it was added to later.
  const db = site.h.server.db
  const stored = await readWorkflows(db)
  expect(stored).toHaveLength(1)
  await writeWorkflows(db, [])
  const club = await createPage(site, 'Club')
  const signIn = await createPage(site, 'Sign in')
  await writeWorkflows(db, stored)

  const dir = mkdtempSync(join(process.cwd(), 'output', 'access-hosted-'))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  const made = (await (
    await site.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'access' })
  ).json()) as { token: string }
  const run = (...args: string[]) => spawn(dir, 'prod', args, made.token)
  const ok = async (...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(0)
    return done.out
  }
  const workspaces = async (name: string) =>
    (await new WorkspaceRepository(db).all()).filter((w) => w.name === name)
  return { site, club, signIn, run, ok, workspaces, token: made.token }
}

describe(`a page's access in a workspace on a hosted site (story 683, ${dialectUnderTest})`, () => {
  test('--workspace opens the workspace, the rule lands there, and Main refuses it', async () => {
    const { club, signIn, run, ok, workspaces } = await hosted()
    const set = ['content', 'access', 'set', club, '--group', 'Staff']
    const pages = ['--login-page', signIn, '--no-access-page', signIn]
    await ok('members', 'groups', 'new', 'Staff')

    const inMain = await run(...set, ...pages)
    expect(inMain.code, inMain.out + inMain.err).toBe(ERROR_KINDS.conflict.exitCode)
    expect(inMain.out + inMain.err).toContain('A workflow covers this page')

    const said = await ok(...set, ...pages, '--workspace', 'Members area')
    expect(said).toContain('/Club is now for Staff')
    expect(said).toContain('In the workspace "Members area"')
    const [opened] = await workspaces('Members area')
    expect(opened?.state).toBe('open')
    expect(
      JSON.parse(await ok('content', 'access', 'show', club, '-o', 'json')) as Access,
    ).toMatchObject({ rule: 'none' })

    // Named again, the same workspace is used: none is opened beside it.
    const again = JSON.parse(
      await ok(...set, '--workspace', 'members area', '-o', 'json'),
    ) as Access
    expect(again).toMatchObject({ rule: 'own', groups: ['Staff'] })
    expect(await workspaces('Members area')).toHaveLength(1)

    const cleared = JSON.parse(
      await ok(
        'content',
        'access',
        'clear',
        club,
        '--workspace',
        opened?.key as string,
        '-o',
        'json',
      ),
    ) as { changed: boolean; access: Access }
    expect(cleared).toMatchObject({ changed: true, access: { rule: 'none', groups: [] } })
    const refused = await run('content', 'access', 'clear', club)
    expect(refused.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(refused.out + refused.err).toContain('A workflow covers this page')
  }, 180_000)

  test('a key naming no workspace is not found, and the route answers no-such-workspace', async () => {
    const { site, club, run, token } = await hosted()
    const missing = await run(...['content', 'access', 'clear', club, '--workspace', randomUUID()])
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(missing.out + missing.err).toContain('There is no open workspace')

    const answer = await site.h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/content/${club}/access`, {
        headers: { authorization: `Bearer ${token}`, 'crombolo-workspace': randomUUID() },
      }),
    )
    expect(answer.status).toBe(404)
    expect(((await answer.json()) as { code: string }).code).toBe('no-such-workspace')
  }, 120_000)

  test('a site from before these routes says it needs upgrading', async () => {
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
              capabilities: ['members', 'public-access', 'workspaces'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : new Response('Not Found', { status: 404 }),
    })
    cleanup.push(() => old.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'access-old-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
    const run = await spawn(
      dir,
      'old',
      ['content', 'access', 'clear', randomUUID(), '--workspace', 'Members area'],
      'crombolo_pat_unused',
    )
    expect(run.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(run.err).toContain('to set who may see a page in a workspace')
  }, 60_000)
})
