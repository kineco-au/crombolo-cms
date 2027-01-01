/**
 * Story 1120: `site deploy` makes a change on the hosted site, publishes it and says its id; into
 * a workspace, or where it cannot be published, it stops with that waiting and nothing live.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import {
  ChangeRepository,
  changeKeyOf,
  DocumentRepository,
  touchServer,
  WorkspaceRepository,
} from '@crombolo/data'
import { seedKey, VERSION } from '@crombolo/server'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { languagesFirst } from '../packages/server/src/import-held.ts'
import { commandBeside } from './support/command.ts'
import { signInAsGroup } from './support/harness.ts'
import { hostedContent } from './support/hosted-content.ts'
import { writeFiles } from './support/schema-files.ts'
import { undoneByCommand } from './support/undone.ts'

const HOME = (title: string) => `import { page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, { name: 'Deployed', values: { title: '${title}' } })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'editors', approvers: ['editor'] }],
})
`

/** The same on both sides, so that a deploy installs nothing. */
const PACKAGES = {
  'package.json': '{ "name": "site" }\n',
  'bun.lock': '{ "lockfileVersion": 1, "workspaces": { "": { "name": "site" } } }\n',
}

type Deployed = { change: string | null; workspace: string | null; restarted: boolean }

/** The rights a rule that deploys is given, besides those `ci` gives each. */
const DEPLOYS = [
  RemotePermissions.PushProtected,
  RemotePermissions.ApplyTypes,
  RemotePermissions.InstallCode,
]

const KEY = seedKey('content/deployed')
let site: Awaited<ReturnType<typeof hostedContent>>
let laptop: string

const git = (...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
    {
      cwd: laptop,
    },
  )
  expect(ran.exitCode, ran.stderr.toString()).toBe(0)
}

/** Commits the page as saying `title`, with `files` beside it. */
const commit = (title: string, files: Record<string, string> = {}) => {
  writeFiles(laptop, { 'content/pages/deployed.ts': HOME(title), ...files })
  git('add', '-A')
  git('commit', '--quiet', '--allow-empty', '-m', title)
}

const run = (token: string, args: string[], env: Record<string, string> = {}) =>
  commandBeside([...args, '--profile', 'prod'], {
    cwd: laptop,
    env: {
      ...process.env,
      // The laptop's own, apart from the database under test.
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: ':memory:',
      CROMBOLO_PROFILES_FILE: join(site.dir, 'profiles'),
      CROMBOLO_TOKEN: token,
      ...env,
    },
  })
const deploy = (token: string, args: string[] = [], env: Record<string, string> = {}) =>
  run(token, ['site', 'deploy', '--yes', '--no-restart', ...args, '-o', 'json'], env)

const live = async () => {
  const page = await new DocumentRepository(site.db, {
    nodeState: { version: '1.0.0', revision: '0' },
  }).byKey(KEY)
  return page?.published ? page.values.find((v) => v.alias === 'title')?.value : undefined
}

beforeAll(async () => {
  site = await hostedContent({ runtimeInstalls: true }, { access: 'all', files: PACKAGES })
  laptop = mkdtempSync(join(process.cwd(), 'output', 'site-deploy-'))
  for (const part of ['schema', 'components'])
    cpSync(join(site.root, part), join(laptop, part), { recursive: true })
  git('init', '--quiet', '--initial-branch', 'main')
}, 60_000)
afterAll(async () => {
  rmSync(laptop, { recursive: true, force: true })
  await site.close()
})

