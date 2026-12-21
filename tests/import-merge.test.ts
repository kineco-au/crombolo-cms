/**
 * Story 700: under Main merge-only, an import asked to merge (`merge: true`, `--merge`) is
 * staged and, when nothing in it is covered, merged at once as its importer, with its choices
 * on the change; a covered one is sent as before; one whose importer lacks the import's rights
 * is left, saying why; without merge-only it changes nothing. Through the exported stager.
 * Story 707: a staged import and its stager share one database pool.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { contentImport, importStager } from '@crombolo/cli'
import * as data from '@crombolo/data'
import { ChangeRepository, ContentTypeRepository, WorkspaceRepository } from '@crombolo/data'
import { exportSite, type MergeChoice, type ServerBundle } from '@crombolo/server'
import { siteDeclaring } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  giveAdminsInstallCode,
  type Harness,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  key: '6f1d3c2a-0167-4a1e-9b2f-1c0d70000001',
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export const pageCheck = workflow({
  name: 'Page check',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'review', name: 'Review', approvers: ['admin'], sendBack: 'editor' }],
})
`

const RELEASE: MergeChoice = {
  key: 'release',
  label: 'Release',
  options: [
    { key: 'now', label: 'Publish now' },
    { key: 'wait', label: 'Wait for the next release' },
  ],
  default: 'now',
}
const NOTIFY: MergeChoice = {
  key: 'notify',
  label: 'Tell subscribers',
  options: [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  default: 'no',
}

/** A server on a site of its own, with the page type, and the workflow where asked. */
async function site(
  name: string,
  config: {
    mainMergeOnly?: boolean
    workflow?: boolean
    mergeChoices?: MergeChoice[]
    files?: Record<string, string>
  } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = siteDeclaring(name, {
    'releases-bundle': {
      json: { crombolo: { id: 'releases', server: 'releases', permissions: {} } },
    },
  })
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    ...(config.workflow ? { 'components/workflows/pageCheck.ts': WORKFLOW } : {}),
    ...config.files,
  })
  const releases = {
    id: 'releases',
    section: 'settings',
    capabilities: [],
    mergeChoices: [RELEASE, NOTIFY],
  } as unknown as ServerBundle
  const h = await signedInServer({
    server: { asBefore669: true },
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      workspaces: true,
      bundles: [releases],
      ...(config.mainMergeOnly ? { mainMergeOnly: true } : {}),
      ...(config.mergeChoices ? { mergeChoices: config.mergeChoices } : {}),
    },
    keepDatabase: false,
  })
  open.push(h)
  return h
}

