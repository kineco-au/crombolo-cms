/**
 * Story 1119: what people who host Crombolo rely on of `contentImport()`, which they call in a
 * process beside the running servers. The rest of the list is tested where it is done:
 * `changes expect` in `expected-import.test.ts`, `changes stage --into` in `workspace-cli.test.ts`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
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
import { contentImport, type ImportStagerOptions, importStager } from '@crombolo/crombolo/host'
import {
  ChangeRepository,
  ContentTypeRepository,
  NodeRepository,
  type NodeRow,
  TransferRunRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { type ContentImportInput, exportSite, VERSION } from '@crombolo/server'
import { exportBundle, writeBundle, writeBundlePackage } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { deployment } from './support/deploying-site.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { schemaTs, writeFiles } from './support/schema-files.ts'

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
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

const S = "from '@crombolo/crombolo/schema'"
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000001119'
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HOST = { vouchedBy: 'host' } as const

const pageFiles = (alias: string): Record<string, string> => ({
  [`components/content-types/${alias}.type.ts`]: `import { pageType, textstring } ${S}

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  [`components/content-types/${alias}.tsx`]: `export default () => <main>${alias}</main>\n`,
})
/** Of a type here, or of types themselves. */
const workflowOf = (alias: string, type?: string): Record<string, string> => ({
  [`components/workflows/${alias}.ts`]: `import { workflow } ${S}
${type ? `import { ${type} } from '../content-types/${type}.type.ts'\n` : ''}
export const ${alias} = workflow({
  name: '${alias}',
  appliesTo: ${type ? `{ contentTypes: [${type}] }` : `{ kinds: ['types'] }`},
  stages: [{ alias: 'review', name: 'Review', approvers: ['admin'], sendBack: 'editor' }],
})
`,
})
const memberTypeOf = (alias: string): Record<string, string> => ({
  [`schema/member-types/${alias}.type.ts`]: `import { memberType } ${S}

export const ${alias} = memberType({ name: '${alias}', properties: {} })
`,
})
const groupOf = (alias: string): Record<string, string> => ({
  [`schema/user-groups/${alias}.ts`]: `import { userGroup } ${S}

export const ${alias} = userGroup({ name: '${alias}', sections: ['Umb.Section.Content'] })
`,
})

interface SiteOptions {
  type: string
  files?: Record<string, string>
  pages?: Array<{ name: string; title: string; id?: string }>
  version?: string
  config?: { mainWorkspaceOnly?: boolean; workflows?: boolean }
}

/** A site as its host runs it: nothing installed while it runs. */
async function site({ type, files = {}, pages = [], version, config = {} }: SiteOptions) {
  const root = temp('host-import')
  for (const dir of ['css', 'scripts', 'media', 'public'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, { 'schema/schema.ts': schemaTs(version), ...pageFiles(type), ...files })
  const h = await signedInServer({
    asksMain: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      publicDir: join(root, 'public'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      workspaces: true,
      runtimeInstalls: false,
      ...config,
    },
    keepDatabase: false,
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias(type))?.key as string
  const keys: string[] = []
  const make = async (main: Harness) => {
    for (const { name, title, id } of pages) {
      const made = await main.post(`${V1}/document`, {
        ...(id ? { id } : {}),
        documentType: { id: typeKey },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: title }],
        variants: [{ culture: null, segment: null, name }],
      })
      expect(made.status, await made.clone().text()).toBe(201)
      keys.push(made.headers.get('umb-generated-resource') as string)
    }
  }
  if (pages.length > 0) await inMain(h, make, { reason: 'Set up' })
  const { db } = h.server
  const roots = async () =>
    (
      await h.json<{ items: Array<{ variants: Array<{ name: string }> }> }>(
        `${V1}/tree/document/root?take=10`,
      )
    ).items.map((item) => item.variants[0]?.name)
  const titleOf = async (key: string) =>
    (
      await h.json<{ values: Array<{ alias: string; value: unknown }> }>(`${V1}/document/${key}`)
    ).values.find((v) => v.alias === 'title')?.value
  const has = (path: string) => existsSync(join(root, path))
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  /** The site as an import could change it: its files, its pages and its history. */
  const whole = async () => ({
    files: Object.fromEntries(
      ['schema', 'components', 'css', 'scripts', 'public'].flatMap((dir) =>
        readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name))
          .sort()
          .map((path) => [path.slice(root.length + 1), readFileSync(path, 'utf8')]),
      ),
    ),
    roots: await roots(),
    changes: (await new ChangeRepository(db).list()).items.map((c) => c.id),
  })
  const openWorkspaces = async () =>
    (await new WorkspaceRepository(db).all()).filter((w) => w.state === 'open').map((w) => w.name)
  return {
    h,
    db,
    root,
    config: h.server.config,
    keys,
    roots,
    titleOf,
    has,
    read,
    whole,
    openWorkspaces,
  }
}
type Site = Awaited<ReturnType<typeof site>>

