/**
 * Main takes changes only from a workspace (`CROMBOLO_MAIN_WORKSPACE_ONLY`, after story 670): every direct
 * write to Main is refused, as if a workflow covered it, administrators included, on every
 * route; the change is made in a workspace and reaches Main by its merge. A workspace no
 * workflow covers merges directly; one a workflow covers still waits for approval.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  DOCUMENT_WRITE_OPERATIONS,
  ELEMENT_WRITE_OPERATIONS,
  MEDIA_WRITE_OPERATIONS,
} from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { SYSTEM_CONTENT_TYPE_KEYS, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ChangeRepository,
  ContentTypeRepository,
  connect,
  type Db,
  DocumentRepository,
  UserGroupRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  loadConfig,
  REMOTE_API_PATH,
  retiredSettingAdvice,
} from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PLUGIN = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${PLUGIN}/workspaces`
const TITLE = 'Main takes changes only from a workspace'
const WORDS = 'Main takes changes only from a workspace: make this change in one.'
const REASON = {
  'crombolo-without-approval': 'true',
  'crombolo-without-approval-reason': 'launch day',
}

const pageType = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const LEGAL = `import { userGroup } from '@crombolo/crombolo/schema'

export const legal = userGroup({ name: 'legal', sections: ['site'] })
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  stages: [{ alias: 'legal', approvers: ['legal'] }],
})
`

interface Problem {
  title: string
  detail?: string
  operationStatus?: string
  covered?: {
    workflow?: string
    workspaceOnly?: boolean
    page: string
    kind?: string
    mayOverride?: boolean
    maySkip?: boolean
  }
}

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

async function site(options: { workspaceOnly: boolean; workflow?: boolean; leftover?: object }) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'main-merge-only-'))
  made.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/user-groups/legal.ts': LEGAL,
    'css/site.css': 'body { color: black; }\n',
    'components/content-types/policy.type.ts': pageType('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': pageType('note', 'Note')
      .replace('return [note]', 'return [note, policy]')
      .replace('\n\n', "\nimport { policy } from './policy.type.ts'\n\n"),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    ...(options.workflow ? { 'components/workflows/signOff.ts': WORKFLOW } : {}),
  })
  const admin = await signedInServer({
    writesMain: '1119',
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      mainWorkspaceOnly: options.workspaceOnly,
      ...options.leftover,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(admin)
  const groups = new UserGroupRepository(admin.server.db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  expect(
    await groups.save({
      ...writer,
      key: ((await groups.byAlias('legal'))?.key as string) ?? crypto.randomUUID(),
      alias: 'legal',
      name: 'legal',
      sections: [...writer.sections],
    }),
  ).toBe('saved')
  const types = new ContentTypeRepository(admin.server.db)
  const typeKey = async (alias: string) => (await types.byAlias(alias))?.key as string
  const policyType = await typeKey('policy')
  const noteType = await typeKey('note')
  const call = (
    who: Harness,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    who.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const inside = (workspace: string) => ({ 'crombolo-workspace': workspace })
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const newPage = (name: string, type = noteType, parent: string | null = null) => ({
    documentType: { id: type },
    template: null,
    parent: parent ? { id: parent } : null,
    values: values(`${name} text`),
    variants: [{ culture: null, segment: null, name }],
  })
  const workspace = async (name: string, who = admin) => {
    const answer = await call(who, 'POST', WORKSPACES, { name })
    expect(answer.status, await answer.clone().text()).toBe(201)
    return ((await answer.json()) as { key: string }).key
  }
  /** Pages made in a workspace, its key and theirs. */
  const staged = async (
    pages: Array<{ name: string; type?: string; parent?: string }>,
    who = admin,
  ): Promise<{ space: string; keys: string[] }> => {
    const space = await workspace(`Make ${crypto.randomUUID().slice(0, 8)}`, who)
    const keys: string[] = []
    for (const page of pages) {
      const answer = await call(
        who,
        'POST',
        `${V1}/document`,
        newPage(page.name, page.type, page.parent ?? null),
        inside(space),
      )
      expect(answer.status, await answer.clone().text()).toBe(201)
      const key = answer.headers.get('umb-generated-resource') as string
      keys.push(key)
    }
    return { space, keys }
  }
  const merge = (space: string, who = admin) =>
    call(who, 'POST', `${WORKSPACES}/${space}/publish`, {})
  /** Pages no workflow covers, made in a workspace and merged straight into Main. */
  const merged = async (...pages: Array<{ name: string; parent?: string }>) => {
    const { space, keys } = await staged(pages)
    const answer = await merge(space)
    expect(answer.status, await answer.clone().text()).toBe(200)
    return keys
  }
  const inMain = async (key: string) => (await admin.call(`${V1}/document/${key}`)).status === 200
  const body = async (key: string) =>
    (
      await admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
        `${V1}/document/${key}`,
      )
    ).values.find((v) => v.alias === 'body')?.value
  return {
    admin,
    root,
    call,
    inside,
    values,
    newPage,
    workspace,
    staged,
    merge,
    merged,
    inMain,
    body,
    policyType,
  }
}