/** A whole-site file holding one published page, Home, from a site of its own. */
async function bundle(): Promise<string> {
  const making = await site('import-merge-making')
  const made = await making.post(`${V1}/document`, {
    documentType: {
      id: (await new ContentTypeRepository(making.server.db).byAlias('contentPage'))?.key,
    },
    template: null,
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'From the bundle' }],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const key = made.headers.get('umb-generated-resource') as string
  const published = await making.put(`${V1}/document/${key}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  expect(published.status, await published.clone().text()).toBe(200)
  const out = join(mkdtempSync(join(process.cwd(), 'output', 'import-merge-file-')), 'site.tgz')
  dirs.push(join(out, '..'))
  await exportSite(making.server.db, making.server.config, { out })
  open.splice(open.indexOf(making), 1)
  await making.db.close()
  return out
}

const roots = async (h: Harness) =>
  (
    await h.json<{ items: Array<{ variants: Array<{ name: string }> }> }>(
      `${V1}/tree/document/root?take=10`,
    )
  ).items.map((item) => item.variants[0]?.name)

/** The file imported through the exported stager, as asked; on `server` when given one. */
async function imported(
  h: Harness,
  out: string,
  asked: Parameters<typeof importStager>[1],
  server?: Harness['server'],
) {
  const stager = importStager(h.server.config, asked)
  try {
    return await contentImport(h.server.config, {
      bundle: out,
      publish: true,
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      stage: stager.stage,
      ...(server ? { server } : {}),
    })
  } finally {
    await stager.close()
  }
}

describe(`an import merged at once under Main merge-only (story 700, ${dialectUnderTest})`, () => {
  test('nothing covered: merged as its importer, its choices on the change', async () => {
    const out = await bundle()
    const h = await site('import-merge', { mainMergeOnly: true })
    const result = await imported(h, out, {
      merge: true,
      choices: { 'releases.release': 'wait' },
    })
    expect(result.staged).toBeTruthy()
    const staged = result.staged as NonNullable<typeof result.staged>
    expect(staged.request).toBeNull()
    expect(staged.notSent).toBeUndefined()
    expect(staged.merged?.changeId).toBeTruthy()
    expect(await roots(h)).toContain('Home')
    const change = await new ChangeRepository(h.server.db).byId(staged.merged?.changeId as string)
    expect(change?.choices?.map((c) => [c.key, c.option, c.default])).toEqual([
      ['releases.release', 'wait', false],
      ['releases.notify', 'no', true],
    ])
    const workspace = await new WorkspaceRepository(h.server.db).byKey(staged.workspace.key)
    expect(workspace?.state).not.toBe('open')
    const audit = await h.server.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('action', '=', 'Merge')
      .execute()
    expect(audit.map((a) => String(a.detail)).join('\n')).toContain('as it was imported')
  }, 90_000)

  test('anything covered: sent for approval as without it', async () => {
    const out = await bundle()
    const h = await site('import-merge-covered', { mainMergeOnly: true, workflow: true })
    const result = await imported(h, out, { server: h.server, merge: true })
    expect(result.staged).toMatchObject({ request: { workflows: ['Page check'] } })
    expect(result.staged?.merged).toBeUndefined()
    expect(await roots(h)).not.toContain('Home')
  }, 90_000)

  test('an importer without the import’s rights: left in its workspace, saying why', async () => {
    const out = await bundle()
    const h = await site('import-merge-refused', { mainMergeOnly: true })
    open.push(await signInAsGroup(h, 'editor', 'editor@example.com'))
    const result = await imported(h, out, {
      server: h.server,
      merge: true,
      owner: 'editor@example.com',
      editable: true,
    })
    const staged = result.staged as NonNullable<typeof result.staged>
    expect(staged.merged).toBeUndefined()
    expect(staged.request).toBeNull()
    expect(staged.notSent?.message).toBe('You may not make every change it holds.')
    expect(staged.notSent?.items).toEqual([
      'This needs "Apply changes from another copy of the site".',
    ])
    expect(await roots(h)).not.toContain('Home')
    const workspace = await new WorkspaceRepository(h.server.db).byKey(staged.workspace.key)
    expect(workspace?.state).toBe('open')
    // Opened to work in once it was left, as asked.
    expect(workspace?.stagedAsCame).toBe(false)
  }, 90_000)

  test('without merge-only it changes nothing: written to Main as always', async () => {
    const out = await bundle()
    const h = await site('import-merge-off')
    const result = await imported(h, out, { server: h.server, merge: true })
    expect(result.staged).toBeUndefined()
    expect(result.runId).toBeTruthy()
    expect(await roots(h)).toContain('Home')
  }, 90_000)
})

describe(`an import's staged workspace with the site's own choice (story 702, ${dialectUnderTest})`, () => {
  test('importStager takes it, after the extension’s, and it is on the change', async () => {
    const out = await bundle()
    const h = await site('import-merge-site-choice', {
      mainMergeOnly: true,
      mergeChoices: [{ ...RELEASE, key: 'when' }],
    })
    const refused = imported(h, out, { merge: true, choices: { 'site.colour': 'red' } })
    await expect(refused).rejects.toThrow('There is no choice called "site.colour".')
    const result = await imported(h, out, {
      merge: true,
      choices: { 'site.when': 'wait' },
    })
    const staged = result.staged as NonNullable<typeof result.staged>
    const change = await new ChangeRepository(h.server.db).byId(staged.merged?.changeId as string)
    expect(change?.choices?.map((c) => [c.key, c.option, c.default])).toEqual([
      ['releases.release', 'now', true],
      ['releases.notify', 'no', true],
      ['site.when', 'wait', false],
    ])
  }, 90_000)
})

/** The most databases `work` holds open at once, counting each one it opens. */
async function databasesHeldBy<T>(work: () => Promise<T>): Promise<{ result: T; most: number }> {
  const connect = data.connect
  let open = 0
  let most = 0
  const spy = spyOn(data, 'connect').mockImplementation(async (options) => {
    const db = await connect(options)
    open += 1
    most = Math.max(most, open)
    const close = db.close.bind(db)
    let closed = false
    db.close = async () => {
      if (!closed) open -= 1
      closed = true
      await close()
    }
    return db
  })
  try {
    return { result: await work(), most }
  } finally {
    spy.mockRestore()
  }
}

describe(`a staged import's one database pool (story 707, ${dialectUnderTest})`, () => {
  test('a staged import holds no more databases at once than an unstaged one', async () => {
    const out = await bundle()
    const plain = await site('import-pool-plain')
    const unstaged = await databasesHeldBy(() => imported(plain, out, { merge: true }))
    expect(unstaged.result.staged).toBeUndefined()
    expect(unstaged.most).toBe(1)

    const h = await site('import-pool-staged', { mainMergeOnly: true })
    const staged = await databasesHeldBy(() => imported(h, out, { merge: true }))
    expect(staged.result.staged?.merged?.changeId).toBeTruthy()
    expect(staged.most).toBeLessThanOrEqual(unstaged.most)
  }, 120_000)

  test('a host sharing its server with the import and its stager opens no other, and it stays open', async () => {
    const out = await bundle()
    const h = await site('import-pool-shared', { mainMergeOnly: true })
    const close = spyOn(h.server, 'close')
    const shared = await databasesHeldBy(() => imported(h, out, { merge: true }, h.server))
    expect(shared.result.staged?.merged?.changeId).toBeTruthy()
    expect(shared.most).toBe(0)
    const both = await databasesHeldBy(() =>
      imported(h, out, { server: h.server, merge: true }, h.server),
    )
    expect(both.result.staged).toBeDefined()
    expect(both.most).toBe(0)
    expect(close).not.toHaveBeenCalled()
    expect(await roots(h)).toContain('Home')
  }, 120_000)

  test("the stager's close() closes only the server it made", async () => {
    const h = await site('import-pool-close')
    const given = importStager(h.server.config, { server: h.server })
    const closeGiven = spyOn(h.server, 'close')
    expect(await given.server()).toBe(h.server)
    await given.close()
    expect(closeGiven).not.toHaveBeenCalled()

    const own = importStager(h.server.config)
    const made = await own.server()
    expect(made).not.toBe(h.server)
    expect(await own.server()).toBe(made)
    const closeMade = spyOn(made, 'close')
    await own.close()
    expect(closeMade).toHaveBeenCalledTimes(1)
    expect(closeGiven).not.toHaveBeenCalled()
  }, 120_000)
})