const close = async (h: Harness) => {
  open.splice(open.indexOf(h), 1)
  await h.db.close()
}

/** A whole-site file: a page, its type and template, public files, and code a host builds itself. */
async function bundle(
  files: Record<string, string> = {},
  {
    code,
    ...options
  }: Partial<Parameters<typeof exportSite>[2]> & { code?: Record<string, string> } = {},
) {
  const from = await site({
    type: 'contentPage',
    files: {
      'css/site.css': 'body { color: red }\n',
      'public/robots.txt': 'User-agent: *\n',
      'public/icons/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n',
      ...files,
    },
    pages: [{ name: 'Home', title: 'From the file', id: HOME }],
  })
  const out = join(temp('host-file'), 'site.tgz')
  if (code)
    writeFileSync(
      out,
      await deployment(from.h, (all) => {
        for (const path of [...all.keys()]) if (path.startsWith('public/')) all.delete(path)
        for (const [path, text] of Object.entries(code)) all.set(`code/${path}`, text)
      }),
    )
  else await exportSite(from.db, from.config, { out, ...options })
  await close(from.h)
  return out
}

/** The host's own call, with installs on while it runs unless `installs` says otherwise. */
const imports = (
  { config }: Site,
  input: Omit<ContentImportInput, 'backupTaken'>,
  { installs = true }: { installs?: boolean } = {},
) => contentImport({ ...config, runtimeInstalls: installs }, { backupTaken: true, ...input }, HOST)

const REPLACE = {
  replace: 'replace',
  replaceFiles: true,
  resolveAll: 'take-bundle',
  publish: true,
  installTemplates: true,
} as const

/** The same, staged by a stager of the host's that makes a workspace and publishes it. */
async function staged(
  s: Site,
  input: Omit<ContentImportInput, 'backupTaken'>,
  asked: ImportStagerOptions = { publishes: true },
) {
  const stager = importStager(s.config, asked)
  try {
    return await imports(s, { ...input, stage: stager.stage })
  } finally {
    await stager.close()
  }
}

const EXISTING: SiteOptions = {
  type: 'article',
  files: { 'css/other.css': 'body { color: blue }\n', 'public/old.txt': 'old\n' },
  pages: [{ name: 'Old news', title: 'Old' }],
  config: { workflows: false },
}

/** The same, with a workflow over a type the file has too. */
const COVERED: SiteOptions = {
  ...EXISTING,
  files: { ...EXISTING.files, ...pageFiles('contentPage'), ...workflowOf('check', 'contentPage') },
  config: {},
}

/** What stands once the file's site is in the place of the other. */
async function expectReplaced(s: Site) {
  await s.h.server.poll()
  expect(await s.roots()).toEqual(['Home'])
  expect(await s.titleOf(HOME)).toBe('From the file')
  expect(await new ContentTypeRepository(s.db).byAlias('article')).toBeUndefined()
  expect({
    template: s.read('components/content-types/contentPage.tsx'),
    robots: s.read('public/robots.txt'),
    logo: s.has('public/icons/logo.svg'),
    css: s.has('css/site.css'),
    oldTemplate: s.has('components/content-types/article.tsx'),
    oldPublic: s.has('public/old.txt'),
    oldCss: s.has('css/other.css'),
  }).toEqual({
    template: 'export default () => <main>contentPage</main>\n',
    robots: 'User-agent: *\n',
    logo: true,
    css: true,
    oldTemplate: false,
    oldPublic: false,
    oldCss: false,
  })
}

