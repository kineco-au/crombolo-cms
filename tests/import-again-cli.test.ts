/**
 * Story 877 from the command line: `site apply` and `site import` with `--keep-edits`, in the
 * site's own folder and with `--profile`, in words and in JSON; what they refuse, with its exit
 * code; the import operation a host calls; and an older site, told apart before anything is sent.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { contentCheck, contentImport, importStager } from '@crombolo/cli'
import {
  changeKeyOf,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import { CARD, deployedFolder, deployment, FILES, LONE } from './support/deploying-site.ts'
import { BACKOFFICE, giveAdminsInstallCode, type Harness } from './support/harness.ts'
import { type LocalSite, localSite, serveSite } from './support/local-site.ts'

const { usage, refused } = ERROR_KINDS
const by = (who: string, path: string) => `// ${who}\n${FILES[path]}`

describe('an import staged again, from the command line (story 877)', () => {
  let here: LocalSite
  let h: Harness
  let listening: ReturnType<typeof Bun.serve>
  let token: string
  let workspaces: WorkspaceRepository
  let files: WorkspaceFileRepository

  beforeAll(async () => {
    here = localSite('import-again-cli')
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
    workspaces = new WorkspaceRepository(h.server.db)
    files = new WorkspaceFileRepository(h.server.db)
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
  }, 60_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.db.close()
    rmSync(here.dir, { recursive: true, force: true })
  })

  const packed = async (name: string, texts: Record<string, string>) => {
    const path = join(here.dir, `${name}.tgz`)
    writeFileSync(
      path,
      await deployment(h, (all) => {
        for (const [at, text] of Object.entries(texts)) all.set(at, text)
      }),
    )
    return path
  }
  /** What an import made by that name: a change, until somebody opens it (story 1148). */
  const made = async (name: string) =>
    (await workspaces.all()).find((w) => w.name === name && w.state === 'open')
  const open = async (name: string) => {
    const key = (await made(name))?.key
    const answered = await h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/editable`, {})
    expect(answered.status, await answered.text()).toBe(200)
    return (await workspaces.openNamed(name))?.id as number
  }
  const openCalled = async (name: string) =>
    (await workspaces.allNamed(name)).filter((w) => w.state === 'open')
  const held = async (id: number, path: string) => (await files.held(id, path))?.text
  const away = () => ({
    ...process.env,
    CROMBOLO_PROFILES_FILE: join(here.dir, 'profiles'),
    CROMBOLO_TOKEN: token,
  })
  const inFolder = (...args: string[]) =>
    commandBeside(args, {
      cwd: here.dir,
      env: here.env({ CROMBOLO_WORKSPACES: 'true', CROMBOLO_RUNTIME_INSTALLS: 'true' }),
    })
  const byProfile = (...args: string[]) =>
    commandBeside([...args, '--profile', 'prod'], { cwd: join(here.dir, 'elsewhere'), env: away() })

  for (const [where, run] of [
    ["in the site's own folder", inFolder],
    ['with --profile', byProfile],
  ] as const)
    for (const command of ['apply', 'import'] as const)
      test(`site ${command} --keep-edits ${where}`, async () => {
        const into = `${command} ${where}`
        const [one, two, three] = [
          await packed('one', { [CARD]: by('one', CARD) }),
          await packed('two', { [CARD]: by('two', CARD) }),
          await packed('three', {}),
        ]
        const keeping = (file: string, ...more: string[]) =>
          run('site', command, file, '--workspace', into, '--new', '--keep-edits', ...more)
        const dry = async (file: string) => {
          if (command === 'import') return ''
          const said = await keeping(file, '--dry-run')
          expect(said.code, said.err).toBe(0)
          return said.out
        }
        const would = (what: string) =>
          command === 'import' ? '' : `Nothing was staged: without --dry-run ${what}.`

        expect(await dry(one)).toContain(would(`it opens ${into}`))
        expect(await made(into)).toBeUndefined()
        const opened = await keeping(one)
        expect(opened.code, opened.err).toBe(0)
        expect(opened.out).toContain(`opened   ${into}`)
        expect(opened.out).toContain(
          `In the change ${changeKeyOf((await made(into)) as Workspace)}`,
        )

        expect(await dry(two)).toContain(would(`it replaces ${into}, which nobody has opened`))
        const replaced = await keeping(two)
        expect(replaced.code, replaced.err).toBe(0)
        expect(replaced.out).toContain(`replaced ${into}, which nobody had opened`)
        expect(await openCalled(into)).toHaveLength(1)

        const id = await open(into)
        await files.write(id, LONE, by('edited', LONE), 'none')
        expect(await dry(one)).toContain(
          would(`it updates ${into}, which is not sent for approval`),
        )
        expect(await held(id, CARD)).toBe(by('two', CARD))
        const updated = await keeping(one)
        expect(updated.code, updated.err).toBe(0)
        expect(updated.out).toContain(`updated  ${into}, which is not sent for approval`)
        expect(updated.out).toContain(`kept     ${LONE}, as edited in the workspace`)
        expect(await held(id, CARD)).toBe(by('one', CARD))

        // One conflict refuses it.
        const stopped = await keeping(await packed('four', { [LONE]: by('four', LONE) }))
        expect(stopped.code, stopped.err).toBe(refused.exitCode)
        expect(stopped.err).toContain('It cannot be staged here.')
        expect(stopped.err).toContain(`${LONE} was changed in both the workspace and the import.`)

        const json = await keeping(three, '-o', 'json')
        expect(json.code, json.err).toBe(0)
        expect(JSON.parse(json.out)).toMatchObject({
          change: null,
          workspace: { name: into },
          request: null,
          opened: false,
          replaced: false,
          kept: [{ kind: 'file', key: LONE, name: LONE }],
          backToMain: [{ kind: 'file', key: CARD, name: CARD }],
        })
        expect(await held(id, LONE)).toBe(by('edited', LONE))

        const bad = await run('site', command, one, '--keep-edits')
        expect(bad.code, bad.err).toBe(usage.exitCode)
        expect(bad.err).toContain('--keep-edits is for an import into a workspace.')
      }, 120_000)

  test('the import operation a host calls takes it, and its check', async () => {
    const config = h.server.config
    const asked = async (file: string) => ({
      bundle: file,
      keepEdits: true,
      stage: importStager(config, { server: h.server, workspace: 'Hosted' }).stage,
    })
    const one = await packed('one', { [CARD]: by('one', CARD) })
    const checked = await contentCheck(config, await asked(one))
    expect(checked.staging).toMatchObject({ into: 'Hosted', opened: true, replaced: false })
    const first = await contentImport(config, {
      ...(await asked(one)),
      server: h.server,
      backupTaken: true,
    })
    expect(first.edits).toMatchObject({ opened: true })
    const again = await packed('again', { [CARD]: by('again', CARD) })
    expect((await contentCheck(config, await asked(again))).staging).toMatchObject({
      into: 'Hosted',
      replaced: true,
    })
    const second = await contentImport(config, {
      ...(await asked(again)),
      server: h.server,
      backupTaken: true,
    })
    expect(second.edits).toMatchObject({ replaced: true })
    expect(await openCalled('Hosted')).toHaveLength(1)
    const id = await open('Hosted')
    await files.write(id, LONE, by('edited', LONE), 'none')
    const two = await packed('two', { [CARD]: by('two', CARD) })
    expect((await contentCheck(config, await asked(two))).staging).toMatchObject({ opened: false })
    const next = await contentImport(config, {
      ...(await asked(two)),
      server: h.server,
      backupTaken: true,
    })
    expect(next.edits).toMatchObject({ opened: false, kept: [{ key: LONE }] })
    expect(next.staged).toMatchObject({ workspace: { name: 'Hosted' }, request: null })
    expect(await held(id, CARD)).toBe(by('two', CARD))
  }, 60_000)

  test('what a hosted site is not sent is refused before it is asked anything', async () => {
    writeFileSync(join(here.dir, 'no-profiles'), '[gone]\nurl = "http://localhost:9"\n')
    const file = await packed('one', {})
    for (const flag of [
      ['--under', '/Home'],
      ['--no-schema'],
      ['--no-files'],
      ['--allow-missing-blobs'],
    ]) {
      const done = await commandBeside(['site', 'apply', file, ...flag, '--profile', 'gone'], {
        cwd: join(here.dir, 'elsewhere'),
        env: { ...away(), CROMBOLO_PROFILES_FILE: join(here.dir, 'no-profiles') },
      })
      expect(done.code, done.err).toBe(usage.exitCode)
      expect(done.err).toContain(`${flag[0]} can't be used with gone, so nothing was sent.`)
    }
  }, 60_000)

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
              capabilities: ['bundle-apply', 'import-into-change', 'import-deletes-files'],
              environments: [{ id: 'production', name: 'production', protected: false }],
            })
          : Response.json({})
      },
    })
    try {
      writeFileSync(join(here.dir, 'old-profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
      const file = await packed('one', {})
      for (const command of ['apply', 'import']) {
        const done = await commandBeside(
          [
            'site',
            command,
            file,
            '--workspace',
            'Deploy',
            '--new',
            '--keep-edits',
            '--profile',
            'old',
          ],
          {
            cwd: join(here.dir, 'elsewhere'),
            env: { ...away(), CROMBOLO_PROFILES_FILE: join(here.dir, 'old-profiles') },
          },
        )
        expect(done.code, done.err).toBe(refused.exitCode)
        expect(done.err).toContain('needs a newer crombolo for --keep-edits')
      }
      expect(asked.filter((each) => !each.startsWith('GET '))).toEqual([])
    } finally {
      await old.stop(true)
    }
  }, 60_000)
})
