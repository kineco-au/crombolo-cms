/** Story 1372: an extension's user groups, languages and workflows are left out and named, whichever way it is installed. */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  ContentTypeRepository,
  type Db,
  LanguageRepository,
  readWorkflows,
  UserGroupRepository,
} from '@crombolo/data'
import {
  type BundleActor,
  checkBundleContent,
  type ExtensionJobView,
  installBundleContent,
  localBundleAdmin,
  REMOTE_API_PATH,
  VERSION,
} from '@crombolo/server'
import {
  type BundleFile,
  type ContentSet,
  exportBundle,
  extensionLeavesOut,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { integrityOf, packDirectory } from './support/bundles.ts'
import { command } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { fakeHost } from './support/extension-host.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { hostConfig, hostSite, movesFiles } from './support/host-site.ts'
import { cli, localSite, withSiteDb } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)

const dirs: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  npm.stop(true)
}, 60_000)
const temp = (prefix: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${prefix}-`))
  dirs.push(dir)
  return dir
}

const TYPE: BundleFile = {
  path: 'components/content-types/probePage.type.ts',
  text: `import { pageType } from '@crombolo/crombolo/schema'\n\nexport const probePage = pageType({ name: 'Probe page', allowAtRoot: true })\n`,
}
const groupText = (alias: string, name = 'Brought by an extension') =>
  `import { userGroup } from '@crombolo/crombolo/schema'

export const ${alias} = userGroup({
  name: '${name}',
  sections: ['content', 'pages', 'media', 'users', 'settings'],
  permissions: ['Umb.Document.Read', 'Umb.Document.Publish', 'Crombolo.Remote.Push', 'Crombolo.Remote.ApplyTypes', 'Crombolo.Remote.InstallCode'],
  languages: 'all',
})
`
const group = (alias: string, folder = 'user-groups', name?: string): BundleFile => ({
  path: `schema/${folder}/${alias}.ts`,
  text: groupText(alias, name),
})
const languagesFile = (main = 'enUS'): BundleFile => ({
  path: 'schema/languages.ts',
  text: `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (United States)'${main === 'enUS' ? ', default: true' : ''} })
export const daDK = language({ iso: 'da-DK', name: 'Danish'${main === 'daDK' ? ', default: true' : ''} })
`,
})
const workflowFile = (folder = 'components/workflows'): BundleFile => ({
  path: `${folder}/probeFlow.ts`,
  text: `import { workflow } from '@crombolo/crombolo/schema'
import { probePage } from '${'../'.repeat(folder.split('/').length - 1)}content-types/probePage.type.ts'

export const probeFlow = workflow({
  name: 'Brought flow',
  appliesTo: { branches: [], contentTypes: [probePage] },
  publishersMaySkip: true,
  selfApproval: 'allowed',
  comments: 'optional',
  unpublish: false,
  onChange: 'restart',
  stages: [{ alias: 'one', name: 'One', approvers: ['editor'] }],
})
`,
})

let empty: ContentSet
beforeAll(async () => {
  const source = await signedInServer()
  const { set } = await exportBundle(source.server.db, {
    roots: [],
    asGiven: [],
    descendants: false,
    snapshot: 'published',
    blueprints: false,
    withBlobs: false,
    siteName: 'Source',
    nodeId: 'source',
  })
  empty = set as ContentSet
  await source.db.close()
})

/** Another for each test: bun keeps a version it has had. */
let NAME = '@acme/probe'
let made = 0
function pack(
  files: BundleFile[],
  version = '1.0.0',
  bundleType: 'extension' | 'site' = 'extension',
) {
  const dir = temp('probe-package')
  const payload = writeBundle(empty, undefined, [TYPE, ...files], { bundleType })
  for (const file of writeBundlePackage(payload, {
    name: NAME,
    version,
    id: 'acme-probe',
    label: 'Probe',
    peerRange: `^${VERSION}`,
    bundleType,
    private: bundleType === 'site',
  })) {
    const target = join(dir, file.path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, file.bytes ?? (file.text as string))
  }
  const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  json.peerDependenciesMeta = { '@crombolo/crombolo': { optional: true } }
  writeFileSync(join(dir, 'package.json'), JSON.stringify(json))
  const tarball = packDirectory(dir)
  const file = join(temp('probe-download'), `acme-probe-${version}.tgz`)
  writeFileSync(file, tarball)
  return { dir, file, json, tarball }
}

/** The registry every named install reads. */
const published = new Map<string, { json: object; tarball: Uint8Array<ArrayBuffer> }>()
const npm = Bun.serve({
  port: 0,
  fetch(request) {
    const url = new URL(request.url)
    const version = url.pathname.match(/-(\d+\.\d+\.\d+)\.tgz$/)?.[1]
    if (version) return new Response(published.get(version)?.tarball ?? 'none')
    if (decodeURIComponent(url.pathname.slice(1)) !== NAME)
      return new Response('Not Found', { status: 404 })
    return Response.json({
      name: NAME,
      'dist-tags': { latest: [...published.keys()].sort(Bun.semver.order).at(-1) },
      versions: Object.fromEntries(
        [...published].map(([v, { json, tarball }]) => [
          v,
          {
            ...json,
            dist: {
              tarball: `${url.origin}/-/${NAME.slice(6)}-${v}.tgz`,
              integrity: integrityOf(tarball),
            },
          },
        ]),
      ),
    })
  },
})
const offer = (files: BundleFile[], version = '1.0.0', alone = true) => {
  if (alone) {
    published.clear()
    NAME = `@acme/probe-${++made}`
  }
  const packed = pack(files, version)
  published.set(version, packed)
  return packed
}

const ACTOR: BundleActor = { id: null, name: 'test', email: null, isAdmin: true, source: 'cli' }

async function site(files: Record<string, string> = {}) {
  const root = temp('probe-site')
  writeFiles(root, {
    'package.json': JSON.stringify({ name: 'a-site', dependencies: {} }),
    'schema/schema.ts': SCHEMA_TS,
    ...files,
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      npmRegistry: `http://localhost:${npm.port}`,
      runtimeInstalls: true,
      remote: {
        enabled: true,
        access: 'all',
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    },
  })
  open.push(h)
  return { h, root, db: h.server.db }
}
type Site = Awaited<ReturnType<typeof site>>