describe(`the three calls of people who host (story 1119, ${dialectUnderTest})`, () => {
  for (const [how, installs, mainWorkspaceOnly] of [
    ['with installs on', true, false],
    ['with installs off', false, false],
    ['where Main takes changes only from a workspace', true, true],
  ] as const)
    test(`a site with content and no workflows is replaced whole in one call ${how}, and nothing is left in a workspace`, async () => {
      const file = await bundle()
      const s = await site({ ...EXISTING, config: { workflows: false, mainWorkspaceOnly } })
      const before = (await s.whole()).changes
      const result = await imports(s, { bundle: file, ...REPLACE }, { installs })
      expect(result.problems).toEqual([])
      expect(result.runId).toBeString()
      expect({ published: result.published, failures: result.publishFailures }).toEqual({
        published: 1,
        failures: [],
      })
      expect(result.staged).toBeUndefined()
      expect(result.provenance?.state).toBe('vouched')
      await expectReplaced(s)
      // One change, marked as replacing everything, is all that it is in the site's history.
      const now = (await s.whole()).changes
      expect(now.filter((id) => !before.includes(id))).toEqual([result.runId as string])
      expect(await s.openWorkspaces()).toEqual([])
      expect(s.config.runtimeInstalls).toBe(false)
    }, 60_000)

  test('the same with a stage of the host’s, which makes a workspace and publishes it', async () => {
    const file = await bundle()
    const s = await site({ ...EXISTING, config: { workflows: false, mainWorkspaceOnly: true } })
    const result = await staged(s, { bundle: file, ...REPLACE })
    expect(result.problems).toEqual([])
    expect(result.staged?.notSent).toBeUndefined()
    expect(result.staged?.publishedToMain?.changeId).toBeString()
    await expectReplaced(s)
    expect(await s.openWorkspaces()).toEqual([])
  }, 60_000)

  test('with that stage, one that a workflow covers is held for approval, and nothing is live', async () => {
    const file = await bundle()
    const s = await site(COVERED)
    await signInAsGroup(s.h, 'admin', 'approver@example.com')
    const result = await staged(s, { bundle: file, ...REPLACE })
    expect({ run: result.runId, notSent: result.staged?.notSent }).toEqual({
      run: undefined,
      notSent: undefined,
    })
    expect(result.staged?.request?.workflows).toEqual(['check'])
    expect(result.staged?.publishedToMain).toBeUndefined()
    expect(await s.roots()).toEqual(['Old news'])
    expect(s.has('public/old.txt')).toBe(true)
  }, 60_000)

  for (const has of ['nothing', 'content'] as const)
    test(`a first site that has ${has} is replaced as its first content, whatever a workflow covers`, async () => {
      const file = await bundle()
      const s = await site({
        ...COVERED,
        pages: has === 'content' ? COVERED.pages : [],
        config: { mainWorkspaceOnly: true },
      })
      const result = await imports(s, { bundle: file, ...REPLACE, firstContent: true })
      expect(result.problems).toEqual([])
      expect(result.runId).toBeString()
      expect({ staged: result.staged, published: result.published }).toEqual({
        staged: undefined,
        published: 1,
      })
      await s.h.server.poll()
      expect(await s.roots()).toEqual(['Home'])
      expect([s.has('public/robots.txt'), s.has('public/old.txt')]).toEqual([true, false])
      expect(await s.openWorkspaces()).toEqual([])
    }, 60_000)
})

