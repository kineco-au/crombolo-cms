/**
 * Story 684: a change to Main of media, a Library item, a file of *Types and code* or a
 * *Settings* value a workflow covers is refused, administrators included, on every route; it is
 * made in a workspace. Since story 1119 so is one on a site with no such workflow.
 */

import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ELEMENT_WRITE_OPERATIONS, MEDIA_WRITE_OPERATIONS } from '@crombolo/api-management'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { SYSTEM_CONTENT_TYPE_KEYS, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { AuditLog, connect, type Db, WorkspaceRepository } from '@crombolo/data'
import { ROOT } from '../scripts/packages.ts'
import { command } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { inMain } from './support/in-main.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { redirectByHand } from './support/redirects.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const covering = (alias: string, name: string, kinds: string) =>
  `import { workflow } from '@crombolo/crombolo/schema'

export const ${alias} = workflow({
  name: '${name}',
  appliesTo: { kinds: ${kinds} },
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`

const WORKFLOWS = {
  'components/workflows/brand.ts': covering('brand', 'Brand', "['media', 'library']"),
  'components/workflows/codeReview.ts': covering('codeReview', 'Code review', "['types']"),
  'components/workflows/settingsReview.ts': covering(
    'settingsReview',
    'Settings review',
    "['settings']",
  ),
}

const PLUGIN = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${PLUGIN}/workspaces`
const RULE = 'Main takes changes only from a workspace'
const SKIP = { 'crombolo-without-approval': 'true' }
const REASON = (reason: string) => ({ ...SKIP, 'crombolo-without-approval-reason': reason })

interface Problem {
  title: string
  detail?: string
  operationStatus?: string
  covered?: { workflow: string; page: string; kind?: string; mayOverride?: boolean }
}

async function site(workflows: Record<string, string>) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'kinds-in-main-'))
  made.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'css/site.css': 'body { color: black; }\n',
    ...workflows,
  })
  const admin = await signedInServer({
    asksMain: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(admin)
  const call = (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    admin.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const opened = async (name: string) => {
    const answer = await call('POST', WORKSPACES, { name })
    expect(answer.status, await answer.clone().text()).toBe(201)
    return ((await answer.json()) as { key: string }).key
  }
  const created = async (answer: Response) => {
    expect(answer.status, await answer.clone().text()).toBe(201)
    return answer.headers.get('umb-generated-resource') as string
  }
  const folder = (name: string, headers: Record<string, string> = {}) => ({
    body: {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    },
    headers,
  })
  const menu = (name: string, parent: string | null = null) => ({
    documentType: { id: SYSTEM_CONTENT_TYPE_KEYS.Menu },
    parent: parent ? { id: parent } : null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const audit = async (action: string) =>
    (
      await new AuditLog(admin.server.db).query({ ascending: true }, { skip: 0, take: 200 })
    ).items.filter((entry) => entry.action === action)
  return { admin, root, call, opened, created, folder, menu, audit }
}

const refusedAs = async (answer: Response, title: string, kind: string) => {
  expect(answer.status, await answer.clone().text()).toBe(409)
  const problem = (await answer.json()) as Problem
  expect(problem.title).toBe(title)
  expect(problem.operationStatus).toBe('Covered')
  expect(problem.covered?.kind).toBe(kind)
  return problem
}

describe(`a covered kind is changed in a workspace (${dialectUnderTest}, story 684)`, () => {
  test('media: Main refuses an administrator, a skip and a reason too; a workspace takes it', async () => {
    const s = await site(WORKFLOWS)
    const { body } = s.folder('Logos')
    const problem = await refusedAs(await s.call('POST', `${V1}/media`, body), RULE, 'media')
    expect(problem.covered?.mayOverride).toBeUndefined()
    const space = await s.opened('Logos')
    await s.created(await s.call('POST', `${V1}/media`, body, { 'crombolo-workspace': space }))
    for (const headers of [SKIP, REASON('takedown request')])
      await refusedAs(await s.call('POST', `${V1}/media`, body, headers), RULE, 'media')
    expect(await s.audit('Without approval')).toEqual([])
  })

  test('every media and Library write is refused in Main, or exempt for its reason', async () => {
    const s = await site(WORKFLOWS)
    const folder = async (name: string) =>
      s.created(await s.call('POST', `${V1}/element/folder`, { name, parent: null }))
    const [box, other] = [await folder('Menus'), await folder('Old')]
    const [one, two, element] = await inMain(
      s.admin,
      async (main) => {
        const make = async (kind: string, body: unknown) =>
          s.created(await main.post(`${V1}/${kind}`, body))
        return [
          await make('media', s.folder('One').body),
          await make('media', s.folder('Two').body),
          await make('element', s.menu('Main', box)),
        ] as const
      },
      { reason: 'setup' },
    )
    const update = (name: string) => ({
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const bin = { exempt: 'the recycle bin is kept in Main alone' }
    const folders = { exempt: 'Main takes them (story 906, every-change-has-a-place.test.ts)' }
    const media: Record<string, { body?: unknown; id?: string } | { exempt: string }> = {
      PostMedia: { body: s.folder('Three').body },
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
    }
    const library: Record<string, { body?: unknown; id?: string } | { exempt: string }> = {
      PostElement: { body: s.menu('Footer', box) },
      PutElementById: { body: update('Main navigation') },
      PostElementCreateAndPublish: { body: s.menu('Footer', box) },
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
    }
    expect(Object.keys(media).sort()).toEqual([...MEDIA_WRITE_OPERATIONS].sort())
    expect(Object.keys(library).sort()).toEqual([...ELEMENT_WRITE_OPERATIONS].sort())
    const operations = listOperations(loadSpec())
    const walk = async (writes: typeof media, key: string, kind: string): Promise<void> => {
      for (const [id, write] of Object.entries(writes)) {
        if ('exempt' in write) continue
        const operation = operations.find((o) => o.operationId === id)
        if (!operation) throw new Error(`${id} is not in the API`)
        const path = operation.path
          .replace('/umbraco/management/api/v1', V1)
          .replace('{id}', write.id ?? key)
        const answer = await s.call(operation.method.toUpperCase(), path, write.body)
        expect(answer.status, `${id}: ${await answer.clone().text()}`).toBe(409)
        const problem = (await answer.json()) as Problem
        expect([problem.title, problem.covered?.kind], id).toEqual([RULE, kind])
      }
    }
    await walk(media, one, 'media')
    await walk(library, element, 'library')
    const still = await s.admin.json<{ variants: Array<{ name: string }> }>(`${V1}/media/${one}`)
    expect(still.variants[0]?.name).toBe('One')
  })

  test('every Types and code and Settings write of the Management API is refused in Main', async () => {
    const s = await site(WORKFLOWS)
    const families =
      /^(Post|Put|Delete|Patch)(DocumentType|MediaType|MemberType|DataType|PartialView|Script|Stylesheet|Template|RedirectManagement)/
    // Story 906: folders, and a type moved in its tree.
    const MAIN_TAKES = /Folder|^Put\w+TypeByIdMove$/
    // Reads that are sent as a POST: they change nothing.
    const reads = /AvailableCompositions|QueryExecute|Filter$/
    const operations = listOperations(loadSpec()).filter(
      (o) =>
        families.test(o.operationId) &&
        !reads.test(o.operationId) &&
        !MAIN_TAKES.test(o.operationId),
    )
    expect(operations.length).toBeGreaterThan(20)
    // One added by hand, which a workspace holds: those the site recorded are its own.
    const redirect = await redirectByHand(s.admin.server.db)
    for (const operation of operations) {
      const path = operation.path
        .replace('/umbraco/management/api/v1', V1)
        .replace(
          /\{id\}/g,
          operation.operationId.includes('Redirect') ? redirect : crypto.randomUUID(),
        )
        .replace(/\{[^}]+\}/g, encodeURIComponent('/site.css'))
      const answer = await s.call(operation.method.toUpperCase(), path, { name: 'x' })
      const id = operation.operationId
      expect(answer.status, `${id}: ${await answer.clone().text()}`).toBe(409)
      const problem = (await answer.json()) as Problem
      // A member type is changed in Main alone, so the workflow is what stands in its way.
      expect(problem.title, id).toBe(
        id.includes('MemberType') ? 'Code review covers Types and code' : RULE,
      )
    }
    // Main alone takes any other, as the workflow lets it.
    const other = await s.call('DELETE', `${V1}/redirect-management/${crypto.randomUUID()}`)
    expect(other.status).toBe(409)
    expect(((await other.json()) as Problem).title).toBe('Settings review covers Settings')
    expect(readFileSync(join(s.root, 'css', 'site.css'), 'utf8')).toBe('body { color: black; }\n')
  })

  test("the back office's own routes for types and code and settings are refused in Main", async () => {
    const s = await site(WORKFLOWS)
    const routes: Array<[string, string, unknown]> = [
      ['POST', `${PLUGIN}/types`, { kind: 'page', name: 'Event' }],
      ['POST', `${PLUGIN}/site-forms/new`, { alias: 'contact', name: 'Contact', type: 'enquiry' }],
      ['PUT', `${PLUGIN}/seo/type`, { contentType: 'x', seo: {} }],
      ['PUT', `${PLUGIN}/seo/settings`, { siteName: 'Harbour' }],
      ['POST', `${PLUGIN}/synonyms`, { words: ['a', 'b'] }],
      ['PUT', `${PLUGIN}/media-access/${crypto.randomUUID()}`, { rule: null }],
    ]
    for (const [method, path, body] of routes) {
      const answer = await s.call(method, path, body)
      expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBe(409)
      expect(((await answer.json()) as Problem).title, path).toBe(RULE)
    }
    // In a workspace the settings are held there, and Main is as it was.
    const space = await s.opened('Rename')
    const saved = await s.call(
      'PUT',
      `${PLUGIN}/seo/settings`,
      { siteName: 'Harbour' },
      { 'crombolo-workspace': space },
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    const main = await s.admin.json<{ effective: { siteName?: string } }>(`${PLUGIN}/seo/settings`)
    expect(main.effective.siteName).not.toBe('Harbour')
  })

  test('a workflow file is not a covered change to types and code (story 674)', async () => {
    const s = await site(WORKFLOWS)
    const at = `${PLUGIN}/approvals/workflows`
    const put = (alias: string, workflow: object) => s.call('PUT', `${at}/${alias}`, { workflow })
    const file = (alias: string) =>
      readFileSync(join(s.root, 'components', 'workflows', `${alias}.ts`), 'utf8')
    const { items } = await s.admin.json<{ items: Array<{ alias: string }> }>(at)
    const listed = (alias: string) => items.find((w) => w.alias === alias)
    const added = await put('another', { ...listed('brand'), alias: 'another', name: 'Another' })
    expect(added.status, await added.clone().text()).toBe(200)
    expect(file('another')).toContain("name: 'Another'")
    // The one that covers Types and code is changed in the same way.
    const renamed = await put('codeReview', { ...listed('codeReview'), name: 'Types review' })
    expect(renamed.status, await renamed.clone().text()).toBe(200)
    expect(file('codeReview')).toContain("name: 'Types review'")
    expect(await s.audit('Without approval')).toEqual([])
    // Beside them, a file that is covered is refused.
    const css = await s.call('PUT', `${V1}/stylesheet/${encodeURIComponent('/site.css')}`, {
      content: 'body { color: red; }\n',
    })
    expect(css.status).toBe(409)
    expect(((await css.json()) as Problem).title).toBe(RULE)
  })
})

describe(`a site no workflow names a kind of (${dialectUnderTest}, stories 684, 1119)`, () => {
  test('is refused media, the Library, types and code and settings in Main all the same', async () => {
    const s = await site({})
    const css = encodeURIComponent('/site.css')
    for (const [method, path, body, kind] of [
      ['POST', `${V1}/media`, s.folder('Logos').body, 'media'],
      ['POST', `${V1}/element`, s.menu('Main'), 'library'],
      ['PUT', `${V1}/stylesheet/${css}`, { content: 'body { color: red; }\n' }, 'types'],
      ['PUT', `${PLUGIN}/seo/settings`, { siteName: 'Harbour' }, 'settings'],
    ] as const)
      await refusedAs(await s.call(method, path, body), RULE, kind)
    expect(readFileSync(join(s.root, 'css', 'site.css'), 'utf8')).toBe('body { color: black; }\n')
  })
})

const COVERED = 'A workflow covers this workspace: send it for approval.'
describe('at the command line (story 684)', () => {
  let local: LocalSite
  const run = (...args: string[]) => cliLive(local, args)
  const ok = (...args: string[]) => {
    const answer = run(...args)
    expect(answer.code, `${args.join(' ')}\n${answer.out}${answer.err}`).toBe(0)
    return answer.out
  }
  const refused = (args: string[], ...says: string[]) => {
    const answer = run(...args)
    expect(answer.code, answer.out + answer.err).not.toBe(0)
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

  test('with no workflow naming a kind, nothing changes', () => {
    local = localSite('kinds-cli-none')
    made.push(local.dir)
    ok('assets', 'new', 'stylesheet', 'site.css')
    expect(existsSync(join(local.dir, 'css', 'site.css'))).toBe(true)
    ok('media', 'folder', 'new', '/Logos')
    ok('seo', 'set', 'siteName', 'Harbour')
  }, 120_000)

  test('a covered kind is changed in a workspace, and not published without approval', async () => {
    local = localSite('kinds-cli')
    made.push(local.dir)
    ok('media', 'folder', 'new', '/Logos')
    ok('content', 'new', 'library:/Footer', '--type', 'menu', '--set', 'alias=footer')
    ok('content', 'update', 'library:/Footer', '--set', 'alias=bottom')
    for (const [path, text] of Object.entries(WORKFLOWS)) {
      mkdirSync(join(local.dir, path, '..'), { recursive: true })
      writeFileSync(join(local.dir, path), text)
    }
    ok('types', 'sync')

    refused(['assets', 'new', 'stylesheet', 'site.css'], COVERED)
    // Story 906: no workspace holds a member type, so its refusal names none.
    refused(['types', 'new', 'member-type', 'patient'], 'Code review covers "patient')
    const { out, err } = run('types', 'new', 'member-type', 'patient')
    expect(out + err).not.toContain('--workspace')
    expect(existsSync(join(local.dir, 'css', 'site.css'))).toBe(false)
    ok('assets', 'new', 'stylesheet', 'site.css', '--workspace', 'Styles')
    expect(existsSync(join(local.dir, 'css', 'site.css'))).toBe(false)

    refused(['media', 'folder', 'new', '/Photos'], COVERED)
    ok('media', 'folder', 'new', '/Photos', '--workspace', 'Photos')
    refused(['media', 'delete', '/Logos'], COVERED)
    ok('media', 'delete', '/Logos', '--workspace', 'Tidy')

    refused(['seo', 'set', 'siteName', 'Harbour'], COVERED)
    ok('seo', 'set', 'siteName', 'Harbour', '--workspace', 'Rename')

    // Story 691: a Library item is rolled back in a workspace, as a page is.
    type Listed = { versions: Array<{ id: string; kind: string; where?: string }> }
    const first = JSON.parse(ok('content', 'history', 'library:/Footer', '-o', 'json')) as Listed
    const oldest = first.versions.at(-1)?.id as string
    refused(['content', 'rollback', 'library:/Footer', oldest], COVERED)
    ok('content', 'rollback', 'library:/Footer', oldest, '--workspace', 'Footer')
    const alias = (...more: string[]) =>
      (
        JSON.parse(ok('content', 'show', 'library:/Footer', ...more, '-o', 'json')) as {
          values: Array<{ property: string; value: unknown }>
        }
      ).values.find((v) => v.property === 'alias')?.value
    expect(alias()).toBe('bottom')
    const listed = JSON.parse(
      ok('content', 'history', 'library:/Footer', '--workspace', 'Footer', '-o', 'json'),
    ) as Listed
    expect(listed.versions[0]).toMatchObject({ kind: 'rollback', where: 'workspace' })

    // Story 720: the bar's Save into workspace is --workspace naming one already open, and its
    // plain Save of a Library item no command: Main still refuses an administrator.
    ok('media', 'folder', 'new', '/Photos/More', '--workspace', 'Photos')
    ok('content', 'update', 'library:/Footer', '--set', 'alias=foot', '--workspace', 'Footer')
    ok('assets', 'new', 'stylesheet', 'more.css', '--workspace', 'Styles')
    ok('seo', 'set', 'siteName', 'Harbourside', '--workspace', 'Rename')
    refused(['content', 'update', 'library:/Footer', '--set', 'alias=nope'], COVERED)
    expect(alias()).toBe('bottom')

    const names = (await database((db) => new WorkspaceRepository(db).all())).flatMap((w) =>
      w.state === 'open' ? [w.name] : [],
    )
    expect(names.sort()).toEqual(['Footer', 'Photos', 'Rename', 'Styles', 'Tidy'])

    // Without approval is an administrator's, with a reason; a skip is not offered for a kind.
    refused(['workspace', 'publish', 'Rename', '--without-approval', '--yes'], '--reason')
    ok('workspace', 'publish', 'Rename', '--without-approval', '--reason', 'launch', '--yes')
  }, 240_000)
})

describe('bundles and imports (story 684)', () => {
  /** A site with media, a stylesheet and its workflows in a whole-site file, changed since. */
  const exported = (name: string) => {
    const local = localSite(name)
    made.push(local.dir)
    const run = (...args: string[]) => cliLive(local, args)
    const ok = (...args: string[]) => {
      const answer = run(...args)
      expect(answer.code, `${args.join(' ')}\n${answer.out}${answer.err}`).toBe(0)
      return answer.out
    }
    const css = join(local.dir, 'css', 'site.css')
    ok('media', 'folder', 'new', '/Logos')
    writeFileSync(css, 'body { color: black; }\n')
    for (const [path, text] of Object.entries(WORKFLOWS)) {
      mkdirSync(join(local.dir, path, '..'), { recursive: true })
      writeFileSync(join(local.dir, path), text)
    }
    ok('types', 'sync')
    ok('site', 'export', '--out', 'before.tgz')
    writeFileSync(css, 'body { color: red; }\n')
    return { local, run, ok, css }
  }
  type Imported = { workspace: { name: string } | null; leftOut?: unknown }

  test('a site import carrying covered media and files goes into a workspace (story 695)', () => {
    const { local, run, css } = exported('kinds-import')
    const looked = run('site', 'import', 'before.tgz')
    expect(looked.out).toContain('Workflows cover these')
    expect(looked.out).toContain('site.css  Code review')
    expect(looked.out).toContain('Logos  Brand')

    const into = command(['site', 'import', 'before.tgz', '--replace', '-o', 'json'], {
      cwd: local.dir,
      env: local.env(),
    })
    expect(into.code, into.err).toBe(0)
    const imported = JSON.parse(into.out) as Imported
    expect(imported.leftOut).toBeUndefined()
    expect(imported.workspace?.name).toContain('before.tgz, ')
    expect(readFileSync(css, 'utf8')).toBe('body { color: red; }\n')
  }, 300_000)
})

describe('one place per area (story 684)', () => {
  test("Main's media and Library operations are made gated by kind; a workspace's are not", () => {
    const source = readFileSync(join(ROOT, 'packages/server/src/node-operations.ts'), 'utf8')
    expect(source.match(/\.\.\.kindGated\('media'\)/g)).toHaveLength(1)
    expect(source.match(/\.\.\.kindGated\('library'\)/g)).toHaveLength(1)
  })
})