/** A group with "Install code" and "Change structure", and no administrator. */
async function deployer(h: Harness, alias = 'installers') {
  const made = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections: ['Umb.Section.Content'],
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: [
      'Crombolo.Remote.Pull',
      'Crombolo.Remote.Push',
      'Crombolo.Remote.ApplyTypes',
      'Crombolo.Remote.InstallCode',
    ],
    permissions: [],
  })
  expect(made.status).toBe(201)
  return signInAsGroup(h, alias)
}

/** What an extension may not touch: each group's rights, and the languages, the default starred. */
async function rights(db: Db) {
  return {
    groups: (await new UserGroupRepository(db).all())
      .map(({ alias, name, sections, permissions }) => ({ alias, name, sections, permissions }))
      .sort((a, b) => a.alias.localeCompare(b.alias)),
    languages: (await new LanguageRepository(db).all()).map(
      ({ isoCode, isDefault }) => `${isoCode}${isDefault ? '*' : ''}`,
    ),
    workflows: (await readWorkflows(db)).map(({ workflow }) => workflow.name),
  }
}
const typeCame = async (db: Db) =>
  (await new ContentTypeRepository(db).byAlias('probePage')) !== undefined
/** Neither is written beside the site's files, where the next start would read it. */
const filesOf = (root: string) =>
  existsSync(join(root, 'schema'))
    ? readdirSync(join(root, 'schema'), { recursive: true })
        .map(String)
        .filter((file) => /user-groups|languages/i.test(file))
    : []

const LEFT = 'Left out, as an extension brings no user group, language or approval workflow: '
const WIDE = 'the user group "Brought by an extension" (probeWide)'
const EDITOR = 'the user group "Brought by an extension" (editor)'
const LANGUAGES = 'the language "English (United States)" (en-US) and the language "Danish" (da-DK)'
const WORKFLOW = 'the approval workflow "Brought flow" (probeFlow)'
const ALL = [group('probeWide'), languagesFile('daDK'), workflowFile()]
const ALL_SAID = `${LEFT}${WIDE}, ${LANGUAGES.replace(' and ', ', ')} and ${WORKFLOW}.`