const refusedAsMergeOnly = async (answer: Response, label: string, workflow?: string) => {
  expect(answer.status, `${label}: ${await answer.clone().text()}`).toBe(409)
  const problem = (await answer.json()) as Problem
  expect(problem.title, label).toBe(TITLE)
  expect(problem.detail, label).toBe(WORDS)
  expect(problem.operationStatus, label).toBe('Covered')
  expect(problem.covered?.workspaceOnly, label).toBe(true)
  // Story 703: a workflow covering it too is named, for the prompt to say why.
  expect(problem.covered?.workflow, label).toBe(workflow)
  expect(problem.covered?.mayOverride, label).toBeUndefined()
  expect(problem.covered?.maySkip, label).toBeUndefined()
  return problem
}

type Writes = Record<string, { body?: unknown; id?: string } | { exempt: string }>

/** Each write of the list, as the back office sends it, refused where it is not exempt. */
async function walk(admin: Harness, writes: Writes, key: string, expected: ReadonlySet<string>) {
  expect(Object.keys(writes).sort()).toEqual([...expected].sort())
  const operations = listOperations(loadSpec())
  for (const [id, write] of Object.entries(writes)) {
    if ('exempt' in write) continue
    const operation = operations.find((o) => o.operationId === id)
    if (!operation) throw new Error(`${id} is not in the API`)
    const path = operation.path
      .replace('/umbraco/management/api/v1', V1)
      .replace('{id}', write.id ?? key)
    const answer = await admin.call(path, {
      method: operation.method.toUpperCase(),
      headers: { 'content-type': 'application/json' },
      ...(write.body === undefined ? {} : { body: JSON.stringify(write.body) }),
    })
    await refusedAsMergeOnly(answer, id)
  }
}

describe(`the setting (${dialectUnderTest})`, () => {
  test('is off unless set, read from CROMBOLO_MAIN_WORKSPACE_ONLY or mainWorkspaceOnly', () => {
    const env = Bun.env as Record<string, string | undefined>
    const before = env.CROMBOLO_MAIN_WORKSPACE_ONLY
    try {
      delete env.CROMBOLO_MAIN_WORKSPACE_ONLY
      expect(loadConfig({}).mainWorkspaceOnly).toBe(false)
      expect(
        loadConfig({ mainWorkspaceOnly: true } as Partial<CromboloConfig>).mainWorkspaceOnly,
      ).toBe(true)
      env.CROMBOLO_MAIN_WORKSPACE_ONLY = 'true'
      expect(loadConfig({}).mainWorkspaceOnly).toBe(true)
      env.CROMBOLO_MAIN_WORKSPACE_ONLY = 'false'
      expect(loadConfig({}).mainWorkspaceOnly).toBe(false)
    } finally {
      if (before === undefined) delete env.CROMBOLO_MAIN_WORKSPACE_ONLY
      else env.CROMBOLO_MAIN_WORKSPACE_ONLY = before
    }
  })

  test('a site still setting what story 670 retired is pointed at it', () => {
    expect(retiredSettingAdvice('CROMBOLO_WORKSPACES_REQUIRED')).toBe(
      'set CROMBOLO_MAIN_WORKSPACE_ONLY in its place',
    )
    expect(retiredSettingAdvice('workspacesRequired (crombolo.config.ts)')).toBe(
      'set mainWorkspaceOnly in its place',
    )
  })
})