describe(`what else a host’s import relies on (story 1119, ${dialectUnderTest})`, () => {
  test('a replace is refused, and changes nothing, where a workflow here names a type the file lacks', async () => {
    const file = await bundle()
    const s = await site({
      ...EXISTING,
      files: { ...EXISTING.files, ...workflowOf('check', 'article') },
    })
    const before = await s.whole()
    const result = await imports(s, { bundle: file, ...REPLACE })
    expect(result.runId).toBeUndefined()
    expect(result.problems.join()).toContain('article.type.ts, which this site does not have')
    expect(await s.whole()).toEqual(before)
  }, 60_000)

  test('a deploy is published at once, its public files with it', async () => {
    const file = await bundle()
    const s = await site({
      type: 'contentPage',
      config: { mainWorkspaceOnly: true, workflows: false },
    })
    const result = await staged(s, { bundle: file, publish: true, resolveAll: 'take-bundle' })
    expect(result.staged?.publishedToMain?.changeId).toBeString()
    expect(result.staged?.notStaged).toEqual([])
    await s.h.server.poll()
    expect(await s.roots()).toEqual(['Home'])
    expect(s.read('public/robots.txt')).toBe('User-agent: *\n')
  }, 60_000)

  test('a replace that fails part-way leaves pages, types and files as they were', async () => {
    const file = await bundle()
    const s = await site({
      ...EXISTING,
      pages: [...(EXISTING.pages ?? []), { name: 'Clash', title: 'Another type', id: HOME }],
    })
    await inMain(
      s.h,
      async (main) => {
        const binned = await main.put(`${V1}/document/${HOME}/move-to-recycle-bin`, {})
        expect(binned.status).toBe(200)
      },
      { accept: ['page-deleted'] },
    )
    const before = await s.whole()
    const result = await imports(s, { bundle: file, ...REPLACE })
    expect(result.runId).toBeUndefined()
    expect(result.check.outstanding.length).toBeGreaterThan(0)
    expect(await s.whole()).toEqual(before)
    expect(await new ContentTypeRepository(s.db).byAlias('contentPage')).toBeUndefined()
  }, 60_000)

  test('somebody publishing meanwhile leaves the site whole', async () => {
    const file = await bundle()
    const s = await site(EXISTING)
    const [old] = s.keys
    const opened = await s.h.post(WORKSPACES, { name: 'Meanwhile' })
    const { key } = (await opened.json()) as { key: string }
    const page = await s.h.json<Record<string, unknown>>(`${V1}/document/${old}`)
    const edited = await s.h.call(`${V1}/document/${old}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({
        ...page,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Meanwhile' }],
      }),
    })
    expect(edited.status, await edited.clone().text()).toBe(200)
    const [result, publish] = await Promise.all([
      imports(s, { bundle: file, ...REPLACE }),
      s.h.post(`${WORKSPACES}/${key}/publish`, {}),
    ])
    expect(result.runId).toBeString()
    expect([200, 409]).toContain(publish.status)
    await expectReplaced(s)
  }, 60_000)

  test('a replace asks nothing of a page changed here since', async () => {
    const file = await bundle()
    const s = await site({
      type: 'contentPage',
      pages: [{ name: 'Renamed here', title: 'Changed here', id: HOME }],
      config: { workflows: false },
    })
    const result = await imports(s, { bundle: file, ...REPLACE })
    expect({ run: typeof result.runId, asks: result.check.outstanding }).toEqual({
      run: 'string',
      asks: [],
    })
    expect(await s.titleOf(HOME)).toBe('From the file')
  }, 60_000)

  test('code a host builds itself is left as it is and named in the answer, and nothing restarts', async () => {
    const file = await bundle(
      {},
      {
        code: {
          'package.json': '{ "name": "elsewhere", "dependencies": {} }\n',
          'crombolo.config.ts': 'export default { siteName: "Elsewhere" }\n',
        },
      },
    )
    const own = {
      'package.json': '{ "name": "mine" }\n',
      'crombolo.config.ts': 'export default {}\n',
    }
    const s = await site({ ...EXISTING, files: { ...EXISTING.files, ...own } })
    const result = await imports(s, { bundle: file, ...REPLACE })
    expect(result.bundle.carriesCode).toBe(true)
    expect(result.code).toBeUndefined()
    expect(result.notStaged).toEqual(['code/crombolo.config.ts', 'code/package.json'])
    expect(Object.keys(own).map((path) => s.read(path))).toEqual(Object.values(own))
    // Where these differ, servers running before it are to be restarted.
    expect(result.schema?.after).not.toBe(result.schema?.before)
    expect(await s.roots()).toEqual(['Home'])
    const again = await imports(s, { bundle: file, ...REPLACE })
    expect(again.runId).toBeString()
    expect(again.schema?.after).toBe(again.schema?.before)
  }, 60_000)

  test('the answer counts what it checked', async () => {
    const file = await bundle()
    const s = await site(EXISTING)
    const result = await imports(s, { bundle: file, ...REPLACE })
    expect(result).toMatchObject({
      runId: expect.any(String),
      published: 1,
      publishFailures: [],
      problems: [],
      backup: { kind: expect.any(String) },
    })
    expect(
      Object.values(result.check.counts).reduce((sum, n) => sum + Number(n), 0),
    ).toBeGreaterThan(0)
  }, 60_000)

  test('into a workspace that is named, with keepEdits, nothing is live and what was left out is said', async () => {
    const file = await bundle()
    const s = await site({ type: 'contentPage', config: { workflows: false } })
    const result = await staged(
      s,
      { bundle: file, publish: true, resolveAll: 'take-bundle', keepEdits: true },
      { workspace: 'From the laptop' },
    )
    expect(result.runId).toBeUndefined()
    expect(result.staged?.workspace.name).toBe('From the laptop')
    expect(result.edits ?? result.staged?.edits).toMatchObject({ opened: true, kept: [] })
    expect(result.staged?.notStaged).toEqual([])
    expect(s.has('public/robots.txt')).toBe(false)
    expect(await s.roots()).toEqual([])
    expect(await s.openWorkspaces()).toEqual(['From the laptop'])
  }, 60_000)

  test('an extension’s content is live at once, before any server runs the extension', async () => {
    const from = await site({
      type: 'contentPage',
      pages: [{ name: 'Shop', title: 'Shop', id: HOME }],
    })
    const node = (await new NodeRepository(from.db).byKey(HOME)) as NodeRow
    const { set } = await exportBundle(from.db, {
      roots: [node],
      asGiven: [HOME],
      descendants: false,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'source',
      nodeId: 'source',
    })
    const dir = temp('host-extension')
    for (const each of writeBundlePackage(writeBundle(set, undefined, []), {
      name: '@acme/shop',
      version: '1.0.0',
      id: 'shop',
      label: 'Shop',
      peerRange: `^${VERSION}`,
      bundleType: 'extension',
      private: false,
    })) {
      const path = join(dir, each.path)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, each.bytes ?? (each.text as string))
    }
    await close(from.h)
    const s = await site({
      type: 'contentPage',
      config: { workflows: false, mainWorkspaceOnly: true },
    })
    const result = await imports(s, { bundle: dir, expects: 'extension', publish: true })
    expect(result.problems).toEqual([])
    expect({ published: result.published, staged: result.staged }).toEqual({
      published: 1,
      staged: undefined,
    })
    expect(await s.roots()).toEqual(['Shop'])
  }, 60_000)

  test('a file the host vouches for is recorded so, and an older one is taken only when asked', async () => {
    const pack = { name: '@acme/site' }
    const older = await bundle({}, { package: { ...pack, version: '1.0.0' } })
    const newer = await bundle({}, { package: { ...pack, version: '2.0.0' } })
    const s = await site(EXISTING)
    const first = await imports(s, { bundle: newer, ...REPLACE })
    const run = await new TransferRunRepository(s.db).byId(first.runId as string)
    expect(run?.signedBy).toBe('host')
    const refused = await imports(s, { bundle: older, ...REPLACE })
    expect(refused.runId).toBeUndefined()
    expect(refused.problems.join()).toContain('older than 2.0.0')
    const taken = await imports(s, { bundle: older, ...REPLACE, allowDowngrade: true })
    expect({ problems: taken.problems, run: typeof taken.runId }).toEqual({
      problems: [],
      run: 'string',
    })
  }, 90_000)

  test('a sealed file is opened with its passphrase, and refused without it', async () => {
    const passphrase = 'a long passphrase for the host'
    const file = await bundle({}, { sealContent: true, passphrase })
    const s = await site(EXISTING)
    const before = await s.whole()
    expect(imports(s, { bundle: file, ...REPLACE })).rejects.toThrow('This bundle is encrypted')
    expect(await s.whole()).toEqual(before)
    const result = await imports(s, { bundle: file, ...REPLACE, passphrase })
    expect(result.problems).toEqual([])
    await expectReplaced(s)
  }, 60_000)
})

describe(`what a replace leaves as it is here (${dialectUnderTest})`, () => {
  const replaced = async (theirs: Record<string, string>, mine: Record<string, string>) => {
    const file = await bundle(theirs)
    const s = await site({ ...EXISTING, files: { ...EXISTING.files, ...mine } })
    const result = await imports(s, { bundle: file, ...REPLACE })
    expect(result.problems).toEqual([])
    return s
  }

  test('its workflows', async () => {
    const s = await replaced(workflowOf('sign', 'contentPage'), workflowOf('check'))
    expect(s.has('components/workflows/check.ts')).toBe(true)
    expect(s.has('components/workflows/sign.ts')).toBe(false)
  }, 60_000)

  test('its member types', async () => {
    const s = await replaced(memberTypeOf('theirs'), memberTypeOf('mine'))
    expect(s.has('schema/member-types/mine.type.ts')).toBe(true)
    expect(s.has('schema/member-types/theirs.type.ts')).toBe(false)
  }, 60_000)

  test('its user groups', async () => {
    const s = await replaced(groupOf('theirs'), groupOf('mine'))
    expect(s.has('schema/user-groups/mine.ts')).toBe(true)
    expect(s.has('schema/user-groups/theirs.ts')).toBe(false)
  }, 60_000)
})