const localAdmin = (s: Pick<Site, 'db' | 'h'>) =>
  localBundleAdmin(s.db, s.h.server.config, { extensionLock: null })

describe(`from a file (${dialectUnderTest})`, () => {
  const OWN_GROUP = groupText('probeWide', 'The site’s').replace(
    ", 'Crombolo.Remote.InstallCode'",
    '',
  )
  const OWN_LANGUAGES = `import { language } from '@crombolo/crombolo/schema'\n\nexport const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true })\n`
  const KINDS: Record<
    string,
    { files: BundleFile[]; says: string; here?: Record<string, string>; kept?: string[] }
  > = {
    'a new group': { files: [group('probeWide')], says: `${LEFT}${WIDE}.` },
    'a group with the alias of one made in Users': {
      files: [group('editor')],
      says: `${LEFT}${EDITOR}.`,
    },
    'a group the site has a file of': {
      files: [group('probeWide')],
      says: `${LEFT}${WIDE}.`,
      here: { 'schema/user-groups/probeWide.ts': OWN_GROUP },
      kept: ['user-groups', 'user-groups/probeWide.ts'],
    },
    'a group in a folder of another casing': {
      files: [group('probeWide', 'User-Groups')],
      says: `${LEFT}${WIDE}.`,
    },
    languages: { files: [languagesFile()], says: `${LEFT}${LANGUAGES}.` },
    'languages with another default': {
      files: [languagesFile('daDK')],
      says: `${LEFT}${LANGUAGES}.`,
    },
    'a new workflow': { files: [workflowFile()], says: `${LEFT}${WORKFLOW}.` },
    'a workflow in a folder of its own': {
      files: [workflowFile('components/workflows/deep')],
      says: `${LEFT}${WORKFLOW}.`,
    },
    'a workflow in a folder of another casing': {
      files: [workflowFile('components/Workflows')],
      says: `${LEFT}${WORKFLOW}.`,
    },
    'a workflow the site has a file of': {
      files: [workflowFile()],
      says: `${LEFT}${WORKFLOW}.`,
      here: {
        [TYPE.path]: TYPE.text as string,
        'components/workflows/probeFlow.ts': (workflowFile().text as string).replace(
          'Brought flow',
          'The site’s',
        ),
      },
    },
    'languages where the site has a file of them': {
      files: [languagesFile('daDK')],
      says: `${LEFT}${LANGUAGES}.`,
      here: { 'schema/languages.ts': OWN_LANGUAGES },
      kept: ['languages.ts'],
    },
  }
  for (const [what, { files, says, here, kept = [] }] of Object.entries(KINDS))
    test(`${what}: named by the check and the install, and left out`, async () => {
      const packed = pack(files)
      const s = await site(here)
      const before = await rights(s.db)
      const checked = command(['extension', 'check', packed.dir])
      expect(checked.code, checked.err).toBe(0)
      expect(checked.out).toContain(says)
      const found = await checkBundleContent(s.db, s.h.server.config, {
        bundle: packed.dir,
        expects: 'extension',
      })
      expect(found.extensionLeftOut?.length).toBeGreaterThan(0)
      expect(found.sections?.files.map(({ path }) => path)).toEqual([TYPE.path])

      const outcome = await (await localAdmin(s)).install(ACTOR, {
        name: packed.file,
        file: true,
        grant: [],
      })
      expect(outcome).toMatchObject({
        ok: true,
        content: { applied: true, message: `Its content was applied. ${says}` },
      })
      expect(await rights(s.db)).toEqual(before)
      expect(await typeCame(s.db)).toBe(true)
      expect(filesOf(s.root).sort()).toEqual(kept)
      const flow = join(s.root, 'components/workflows/probeFlow.ts')
      expect(existsSync(flow)).toBe(Boolean(here?.['components/workflows/probeFlow.ts']))
    })

  test('what is left out is told by its path', () => {
    const leaves = {
      'schema/user-groups/a.ts': true,
      'schema/languages.ts': true,
      'components/workflows/a.ts': true,
      'components/Workflows/deep/a.ts': true,
      'components/workflows/page.type.ts': false,
      'components/content-types/workflows/page.type.ts': false,
      'schema/schema.ts': false,
    }
    expect(
      Object.fromEntries(Object.keys(leaves).map((path) => [path, extensionLeavesOut(path)])),
    ).toEqual(leaves)
  })

  test('member types are refused whatever the casing of their folder', () => {
    for (const folder of ['member-types', 'Member-Types']) {
      const packed = pack([
        {
          path: `schema/${folder}/probeMember.type.ts`,
          text: `import { memberType } from '@crombolo/crombolo/schema'\n\nexport const probeMember = memberType({ name: 'Probe member' })\n`,
        },
      ])
      const checked = command(['extension', 'check', packed.dir])
      expect(checked.code).not.toBe(0)
      expect(checked.err).toContain('it carries member types')
    }
  })

  test('an extension that brings none is checked and installed as before', async () => {
    const packed = pack([])
    expect(command(['extension', 'check', packed.dir]).out).not.toContain('Left out')
    const s = await site()
    const outcome = await (await localAdmin(s)).install(ACTOR, {
      name: packed.file,
      file: true,
      grant: [],
    })
    expect(outcome.content?.message).toBe('Its content was applied.')
  })

  test('the command line names them, and the site’s database has none of them', async () => {
    const packed = pack(ALL)
    const s = localSite('leaves-cli')
    dirs.push(s.dir)
    writeFileSync(join(s.dir, 'package.json'), '{ "name": "a-site" }\n')
    const done = cli(s, ['extension', 'install', packed.file, '--apply-content'])
    expect(done.code, done.err).toBe(0)
    expect(done.out).toContain(ALL_SAID)
    const after = await withSiteDb(s, rights)
    expect(after.groups.map(({ alias }) => alias)).not.toContain('probeWide')
    expect(after.languages).not.toContain('da-DK*')
    expect(after.workflows).toEqual([])
  })
})