describe(`Main takes changes only from a workspace (${dialectUnderTest})`, () => {
  test('every Management API document write is refused in Main, administrators included', async () => {
    const s = await site({ workspaceOnly: true })
    const [key, other] = (await s.merged({ name: 'One' }, { name: 'Two' })) as [string, string]
    // Pages below one, for sorting them.
    await s.merged({ name: 'Child b', parent: other }, { name: 'Child a', parent: other })
    const versions = await s.admin.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-version?documentId=${key}&skip=0&take=10`,
    )
    const version = versions.items[0]?.id as string
    const update = {
      template: null,
      values: s.values('changed'),
      variants: [{ culture: null, segment: null, name: 'One' }],
    }
    const access = {
      loginDocument: { id: other },
      errorDocument: { id: other },
      memberUserNames: [],
      memberGroupNames: ['Members'],
    }
    const bin = { exempt: 'the recycle bin is kept in Main alone' }
    const writes: Writes = {
      PostDocument: { body: s.newPage('Another') },
      PutDocumentById: { body: update },
      PatchDocumentByIdPatch: {
        body: { operations: [{ op: 'replace', path: '/values/0/value', value: 'patched' }] },
      },
      PostDocumentCreateAndPublish: { body: s.newPage('Another') },
      PutDocumentByIdUpdateAndPublish: {
        body: { ...update, publishSchedules: [{ culture: null }] },
      },
      PutDocumentByIdPublish: { body: { publishSchedules: [{ culture: null }] } },
      PutDocumentByIdUnpublish: { body: { cultures: null } },
      PutDocumentByIdPublishWithDescendants: {
        body: { cultures: [], includeUnpublishedDescendants: true },
      },
      PutDocumentByIdMoveToRecycleBin: {},
      DeleteDocumentById: {},
      PutDocumentByIdMove: { body: { target: { id: other } } },
      PostDocumentByIdCopy: { body: { target: { id: other }, includeDescendants: false } },
      PutDocumentSort: {
        body: {
          parent: null,
          sorting: [
            { id: other, sortOrder: 0 },
            { id: key, sortOrder: 1 },
          ],
        },
      },
      PutDocumentByIdSortChildren: { id: other, body: { field: 'Name', direction: 'Descending' } },
      PutDocumentRootSortChildren: { body: { field: 'Name', direction: 'Descending' } },
      PostDocumentVersionByIdRollback: { id: version },
      PostDocumentByIdPublicAccess: { body: access },
      PutDocumentByIdPublicAccess: { body: access },
      DeleteDocumentByIdPublicAccess: {},
      PutDocumentByIdDomains: { exempt: "a page's domains are the site's, not its content" },
      DeleteRecycleBinDocumentById: bin,
      DeleteRecycleBinDocument: bin,
      PutRecycleBinDocumentByIdRestore: bin,
    }
    await walk(s.admin, writes, key, DOCUMENT_WRITE_OPERATIONS)
    expect(await s.body(key)).toBe('One text')
    const still = await s.admin.json<{ variants: Array<{ state: string }> }>(
      `${V1}/document/${key}`,
    )
    expect(still.variants[0]?.state).toBe('Published')
  })

  test('no reason or skip gets a write past it; an editor is refused the same; a workspace takes it', async () => {
    const s = await site({ workspaceOnly: true })
    const [key] = (await s.merged({ name: 'Terms' })) as [string]
    const update = {
      template: null,
      values: s.values('new words'),
      variants: [{ culture: null, segment: null, name: 'Terms' }],
    }
    const problem = await refusedAsMergeOnly(
      await s.call(s.admin, 'PUT', `${V1}/document/${key}`, update),
      'save',
    )
    expect(problem.covered?.page).toBe('Terms')
    await refusedAsMergeOnly(
      await s.call(s.admin, 'PUT', `${V1}/document/${key}`, update, REASON),
      'save with a reason',
    )
    await refusedAsMergeOnly(
      await s.call(s.admin, 'PUT', `${V1}/document/${key}`, update, {
        'crombolo-without-approval': 'true',
      }),
      'save skipping',
    )
    const editor = await signInAsGroup(s.admin, 'editor')
    open.push(editor)
    await refusedAsMergeOnly(
      await s.call(editor, 'POST', `${V1}/document`, s.newPage('Mine')),
      'an editor',
    )
    const space = await s.workspace('Terms')
    const saved = await s.call(s.admin, 'PUT', `${V1}/document/${key}`, update, s.inside(space))
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(await s.body(key)).toBe('Terms text')
    expect((await s.merge(space)).status).toBe(200)
    expect(await s.body(key)).toBe('new words')
  })

  test('every media and Library write is refused in Main, or exempt for its reason', async () => {
    const s = await site({ workspaceOnly: false })
    const call = (method: string, path: string, body?: unknown) =>
      s.call(s.admin, method, path, body)
    const created = async (answer: Response) => {
      expect(answer.status, await answer.clone().text()).toBe(201)
      return answer.headers.get('umb-generated-resource') as string
    }
    const folder = (name: string) => ({
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const menu = (name: string, parent: string | null = null) => ({
      documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
      parent: parent ? { id: parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    // Made while the setting is off, then turned on: the walk is of Main as it then stands.
    const one = await created(await call('POST', `${V1}/media`, folder('One')))
    const two = await created(await call('POST', `${V1}/media`, folder('Two')))
    const box = await created(
      await call('POST', `${V1}/element/folder`, { name: 'Menus', parent: null }),
    )
    const other = await created(
      await call('POST', `${V1}/element/folder`, { name: 'Old', parent: null }),
    )
    const element = await created(await call('POST', `${V1}/element`, menu('Main', box)))
    s.admin.server.config.mainWorkspaceOnly = true
    const update = (name: string) => ({
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const bin = { exempt: 'the recycle bin is kept in Main alone' }
    const folders = { exempt: 'Main takes them (story 906, every-change-has-a-place.test.ts)' }
    await walk(
      s.admin,
      {
        PostMedia: { body: folder('Three') },
        PutMediaById: { body: update('Renamed') },
        DeleteMediaById: {},
        PutMediaByIdMoveToRecycleBin: {},
        PutMediaByIdMove: { body: { target: { id: two } } },
        PutMediaSort: {
          body: {
            parent: null,
            sorting: [
              { id: two, sortOrder: 0 },
              { id: one, sortOrder: 1 },
            ],
          },
        },
        PutMediaByIdSortChildren: { id: two, body: { field: 'Name', direction: 'Descending' } },
        PutMediaRootSortChildren: { body: { field: 'Name', direction: 'Descending' } },
        PutRecycleBinMediaByIdRestore: bin,
        DeleteRecycleBinMediaById: bin,
        DeleteRecycleBinMedia: bin,
      },
      one,
      MEDIA_WRITE_OPERATIONS,
    )
    await walk(
      s.admin,
      {
        PostElement: { body: menu('Footer', box) },
        PutElementById: { body: update('Main navigation') },
        PostElementCreateAndPublish: { body: menu('Footer', box) },
        PutElementByIdUpdateAndPublish: { body: { ...update('Main'), cultures: [] } },
        PutElementByIdPublish: { body: { cultures: [] } },
        PutElementByIdUnpublish: { body: { cultures: null } },
        PutElementByIdMove: { body: { target: { id: other } } },
        PostElementByIdCopy: { body: { target: { id: other } } },
        PutElementByIdMoveToRecycleBin: {},
        DeleteElementById: {},
        PostElementFolder: folders,
        PutElementFolderById: folders,
        PutElementFolderByIdMove: folders,
        PutElementFolderByIdMoveToRecycleBin: folders,
        PutRecycleBinElementByIdRestore: bin,
        PutRecycleBinElementFolderByIdRestore: bin,
        DeleteRecycleBinElementById: bin,
        DeleteRecycleBinElementFolderById: bin,
        DeleteRecycleBinElement: bin,
      },
      element,
      ELEMENT_WRITE_OPERATIONS,
    )
    const still = await s.admin.json<{ variants: Array<{ name: string }> }>(`${V1}/media/${one}`)
    expect(still.variants[0]?.name).toBe('One')
    // In a workspace, media is made as ever.
    const space = await s.workspace('Logos')
    const inSpace = await s.call(s.admin, 'POST', `${V1}/media`, folder('Logos'), s.inside(space))
    expect(inSpace.status, await inSpace.clone().text()).toBe(201)
  })

  test('every Types and code and Settings write is refused in Main, the own routes and the remote included', async () => {
    const s = await site({ workspaceOnly: true })
    const families =
      /^(Post|Put|Delete|Patch)(DocumentType|MediaType|MemberType|DataType|PartialView|Script|Stylesheet|Template|RedirectManagement)/
    // Story 906: folders, a type moved in its tree, and member types, which no workspace holds.
    const MAIN_TAKES = /Folder|^Put\w+TypeByIdMove$|MemberType/
    const reads = /AvailableCompositions|QueryExecute|Filter$/
    const operations = listOperations(loadSpec()).filter(
      (o) =>
        families.test(o.operationId) &&
        !reads.test(o.operationId) &&
        !MAIN_TAKES.test(o.operationId),
    )
    expect(operations.length).toBeGreaterThan(20)
    for (const operation of operations) {
      const path = operation.path
        .replace('/umbraco/management/api/v1', V1)
        .replace(/\{id\}/g, crypto.randomUUID())
        .replace(/\{[^}]+\}/g, encodeURIComponent('/site.css'))
      await refusedAsMergeOnly(
        await s.call(s.admin, operation.method.toUpperCase(), path, { name: 'x' }),
        operation.operationId,
      )
    }
    const routes: Array<[string, string, unknown]> = [
      ['POST', `${PLUGIN}/types`, { kind: 'page', name: 'Event' }],
      ['POST', `${PLUGIN}/site-forms/new`, { alias: 'contact', name: 'Contact', type: 'enquiry' }],
      ['PUT', `${PLUGIN}/seo/type`, { contentType: 'x', seo: {} }],
      ['PUT', `${PLUGIN}/seo/settings`, { siteName: 'Harbour' }],
      ['POST', `${PLUGIN}/synonyms`, { words: ['a', 'b'] }],
      ['PUT', `${PLUGIN}/media-access/${crypto.randomUUID()}`, { rule: null }],
    ]
    for (const [method, path, body] of routes)
      await refusedAsMergeOnly(await s.call(s.admin, method, path, body), `${method} ${path}`)
    const remote = (edits: Record<string, string>) =>
      s.admin.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/schema/edits`, {
          method: 'POST',
          headers: { cookie: s.admin.cookie(), 'content-type': 'application/json' },
          body: JSON.stringify({ edits }),
        }),
      )
    const note = { 'components/content-types/note.type.ts': pageType('note', 'Notice') }
    await refusedAsMergeOnly(await remote(note), 'schema/edits')
    const patient = {
      'member-types/patient.type.ts': `import { memberType } from '@crombolo/crombolo/schema'

export const patient = memberType({ name: 'Patient' })
`,
    }
    await refusedAsMergeOnly(await remote({ ...note, ...patient }), 'schema/edits, both')
    const member = await remote(patient)
    expect(member.status, await member.clone().text()).toBe(200)
    expect(readFileSync(join(s.root, 'css', 'site.css'), 'utf8')).toBe('body { color: black; }\n')
    // A workflow file is the site's own, set in Main (story 674).
    const workflow = await s.call(s.admin, 'POST', `${PLUGIN}/workflows`, {
      alias: 'another',
      name: 'Another',
      appliesTo: { kinds: ['media'] },
      stages: [{ alias: 'review', approvers: ['editor'] }],
    })
    expect(workflow.status).not.toBe(409)
    // Story 708: a webhook is the environment's own, made, changed and deleted in Main.
    const hook = {
      name: 'Search',
      url: 'https://search.example/hook',
      enabled: true,
      events: ['Crombolo.ContentPublish'],
      contentTypeKeys: [],
      headers: {},
    }
    const madeHook = await s.call(s.admin, 'POST', `${V1}/webhook`, hook)
    expect(madeHook.status, await madeHook.clone().text()).toBe(201)
    const hookId = madeHook.headers.get('umb-generated-resource') as string
    const putHook = await s.call(s.admin, 'PUT', `${V1}/webhook/${hookId}`, {
      ...hook,
      enabled: false,
    })
    expect(putHook.status, await putHook.clone().text()).toBe(200)
    const hookWorkflows = await s.call(s.admin, 'PUT', `${PLUGIN}/webhooks/${hookId}/workflows`, {
      workflows: [],
    })
    expect(hookWorkflows.status, await hookWorkflows.clone().text()).toBe(200)
    expect((await s.call(s.admin, 'DELETE', `${V1}/webhook/${hookId}`)).status).toBe(200)
    // In a workspace the settings are held there, and Main is as it was.
    const space = await s.workspace('Rename')
    const saved = await s.call(
      s.admin,
      'PUT',
      `${PLUGIN}/seo/settings`,
      { siteName: 'Harbour' },
      s.inside(space),
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
  })

  test('a workspace no workflow covers merges directly; one with a covered change waits for approval', async () => {
    const s = await site({ workspaceOnly: true, workflow: true })
    const editor = await signInAsGroup(s.admin, 'editor')
    const legal = await signInAsGroup(s.admin, 'legal')
    open.push(editor, legal)
    const plain = await s.staged([{ name: 'Notes' }], editor)
    const merged = await s.merge(plain.space, editor)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await s.inMain(plain.keys[0] as string)).toBe(true)

    const covered = await s.staged([{ name: 'Privacy', type: s.policyType }], editor)
    const direct = await s.merge(covered.space, s.admin)
    expect(direct.status, await direct.clone().text()).not.toBe(200)
    expect(await s.inMain(covered.keys[0] as string)).toBe(false)
    const sent = await s.call(editor, 'POST', `${WORKSPACES}/${covered.space}/send`, {
      accept: [],
    })
    expect(sent.status, await sent.clone().text()).toBe(201)
    const approved = await s.admin.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/approvals/workspaces/${covered.space}/approve`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: legal.cookie() },
          body: '{}',
        },
      ),
    )
    expect(approved.status, await approved.clone().text()).toBe(200)
    expect(await s.inMain(covered.keys[0] as string)).toBe(true)
    // A page no workflow covers is refused in Main naming the setting, a covered one too.
    await refusedAsMergeOnly(
      await s.call(s.admin, 'POST', `${V1}/document`, s.newPage('Loose')),
      'uncovered',
    )
    await refusedAsMergeOnly(
      await s.call(s.admin, 'POST', `${V1}/document`, s.newPage('Policy', s.policyType)),
      'covered',
      'Sign-off',
    )
  })
})

describe(`Publish to Main in one step (${dialectUnderTest}, story 703)`, () => {
  const direct = (who: Harness, key: string) =>
    who.json<{ direct: boolean; unpublish?: boolean; page?: string }>(
      `${WORKSPACES}/publish-to-main/${key}`,
    )

  test('a page no workflow covers that the person could publish goes; the rest fall back', async () => {
    const s = await site({ workspaceOnly: true, workflow: true })
    const editor = await signInAsGroup(s.admin, 'editor')
    const writer = await signInAsGroup(s.admin, 'writer')
    const legal = await signInAsGroup(s.admin, 'legal')
    open.push(editor, writer, legal)
    expect(
      (await editor.json<{ mainWorkspaceOnly: boolean }>(`${WORKSPACES}/mine`)).mainWorkspaceOnly,
    ).toBe(true)
    const [hours] = (await s.merged({ name: 'Hours' })) as [string]
    expect(await direct(editor, hours)).toEqual({
      direct: true,
      unpublish: true,
      page: 'Hours',
    })
    // Not theirs to merge: a writer may not publish it.
    expect((await direct(writer, hours)).direct).toBe(false)

    // A page a workflow covers, in Main by its approval.
    const covered = await s.staged([{ name: 'Privacy', type: s.policyType }], editor)
    await s.call(editor, 'POST', `${WORKSPACES}/${covered.space}/send`, { accept: [] })
    const approved = await s.admin.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/approvals/workspaces/${covered.space}/approve`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: legal.cookie() },
          body: '{}',
        },
      ),
    )
    expect(approved.status, await approved.clone().text()).toBe(200)
    const privacy = covered.keys[0] as string
    expect((await direct(editor, privacy)).direct).toBe(false)
    // Its refusal in Main names the workflow, for the prompt's reason.
    await refusedAsMergeOnly(
      await s.call(editor, 'PUT', `${V1}/document/${privacy}`, {
        template: null,
        values: s.values('changed'),
        variants: [{ culture: null, segment: null, name: 'Privacy' }],
      }),
      'covered save',
      'Sign-off',
    )

    // The one step by hand: a workspace named after the page, saved there and merged at once.
    const space = await s.workspace('Hours', editor)
    const update = {
      template: null,
      values: s.values('Mon–Fri 8:00–20:00'),
      variants: [{ culture: null, segment: null, name: 'Hours' }],
    }
    const saved = await s.call(editor, 'PUT', `${V1}/document/${hours}`, update, s.inside(space))
    expect(saved.status, await saved.clone().text()).toBe(200)
    const merged = await s.call(editor, 'POST', `${WORKSPACES}/${space}/publish`, { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await s.body(hours)).toBe('Mon–Fri 8:00–20:00')
  })

  test('whatever mergeChoices the config still has (story 786); off, nothing changes', async () => {
    const two = await site({ workspaceOnly: true, leftover: { mergeChoices: [{}, {}] } })
    const [page] = (await two.merged({ name: 'Two' })) as [string]
    expect((await direct(two.admin, page)).direct).toBe(true)

    const off = await site({ workspaceOnly: false })
    expect(
      (await off.admin.json<{ mainWorkspaceOnly: boolean }>(`${WORKSPACES}/mine`))
        .mainWorkspaceOnly,
    ).toBe(false)
    const made = await off.call(off.admin, 'POST', `${V1}/document`, off.newPage('Plain'))
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    expect((await direct(off.admin, key)).direct).toBe(false)
  })
})