describe('site deploy (story 1120)', () => {
  test('a CI job publishes what it deploys, by the rights that let it deploy', async () => {
    commit('From CI')
    const ran = await deploy(await site.ci('deploys', {}, DEPLOYS))
    expect(ran.code, ran.out + ran.err).toBe(0)
    const { change, workspace } = JSON.parse(ran.out) as Deployed
    expect(change).toBeTruthy()
    expect(workspace).toBeNull()
    expect(await live(), ran.out + ran.err).toBe('From CI')
  }, 60_000)

  test('a CI job’s change holds the site’s config, and its undo puts it back (story 1220)', async () => {
    commit('With its config', {
      'crombolo.config.ts': "export default { siteName: 'Deployed' }\n",
      ...PACKAGES,
    })
    const ran = await deploy(await site.ci('config', {}, DEPLOYS))
    expect(ran.code, ran.out + ran.err).toBe(0)
    const { change } = JSON.parse(ran.out) as Deployed
    const config = join(site.root, 'crombolo.config.ts')
    expect(readFileSync(config, 'utf8')).toContain('Deployed')
    const items = await new ChangeRepository(site.db).itemsOf(change as string)
    expect(items.map((item) => item.path)).toContain('site/crombolo.config.ts')
    await undoneByCommand((args) => run(site.token, [...args]), change as string, ['file-removed'])
    expect(existsSync(config)).toBe(false)
    git('rm', '--quiet', 'crombolo.config.ts', 'package.json', 'bun.lock')
    commit('From CI')
    const back = await deploy(site.token)
    expect(back.code, back.out + back.err).toBe(0)
  }, 120_000)

  test('to servers that share no folder it says which code it left out (story 1220)', async () => {
    await touchServer(site.db, {
      nodeId: 'in-another-folder',
      version: '1',
      revision: '1',
      role: 'all',
      cromboloVersion: VERSION,
      place: crypto.randomUUID(),
    })
    const left =
      'This site’s servers don’t share a folder, so its code was left out. Put it on each server.'
    try {
      commit('Without its code', {
        'crombolo.config.ts': "export default { siteName: 'Deployed' }\n",
        ...PACKAGES,
      })
      const ran = await deploy(site.token)
      expect(ran.code, ran.out + ran.err).toBe(0)
      const said = JSON.parse(ran.out) as Deployed & { notStaged: string[]; notes: string[] }
      expect(said.change).toBeTruthy()
      expect(said.notStaged).toEqual(['code/crombolo.config.ts'])
      expect(said.notes).toContain(left)
      expect(await live()).toBe('Without its code')
      expect(existsSync(join(site.root, 'crombolo.config.ts'))).toBe(false)

      commit('Said in words')
      const read = await run(site.token, ['site', 'deploy', '--yes', '--no-restart'])
      expect(read.code, read.out + read.err).toBe(0)
      expect(read.out + read.err).toContain('code/crombolo.config.ts')
      expect(read.out + read.err).toContain(left)
    } finally {
      await site.db.q.deleteFrom('server').where('node_id', '=', 'in-another-folder').execute()
      git('rm', '--quiet', 'crombolo.config.ts', 'package.json', 'bun.lock')
      commit('From CI')
      const back = await deploy(site.token)
      expect(back.code, back.out + back.err).toBe(0)
    }
  }, 120_000)

  test('a CI job whose rule lacks one of them publishes nothing', async () => {
    commit('Not published')
    const remote = site.h.server.config.remote as { protected: boolean }
    remote.protected = true
    try {
      const without = (right: string) => DEPLOYS.filter((each) => each !== right)
      const unprotected = await deploy(
        await site.ci('people', {}, without(RemotePermissions.PushProtected)),
      )
      expect(unprotected.code, unprotected.out + unprotected.err).not.toBe(0)
      expect(await live()).toBe('From CI')
      for (const [name, right, says] of [
        ['no-types', RemotePermissions.ApplyTypes, 'which needs Crombolo.Remote.ApplyTypes'],
        [
          'no-code',
          RemotePermissions.InstallCode,
          'This needs "Apply changes from another copy of the site".',
        ],
      ] as const) {
        const ran = await deploy(await site.ci(name, {}, without(right)))
        expect(ran.code, ran.out + ran.err).toBe(ERROR_KINDS.refused.exitCode)
        expect(ran.err).toContain(says)
        expect(await live()).toBe('From CI')
      }
      const all = await deploy(await site.ci('all-four', {}, DEPLOYS))
      expect(all.code, all.out + all.err).toBe(0)
      expect(await live()).toBe('Not published')
    } finally {
      remote.protected = false
    }
  }, 120_000)

  test('a change that is not its own deploy’s still takes Apply changes', async () => {
    commit('Left waiting')
    const token = await site.ci('publishes', {}, DEPLOYS)
    const left = await run(token, [
      'site',
      'deploy',
      '--yes',
      '--no-restart',
      '--workspace',
      'Held',
      '--new',
    ])
    expect(left.code, left.out + left.err).toBe(0)
    const held = (await new WorkspaceRepository(site.db).all()).find((w) => w.name === 'Held')
    expect(held?.state).toBe('open')
    const tried = await run(token, ['workspace', 'publish', 'Held', '--yes'])
    expect(tried.code, tried.out + tried.err).not.toBe(0)
    expect(tried.out + tried.err).toContain('Apply changes from another copy of the site')
    expect(await live()).toBe('Not published')
    const discarded = await run(site.token, ['workspace', 'discard', 'Held', '--yes'])
    expect(discarded.code, discarded.err).toBe(0)
    commit('From CI')
    const back = await deploy(token)
    expect(back.code, back.out + back.err).toBe(0)
    expect(await live()).toBe('From CI')
  }, 120_000)

  test('a person’s is published too, says its change, and is undone by it', async () => {
    commit('By hand')
    const ran = await deploy(site.token)
    expect(ran.code, ran.out + ran.err).toBe(0)
    const { change } = JSON.parse(ran.out) as Deployed
    expect(await live()).toBe('By hand')
    await undoneByCommand((args) => run(site.token, [...args]), change as string, ['file-removed'])
    expect(await live()).toBe('From CI')
  }, 60_000)

  test('content in a language the site lacks stops it at the check, saying what to do', async () => {
    commit('By hand', {
      'schema/languages.ts': `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true })
export const daDK = language({ iso: 'da-DK', name: 'Danish' })
`,
      'components/content-types/varied.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const varied = pageType({ name: 'Varied', allowAtRoot: true, variesByCulture: true })
`,
      'content/pages/varied.ts': `import { page } from '@crombolo/crombolo/content'
import { varied } from '../../components/content-types/varied.type.ts'

export default page(varied, { name: { 'en-US': 'House', 'da-DK': 'Hus' } })
`,
    })
    const ran = await run(site.token, ['site', 'deploy', '--yes', '--no-restart'])
    expect(ran.code, ran.out + ran.err).toBe(OUTCOMES.blocked.code)
    expect(ran.out + ran.err).toContain(languagesFirst(['da-DK']))
    expect(await live()).toBe('From CI')
    git(
      'rm',
      '--quiet',
      'schema/languages.ts',
      'components/content-types/varied.type.ts',
      'content/pages/varied.ts',
    )
    commit('From CI')
  }, 60_000)

  test('a page in the recycle bin there stops it at the check, with nothing left on the site', async () => {
    const pages = new DocumentRepository(site.db, {
      nodeState: { version: '1.0.0', revision: '0' },
    })
    const open = async () => (await new WorkspaceRepository(site.db).all()).map(({ key }) => key)
    const before = await open()
    await pages.moveToRecycleBin(KEY)
    try {
      commit('Over a binned page')
      const ran = await run(site.token, ['site', 'deploy', '--yes', '--no-restart'])
      expect(ran.code, ran.out + ran.err).toBe(OUTCOMES.blocked.code)
      expect(ran.out + ran.err).toContain('"Deployed" is in the recycle bin here')
      expect(await open()).toEqual(before)
    } finally {
      await pages.move(KEY, null)
      await pages.publish(KEY, null)
    }
  }, 60_000)

  test('one stopped at its check names each reason, and ends as before (story 1309)', async () => {
    const said = (out: string) =>
      JSON.parse(out) as Deployed & {
        findings: Array<{ kind: string; code: string; message: string }>
        problems: string[]
        counts: object
      }
    commit('From CI')
    const clean = await deploy(site.token)
    expect(clean.code, clean.out + clean.err).toBe(0)
    expect([said(clean.out).findings, said(clean.out).problems]).toEqual([[], []])
    const edited = await run(site.token, [
      ...['content', 'update', '/Deployed', '--set', 'title=Edited there'],
      ...['--workspace', 'There', '--new'],
    ])
    expect(edited.code, edited.out + edited.err).toBe(0)
    const published = await run(site.token, ['workspace', 'publish', 'There', '--yes'])
    expect(published.code, published.out + published.err).toBe(0)
    try {
      commit('Over an edit')
      const ran = await deploy(site.token)
      expect(ran.code, ran.out + ran.err).toBe(21)
      const { change, counts, findings, problems } = said(ran.out)
      expect(change).toBeNull()
      expect(counts).toBeDefined()
      expect(findings.map((f) => [f.kind, f.code])).toEqual([['person', 'local-edit']])
      expect(findings[0]?.message).toContain('Deployed')
      expect(problems).toEqual([])
      expect(await live()).toBe('Edited there')
    } finally {
      const back = await run(site.token, [
        ...['content', 'update', '/Deployed', '--set', 'title=From CI'],
        ...['--workspace', 'Back', '--new'],
      ])
      expect(back.code, back.err).toBe(0)
      await run(site.token, ['workspace', 'publish', 'Back', '--yes'])
      commit('From CI')
    }
  }, 120_000)

  test('with a workspace named, by flag or environment, it goes there and stops', async () => {
    commit('For later')
    const refused = await deploy(site.token, ['--workspace', 'Later'])
    expect(refused.code).toBe(ERROR_KINDS.not_found.exitCode)
    for (const [args, env] of [
      [['--workspace', 'Later', '--new'], {}],
      [[], { CROMBOLO_WORKSPACE: 'Later' }],
    ] as const) {
      const ran = await deploy(site.token, [...args], env)
      expect(ran.code, ran.out + ran.err).toBe(0)
      expect(JSON.parse(ran.out)).toMatchObject({
        change: null,
        workspace: 'Later',
        restarted: false,
      })
      expect(await live()).toBe('From CI')
    }
    const discarded = await run(site.token, ['workspace', 'discard', 'Later', '--yes'])
    expect(discarded.code, discarded.err).toBe(0)
  }, 60_000)

  test('what a workflow covers waits as a change, and the deploy ends with an error', async () => {
    await signInAsGroup(site.h, 'editor', 'editor@example.com')
    const signOff = { 'components/workflows/signOff.ts': WORKFLOW }
    commit('With a workflow', signOff)
    const first = await deploy(site.token)
    expect(first.code, first.out + first.err).toBe(0)
    commit('To approve')
    const ran = await deploy(site.token)
    expect(ran.code, ran.out + ran.err).toBe(ERROR_KINDS.refused.exitCode)
    expect(ran.err).toContain('It needs approval, so nothing is live on prod')
    const id = /The change ([\w-]+) waits for Sign-off/.exec(ran.err)?.[1] as string
    const waiting = await new WorkspaceRepository(site.db).all()
    expect(waiting.find((w) => changeKeyOf(w) === id)?.state).toBe('open')
    expect(await live()).toBe('With a workflow')
  }, 60_000)
})