describe(`by name (${dialectUnderTest})`, () => {
  test('on the site’s own machine', async () => {
    offer(ALL)
    const s = await site()
    const before = await rights(s.db)
    const outcome = await (await localAdmin(s)).install(ACTOR, { name: NAME, grant: [] })
    expect(outcome.content).toMatchObject({
      applied: true,
      message: `Its content was applied. ${ALL_SAID}`,
    })
    expect(await rights(s.db)).toEqual(before)
  })

  test('in the back office, by an administrator', async () => {
    offer(ALL)
    const s = await site()
    const before = await rights(s.db)
    const response = await s.h.post(`${BACKOFFICE}/crombolo/api/extensions/install`, {
      name: NAME,
      grant: [],
    })
    expect(response.status, await response.clone().text()).toBe(200)
    expect(await response.json()).toMatchObject({
      content: { applied: true, message: `Its content was applied. ${ALL_SAID}` },
    })
    expect(await rights(s.db)).toEqual(before)
    expect(await typeCame(s.db)).toBe(true)
  })

  test('over the remote, by somebody whose own group it names', async () => {
    offer([
      group('installers'),
      group('editor'),
      group('probeWide'),
      languagesFile('daDK'),
      workflowFile(),
    ])
    const s = await site()
    const who = await deployer(s.h)
    const before = await rights(s.db)
    const reads = async () => (await who.call(`${V1}/user-group?take=100`)).status
    expect(await reads()).toBe(403)
    const response = await who.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/installed`, {
        method: 'POST',
        headers: { cookie: who.cookie(), 'content-type': 'application/json' },
        body: JSON.stringify({ name: NAME, grant: [], applyContent: true }),
      }),
    )
    expect(response.status, await response.clone().text()).toBe(200)
    expect(await response.json()).toMatchObject({
      content: { applied: true, message: expect.stringContaining('(installers)') },
    })
    expect(await rights(s.db)).toEqual(before)
    expect(await reads()).toBe(403)
    expect(await typeCame(s.db)).toBe(true)
  })

  test('an upgrade that starts to carry them', async () => {
    offer([])
    const s = await site()
    const before = await rights(s.db)
    const admin = await localAdmin(s)
    const first = await admin.install(ACTOR, { name: NAME, grant: [] })
    expect(first.content?.message).toBe('Its content was applied.')
    offer([group('editor'), languagesFile('daDK'), workflowFile()], '2.0.0', false)
    const second = await admin.install(ACTOR, { name: NAME, version: '2.0.0', grant: [] })
    expect(second).toMatchObject({
      ok: true,
      dependency: { version: '2.0.0' },
      content: {
        applied: true,
        message: `Its content was applied. ${LEFT}${EDITOR}, ${LANGUAGES.replace(' and ', ', ')} and ${WORKFLOW}.`,
      },
    })
    expect(await rights(s.db)).toEqual(before)
    expect(filesOf(s.root)).toEqual([])
  })

  test('by the site’s host, said with what became of the job', async () => {
    offer(ALL)
    const dir = hostSite()
    dirs.push(dir)
    writeFiles(dir, { 'schema/schema.ts': SCHEMA_TS })
    const host = fakeHost()
    const registry = `http://localhost:${npm.port}`
    movesFiles(host, registry, dir)
    const h = await signedInServer({
      config: { ...hostConfig(dir, registry, host), schemaDir: join(dir, 'schema') },
      server: { hostTimes: { pollMs: 20, idleMs: 40, callMs: 200, silentMs: 150 } },
    })
    open.push(h)
    const before = await rights(h.server.db)
    const api = `${BACKOFFICE}/crombolo/api/extensions`
    const started = await h.post(`${api}/install`, { name: NAME, version: '1.0.0', grant: [] })
    expect(started.status, await started.clone().text()).toBe(200)
    let job: ExtensionJobView | undefined
    for (let i = 0; i < 400 && (!job || job.state === 'working'); i++) {
      await Bun.sleep(25)
      job = (await h.json<{ items: ExtensionJobView[] }>(`${api}/jobs`)).items[0]
    }
    expect(job).toMatchObject({ state: 'done', message: ALL_SAID })
    expect(await rights(h.server.db)).toEqual(before)
    expect(await typeCame(h.server.db)).toBe(true)
  })
})