describe(`Publish to Main's menu (${dialectUnderTest}, story 778)`, () => {
  const published = async (s: Awaited<ReturnType<typeof site>>, key: string) =>
    (await new DocumentRepository(s.admin.server.db).byKey(key))?.published === true
  const work = async (
    s: Awaited<ReturnType<typeof site>>,
    space: string,
    path: string,
    body: unknown,
  ) => {
    const answer = await s.call(s.admin, 'PUT', `${V1}/document/${path}`, body, s.inside(space))
    expect(answer.status, await answer.clone().text()).toBe(200)
    return answer
  }

  test('a schedule merged into Main publishes and takes down there, recorded as any merge is', async () => {
    const s = await site({ workspaceOnly: true })
    const [hours] = (await s.merged({ name: 'Hours' })) as [string]
    const space = await s.workspace('Hours')
    const soon = new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000)
    const later = new Date(soon.getTime() + 3_600_000)
    await work(s, space, hours, {
      template: null,
      values: s.values('Mon–Fri 8:00–20:00'),
      variants: [{ culture: null, segment: null, name: 'Hours' }],
    })
    const { db, schema } = s.admin.server
    // As one held from before story 788, or brought from another site.
    const { id } = (await new WorkspaceRepository(db).byKey(space)) as { id: number }
    await new DocumentRepository(db, { workspace: id }).setSchedule(hours, [
      { culture: null, publishTime: soon, unpublishTime: later },
    ])
    const docs = new DocumentRepository(db, { nodeState: schema.nodeState })
    expect(await docs.scheduleEntries(hours)).toEqual([])
    const merged = await s.call(s.admin, 'POST', `${WORKSPACES}/${space}/publish`, { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
    const done = (await merged.json()) as { changeId: string }
    expect(await docs.scheduleEntries(hours)).toEqual([
      { culture: null, publishTime: soon.toISOString(), unpublishTime: later.toISOString() },
    ])

    // Recorded as a merge made by hand is.
    const change = await new ChangeRepository(s.admin.server.db).byId(done.changeId)
    expect(change?.workspaceKey).toBe(space)
    const audited = await s.admin.server.db.q
      .selectFrom('audit_entry')
      .select('action')
      .where('entity_key', '=', space)
      .where('action', '=', 'Publish')
      .execute()
    expect(audited).toHaveLength(1)
    const events = await s.admin.server.db.q
      .selectFrom('content_event')
      .select('facts')
      .where('entity_type', '=', 'Workspace')
      .execute()
    expect(
      events
        .map(
          (e) =>
            (JSON.parse(String(e.facts)) as { webhook: { alias: string; key: string } }).webhook,
        )
        .filter((e) => e.alias === 'Crombolo.WorkspacePublished' && e.key === space),
    ).toHaveLength(1)

    await s.admin.server.jobs.runScheduledPublishing(new Date(soon.getTime() + 1000))
    expect(await published(s, hours)).toBe(true)
    await s.admin.server.jobs.runScheduledPublishing(new Date(later.getTime() + 1000))
    expect(await published(s, hours)).toBe(false)
  }, 60_000)

  test('unpublish reaches Main in one merge; who may not is told so', async () => {
    const s = await site({ workspaceOnly: true })
    const [hours] = (await s.merged({ name: 'Hours' })) as [string]
    const groups = new UserGroupRepository(s.admin.server.db)
    const editors = (await groups.byAlias('editor')) as NonNullable<
      Awaited<ReturnType<typeof groups.byAlias>>
    >
    expect(
      await groups.save({
        ...editors,
        key: crypto.randomUUID(),
        alias: 'publishers',
        name: 'publishers',
        permissions: editors.permissions.filter((p) => p !== 'Umb.Document.Unpublish'),
      }),
    ).toBe('saved')
    const publisher = await signInAsGroup(s.admin, 'publishers')
    open.push(publisher)
    expect(
      await publisher.json<Record<string, unknown>>(`${WORKSPACES}/publish-to-main/${hours}`),
    ).toMatchObject({ direct: true, unpublish: false })

    const space = await s.workspace('Hours')
    await work(s, space, `${hours}/unpublish`, { cultures: null })
    expect(await published(s, hours)).toBe(true)
    const merged = await s.merge(space)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await published(s, hours)).toBe(false)
  }, 60_000)

  test('the pages below go too; one a workflow covers refuses the merge, the change kept', async () => {
    const s = await site({ workspaceOnly: true, workflow: true })
    const [top] = (await s.merged({ name: 'Top' })) as [string]
    const [below] = (await s.merged({ name: 'Below', parent: top })) as [string]
    const branch = async () => {
      const answer = await s.call(
        s.admin,
        'POST',
        `${BACKOFFICE}/crombolo/api/publishing/publish`,
        {
          page: top,
          below: true,
          includeUnpublished: true,
          send: false,
        },
      )
      return { status: answer.status, body: await answer.text() }
    }
    // A draft below, held in Main from before a merge made everything live.
    const { db, schema } = s.admin.server
    const docs = new DocumentRepository(db, { nodeState: schema.nodeState })
    const held = (await docs.byKey(below)) as NonNullable<Awaited<ReturnType<typeof docs.byKey>>>
    await docs.update({
      key: below,
      contentTypeKey: held.contentTypeKey,
      parentKey: held.parentKey,
      values: s.values('New below'),
      variants: held.variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    })
    const first = await branch()
    expect(first.status, first.body).toBe(200)
    expect(await s.body(below)).toBe('New below')
    expect(await published(s, below)).toBe(true)

    // A page a workflow covers, below it.
    const covered = await s.workspace('Covered')
    const made = await s.call(
      s.admin,
      'POST',
      `${V1}/document`,
      s.newPage('Privacy', s.policyType, top),
      s.inside(covered),
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const privacy = made.headers.get('umb-generated-resource') as string
    const refused = await s.merge(covered)
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(await refused.text()).toContain('workflow covers')
    expect(await s.inMain(privacy)).toBe(false)
    expect((await s.admin.json<{ state: string }>(`${WORKSPACES}/${covered}`)).state).toBe('open')
  }, 60_000)
})

describe(`with the setting off (${dialectUnderTest})`, () => {
  test('pages, media, the Library, types and code and settings are written to Main as before', async () => {
    const s = await site({ workspaceOnly: false })
    const page = await s.call(s.admin, 'POST', `${V1}/document`, s.newPage('Direct'))
    expect(page.status, await page.clone().text()).toBe(201)
    const media = await s.call(s.admin, 'POST', `${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Logos' }],
    })
    expect(media.status, await media.clone().text()).toBe(201)
    const box = await s.call(s.admin, 'POST', `${V1}/element/folder`, {
      name: 'Menus',
      parent: null,
    })
    expect(box.status, await box.clone().text()).toBe(201)
    const css = await s.call(
      s.admin,
      'PUT',
      `${V1}/stylesheet/${encodeURIComponent('/site.css')}`,
      { content: 'body { color: red; }\n' },
    )
    expect(css.status, await css.clone().text()).toBe(200)
    expect(readFileSync(join(s.root, 'css', 'site.css'), 'utf8')).toBe('body { color: red; }\n')
    const seo = await s.call(s.admin, 'PUT', `${PLUGIN}/seo/settings`, { siteName: 'Harbour' })
    expect(seo.status, await seo.clone().text()).toBe(200)
  })
})

describe('at the command line', () => {
  let local: LocalSite
  const ON = { CROMBOLO_MAIN_WORKSPACE_ONLY: 'true' }
  const run = (args: string[], env: Record<string, string> = ON) => cli(local, args, env)
  const ok = (args: string[], env: Record<string, string> = ON) => {
    const answer = run(args, env)
    expect(answer.code, `${args.join(' ')}\n${answer.out}${answer.err}`).toBe(0)
    return answer.out
  }
  const refused = (args: string[], ...says: string[]) => {
    const answer = run(args)
    expect(answer.code, `${args.join(' ')}\n${answer.out}${answer.err}`).toBe(
      ERROR_KINDS.refused.exitCode,
    )
    for (const words of says) expect(answer.out + answer.err).toContain(words)
  }
  const database = async <T>(work: (db: Db) => Promise<T>) => {
    const db = await connect({ dialect: 'sqlite', file: join(local.dir, 'site.sqlite') })
    try {
      return await work(db)
    } finally {
      await db.close()
    }
  }

  test('Main refuses every write, naming the setting and --workspace; --workspace makes it there', async () => {
    local = localSite('main-merge-only-cli')
    made.push(local.dir)
    writeFiles(local.dir, {
      'components/content-types/note.type.ts': pageType('note', 'Note'),
      'components/content-types/note.tsx': 'export default () => <main />\n',
    })
    ok(['types', 'sync'], {})
    ok(['content', 'new', '/Home', '--type', 'note', '--publish'], {})

    refused(['content', 'new', '/Other', '--type', 'note'], WORDS, '--workspace <name>')
    refused(['content', 'update', '/Home', '--set', 'body=Nope'], WORDS)
    refused(['content', 'publish', '/Home'], WORDS)
    refused(
      ['content', 'update', '/Home', '--set', 'body=Nope', '--without-approval', '--reason', 'x'],
      WORDS,
    )
    ok(['content', 'update', '/Home', '--set', 'body=Later', '--workspace', 'Later'])
    ok(['members', 'groups', 'new', 'Staff'], {})
    const access = ['content', 'access', 'set', '/Home', '--group', 'Staff']
    const pages = ['--login-page', '/Home', '--no-access-page', '/Home']
    const said = run([...access, ...pages])
    expect(said.code, said.out + said.err).toBe(ERROR_KINDS.conflict.exitCode)
    expect(said.out + said.err).toContain(WORDS)

    ok(['types', 'new', 'member-type', 'patient'])
    refused(['assets', 'new', 'stylesheet', 'site.css'], WORDS)
    expect(existsSync(join(local.dir, 'css', 'site.css'))).toBe(false)
    ok(['assets', 'new', 'stylesheet', 'site.css', '--workspace', 'Styles'])
    expect(existsSync(join(local.dir, 'css', 'site.css'))).toBe(false)

    refused(['media', 'folder', 'new', '/Photos'], WORDS)
    ok(['media', 'folder', 'new', '/Photos', '--workspace', 'Photos'])
    refused(['seo', 'set', 'siteName', 'Harbour'], WORDS)
    ok(['seo', 'set', 'siteName', 'Harbour', '--workspace', 'Rename'])
    // Story 708: a webhook is the environment's own, written straight to it.
    ok([
      'webhooks',
      'new',
      'Hook',
      '--url',
      'https://hook.example/in',
      '--event',
      'content-published',
    ])
    ok(['webhooks', 'update', 'Hook', '--no-enabled'])
    ok(['webhooks', 'remove', 'Hook'])

    const names = (await database((db) => new WorkspaceRepository(db).all())).map((w) => w.name)
    expect(names.sort()).toEqual(['Later', 'Photos', 'Rename', 'Styles'])
    // Off, the same writes go to Main.
    ok(['media', 'folder', 'new', '/Logos'], {})
    ok(['seo', 'set', 'siteName', 'Harbour'], {})
  }, 240_000)
})
