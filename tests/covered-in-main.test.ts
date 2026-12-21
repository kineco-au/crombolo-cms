/**
 * Story 669: a change to a page a workflow covers is made in a workspace, never onto Main.
 * The content operations refuse it in one place, administrators included, naming the
 * workflow; every Management API write is walked to prove none gets round it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DOCUMENT_WRITE_OPERATIONS } from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { ContentTypeRepository, UserGroupRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const APPROVALS = `${BACKOFFICE}/crombolo/api/approvals`

const POLICY = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const policy = pageType({
  name: 'Policy',
  allowAtRoot: true,
  get allowChildren() {
    return [policy]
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
  scheduling: true,
  unpublish: true,
  stages: [{ alias: 'legal', approvers: ['legal'] }],
})
`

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

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'covered-in-main-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/user-groups/legal.ts': LEGAL,
    'components/workflows/signOff.ts': WORKFLOW,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
  })
  const admin = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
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
      sections: [...writer.sections, 'approvals'],
    }),
  ).toBe('saved')
  const editor = await signInAsGroup(admin, 'editor')
  const legal = await signInAsGroup(admin, 'legal')
  open.push(editor, legal)
  const typeKey = (await new ContentTypeRepository(admin.server.db).byAlias('policy'))
    ?.key as string
  const call = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const newPage = (name: string, parent: string | null = null) => ({
    documentType: { id: typeKey },
    template: null,
    parent: parent ? { id: parent } : null,
    values: values(`${name} text`),
    variants: [{ culture: null, segment: null, name }],
  })
  const workspace = async (name: string) => {
    const made = await call(editor, 'POST', WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    return ((await made.json()) as { key: string }).key
  }
  /** Pages made and published in a workspace, sent, and approved: in Main, as a workflow lets them. */
  const approved = async (...pages: Array<string | [string, string]>) => {
    const space = await workspace(`Make ${crypto.randomUUID().slice(0, 8)}`)
    const keys: string[] = []
    for (const page of pages) {
      const [name, parent] = typeof page === 'string' ? [page, null] : page
      const made = await call(editor, 'POST', `${V1}/document`, newPage(name, parent), space)
      expect(made.status, await made.clone().text()).toBe(201)
      const key = made.headers.get('umb-generated-resource') as string
      const published = await call(
        editor,
        'PUT',
        `${V1}/document/${key}/publish`,
        { publishSchedules: [{ culture: null }] },
        space,
      )
      expect(published.status, await published.clone().text()).toBe(200)
      keys.push(key)
    }
    const sent = await call(editor, 'POST', `${WORKSPACES}/${space}/send`, { accept: [] })
    expect(sent.status, await sent.clone().text()).toBe(201)
    const decided = await admin.server.fetch(
      new Request(
        `${ORIGIN}${REMOTE_API_PATH}/environments/production/approvals/workspaces/${space}/approve`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: legal.cookie() },
          body: '{}',
        },
      ),
    )
    expect(decided.status, await decided.clone().text()).toBe(200)
    return keys
  }
  const body = async (key: string) =>
    (
      await admin.json<{ values: Array<{ alias: string; value: unknown }> }>(
        `${V1}/document/${key}`,
      )
    ).values.find((v) => v.alias === 'body')?.value
  return { admin, editor, legal, call, newPage, values, workspace, approved, body, typeKey }
}

interface Problem {
  title: string
  status: number
  operationStatus?: string
  covered?: { workflow: string; page: string; key: string | null; mayOverride?: boolean }
}