describe(`a waiting extension imported from Changes (${dialectUnderTest})`, () => {
  test('brings its type into the workspace, and names what is left out', async () => {
    offer(ALL)
    const s = await site()
    await giveAdminsInstallCode(s.h)
    await (await localAdmin(s)).install(ACTOR, { name: NAME, grant: [], applyContent: false })
    await checkBundleContent(s.db, s.h.server.config, { bundle: NAME, expects: 'extension' })
    const before = await rights(s.db)
    const response = await s.h.post(
      `${BACKOFFICE}/crombolo/api/transfers/${empty.manifest.id}/import`,
      { editable: true },
    )
    const body = (await response.json()) as { workspace: { key: string }; notes: string[] }
    expect(body).toMatchObject({ ok: true, staged: true })
    expect(body.notes).toContain(ALL_SAID)
    const diff = await s.h.call(`${BACKOFFICE}/crombolo/api/workspaces/${body.workspace.key}/diff`)
    const files = [...(await diff.text()).matchAll(/"path":"([^"]+)"/g)].map((m) => m[1])
    expect(files).toContain(TYPE.path)
    expect(files.filter((path) => /user-groups|languages|workflows/i.test(path as string))).toEqual(
      [],
    )
    expect(await rights(s.db)).toEqual(before)
  })
})

describe(`whoever may not change a group (${dialectUnderTest})`, () => {
  test('changes none by a package that has one, and nothing else of it comes', async () => {
    const dir = pack([group('probeWide')], '1.0.0', 'site').dir
    const s = await site()
    const before = await rights(s.db)
    const ask = (mayChangeGroups: boolean) =>
      installBundleContent(s.db, s.h.server.config, {
        bundle: dir,
        backupTaken: true,
        firstContent: true,
        mayChangeGroups,
      })
    const refused = await ask(false)
    expect(refused.runId).toBeUndefined()
    expect(refused.problems.join()).toContain('taken only from an administrator')
    expect(await rights(s.db)).toEqual(before)
    expect(await typeCame(s.db)).toBe(false)
    expect((await ask(true)).runId).toBeDefined()
    expect((await rights(s.db)).groups.map(({ alias }) => alias)).toContain('probeWide')
  })
})