describe(`an import bringing a type and the pages nested under it (story 709, ${dialectUnderTest})`, () => {
  const SECTION = '6b2f1f0e-3c1d-4a8e-9f00-000000000709'
  const SECTION_TS = `import { pageType } from '@crombolo/crombolo/schema'

export const section = pageType({
  key: '${SECTION}',
  name: 'Section',
  allowAtRoot: true,
  get allowChildren() {
    return [section]
  },
})
`
  const ok = async (response: Response, status = 200) =>
    expect(response.status, await response.clone().text()).toBe(status)
  const names = async (h: Harness, parent: string | null) =>
    (
      await h.json<{ items: Array<{ variants: Array<{ name: string }> }> }>(
        parent
          ? `${V1}/tree/document/children?parentId=${parent}&skip=0&take=100`
          : `${V1}/tree/document/root?skip=0&take=100`,
      )
    ).items.map((item) => item.variants[0]?.name)

  /** A whole-site file holding Section and P, with B, A and C under it in that order. */
  async function sectionFile(): Promise<{ out: string; p: string }> {
    const making = await site('import-merge-section-making', {
      files: {
        'components/content-types/section.type.ts': SECTION_TS,
        'components/content-types/section.tsx': 'export default () => <main />\n',
      },
    })
    const page = async (name: string, parent: string | null) => {
      const made = await making.post(`${V1}/document`, {
        documentType: { id: SECTION },
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      await ok(made, 201)
      const key = made.headers.get('umb-generated-resource') as string
      await ok(
        await making.put(`${V1}/document/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        }),
      )
      return key
    }
    const p = await page('P', null)
    const c = await page('C', null)
    const a = await page('A', p)
    const b = await page('B', p)
    await ok(
      await making.put(`${V1}/document/sort`, {
        parent: { id: p },
        sorting: [
          { id: b, sortOrder: 0 },
          { id: a, sortOrder: 1 },
        ],
      }),
    )
    await ok(await making.put(`${V1}/document/${c}/move`, { target: { id: p } }))
    expect(await names(making, p)).toEqual(['B', 'A', 'C'])
    const out = join(mkdtempSync(join(process.cwd(), 'output', 'import-merge-file-')), 'site.tgz')
    dirs.push(join(out, '..'))
    await exportSite(making.server.db, making.server.config, { out })
    open.splice(open.indexOf(making), 1)
    await making.db.close()
    return { out, p }
  }

  test('staged into a workspace and merged at once, the pages are in their places and order', async () => {
    const { out, p } = await sectionFile()
    const h = await site('import-merge-section', { mainMergeOnly: true })
    await giveAdminsInstallCode(h)
    const stager = importStager(h.server.config, { merge: true })
    try {
      const result = await contentImport(h.server.config, {
        bundle: out,
        publish: true,
        backupTaken: true,
        stage: stager.stage,
      })
      const staged = result.staged as NonNullable<typeof result.staged>
      expect(staged.notSent, JSON.stringify(staged.notSent)).toBeUndefined()
      expect(staged.merged?.changeId).toBeTruthy()
    } finally {
      await stager.close()
    }
    expect(await names(h, null)).toEqual(['P'])
    expect(await names(h, p)).toEqual(['B', 'A', 'C'])
  }, 90_000)
})