describe(`a covered change is made in a workspace (${dialectUnderTest}, story 669)`, () => {
  test('a covered page is not made in Main, administrators included; in a workspace it is', async () => {
    const s = await site()
    for (const who of [s.admin, s.editor]) {
      const refused = await s.call(who, 'POST', `${V1}/document`, s.newPage('Privacy'))
      expect(refused.status).toBe(409)
      const problem = (await refused.json()) as Problem
      expect(problem.title).toBe('Sign-off covers this page')
      expect(problem.operationStatus).toBe('Covered')
      expect(problem.covered?.workflow).toBe('Sign-off')
    }
    const space = await s.workspace('Privacy')
    const made = await s.call(s.editor, 'POST', `${V1}/document`, s.newPage('Privacy'), space)
    expect(made.status, await made.clone().text()).toBe(201)
  })

  test('a save to a covered page in Main is refused, the page as it was, and lands in a workspace', async () => {
    const s = await site()
    const [key] = await s.approved('Terms')
    const update = {
      template: null,
      values: s.values('new words'),
      variants: [{ culture: null, segment: null, name: 'Terms' }],
    }
    const refused = await s.call(s.admin, 'PUT', `${V1}/document/${key}`, update)
    expect(refused.status).toBe(409)
    const problem = (await refused.json()) as Problem
    // Story 672: an administrator may publish without approval, with a reason.
    expect(problem.covered).toEqual({
      workflow: 'Sign-off',
      page: 'Terms',
      key: key as string,
      mayOverride: true,
    })
    expect(await s.body(key as string)).toBe('Terms text')
    const space = await s.workspace('Terms')
    const saved = await s.call(s.editor, 'PUT', `${V1}/document/${key}`, update, space)
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(await s.body(key as string)).toBe('Terms text')
  })

  test('every Management API document write is refused in Main for a covered page', async () => {
    const s = await site()
    const [key, other] = (await s.approved('Policy one', 'Policy two')) as [string, string]
    // Pages below one, for sorting them.
    await s.approved(['Child b', other], ['Child a', other])
    const versions = await s.admin.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-version?documentId=${key}&skip=0&take=10`,
    )
    const version = versions.items[0]?.id as string
    const update = {
      template: null,
      values: s.values('changed'),
      variants: [{ culture: null, segment: null, name: 'Policy one' }],
    }
    const access = {
      loginDocument: { id: other },
      errorDocument: { id: other },
      memberUserNames: [],
      memberGroupNames: ['Members'],
    }
    /** Each write, as the back office would send it, or why it is not asked. */
    const writes: Record<string, { body?: unknown; id?: string } | { exempt: string }> = {
      PostDocument: { body: s.newPage('Another') },
      PutDocumentById: { body: update },
      PatchDocumentByIdPatch: {
        body: {
          operations: [{ op: 'replace', path: '/values/0/value', value: 'patched' }],
        },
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
      PutDocumentByIdSortChildren: {
        id: other,
        body: { field: 'Name', direction: 'Descending' },
      },
      PutDocumentRootSortChildren: { body: { field: 'Name', direction: 'Descending' } },
      PostDocumentVersionByIdRollback: { id: version },
      PostDocumentByIdPublicAccess: { body: access },
      PutDocumentByIdPublicAccess: { body: access },
      DeleteDocumentByIdPublicAccess: {},
      PutDocumentByIdDomains: { exempt: "a page's domains are the site's, not its content" },
      DeleteRecycleBinDocumentById: { exempt: 'the recycle bin is kept in Main alone' },
      DeleteRecycleBinDocument: { exempt: 'the recycle bin is kept in Main alone' },
      PutRecycleBinDocumentByIdRestore: { exempt: 'the recycle bin is kept in Main alone' },
    }
    expect(Object.keys(writes).sort()).toEqual([...DOCUMENT_WRITE_OPERATIONS].sort())
    const operations = listOperations(loadSpec())
    for (const id of DOCUMENT_WRITE_OPERATIONS) {
      const write = writes[id] as { body?: unknown; id?: string } | { exempt: string }
      if ('exempt' in write) continue
      const operation = operations.find((o) => o.operationId === id) as (typeof operations)[0]
      expect(operation, id).toBeDefined()
      const path = operation.path
        .replace('/umbraco/management/api/v1', V1)
        .replace('{id}', write.id ?? key)
      const answer = await s.call(s.admin, operation.method.toUpperCase(), path, write.body)
      expect(answer.status, `${id}: ${await answer.clone().text()}`).toBe(409)
      expect(((await answer.json()) as Problem).operationStatus, id).toBe('Covered')
    }
    expect(await s.body(key)).toBe('Policy one text')
    const still = await s.admin.json<{ variants: Array<{ state: string }> }>(
      `${V1}/document/${key}`,
    )
    expect(still.variants[0]?.state).toBe('Published')
  })

  test("story 692: every route that served a page's own request is gone", async () => {
    const s = await site()
    const [key] = await s.approved('Gone')
    const request = crypto.randomUUID()
    for (const [method, path] of [
      ['GET', `page/${key}`],
      ['POST', `page/${key}/send`],
      ['GET', `request/${request}`],
      ['POST', `request/${request}/approve`],
      ['POST', `request/${request}/send-back`],
      ['POST', `request/${request}/withdraw`],
      ['GET', 'waiting'],
      ['GET', 'in-flight'],
      ['GET', 'history'],
      ['GET', 'requests'],
    ] as const) {
      const answer = await s.call(
        s.admin,
        method,
        `${APPROVALS}/${path}`,
        method === 'POST' ? {} : undefined,
      )
      expect(answer.status, `${method} ${path}`).toBe(404)
    }
    // Over the remote protocol they answer as a path nothing serves does.
    const remote = (path: string) =>
      s.admin.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: s.admin.cookie() },
          body: '{}',
        }),
      )
    const unserved = (await remote(`nothing-here/${key}/approve`)).status
    expect(unserved).toBeGreaterThanOrEqual(400)
    for (const verb of ['send', 'approve', 'send-back', 'withdraw'])
      expect((await remote(`approvals/pages/${key}/${verb}`)).status, `remote ${verb}`).toBe(
        unserved,
      )
    // The Info tab's read: the workflow covering the page, its groups by name.
    const covering = await s.admin.json<{
      workflows: Array<{ alias: string; stages: Array<{ approvers: Array<{ alias: string }> }> }>
      mayDesign: boolean
    }>(`${APPROVALS}/covering/${key}`)
    expect(covering.workflows.map((w) => w.alias)).toHaveLength(1)
    expect(covering.workflows[0]?.stages[0]?.approvers[0]?.alias).toBe('legal')
    expect(covering.mayDesign).toBe(true)
  })
})

describe('one refusal in one place (story 669)', () => {
  /** Every source file under a package, for the calls that make Main's document operations. */
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      if (name === 'node_modules' || name === 'backoffice-dist' || name === 'dist') return []
      if (statSync(path).isDirectory()) return sources(path)
      return path.endsWith('.ts') ? [path] : []
    })

  test("Main's document operations are made in one place, and that one asks the workflows", () => {
    const makers = sources(join(ROOT, 'packages'))
      .filter((path) => readFileSync(path, 'utf8').includes('createDocumentOperations({'))
      .map((path) => path.slice(ROOT.length + 1))
      .sort()
    // A workspace's own operations, and Main's: the plugin routes, the remote protocol,
    // the command line, API clients and the schedules all write through the latter.
    expect(makers).toEqual([
      'packages/content/src/operations.ts',
      'packages/server/src/node-operations.ts',
    ])
    const source = readFileSync(join(ROOT, 'packages/server/src/node-operations.ts'), 'utf8')
    expect(source).toContain('coveredInMain(db, writes)')
    expect(source).toContain('mergeOnlyInMain(db, writes)')
  }, 30_000)
})
