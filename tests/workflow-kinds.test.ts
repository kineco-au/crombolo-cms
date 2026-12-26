/**
 * Story 673: a workflow covers everything of a kind (media, the Library, types and code,
 * settings) beside the pages it covers. A workspace changing a covered kind needs that
 * workflow's approval, even with no page in it; a kind several workflows name needs each.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { componentMiddleware } from '@crombolo/common'
import { previewWorkspaceMerge } from '@crombolo/content'
import { SYSTEM_MEDIA_TYPE_KEYS, typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  UserGroupRepository,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import {
  canonicalWorkflow,
  loadSchemaDirectory,
  setupPlacesOf,
  setupText,
  updateWorkflow,
  workflowVersion,
} from '@crombolo/schema'
import { encodePng, REMOTE_API_PATH, workflowKindOfFile, workspaceCoverage } from '@crombolo/server'
import { coversOf, kindsWith } from '../packages/backoffice-host/plugin/workflow-covers-model.js'
import { coversWords } from '../packages/backoffice-host/plugin/workspace-request-model.js'
import { itemOf } from '../packages/backoffice-host/plugin/workspace-review-model.js'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'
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

const POLICY = `import { pageType } from '@crombolo/crombolo/schema'

export const policy = pageType({ name: 'Policy', allowAtRoot: true })
`

const covering = (alias: string, name: string, applies: string, group: string, imports = '') =>
  `import { workflow } from '@crombolo/crombolo/schema'
${imports}
export const ${alias} = workflow({
  name: '${name}',
  appliesTo: ${applies},
  publishersMaySkip: false,
  stages: [{ alias: '${group}', name: '${name} stage', approvers: ['${group}'], sendBack: 'editor' }],
})
`

const MEDIA_REVIEW = covering('mediaReview', 'Media review', "{ kinds: ['media'] }", 'media')
const BRAND_MEDIA = covering('brandMedia', 'Brand', "{ kinds: ['library', 'media'] }", 'brand')
const CODE_REVIEW = covering('codeReview', 'Code review', "{ kinds: ['types'] }", 'code')
const LEGAL = covering(
  'legalReview',
  'Legal',
  '{ contentTypes: [policy] }',
  'legal',
  "import { policy } from '../content-types/policy.type.ts'\n",
)

function schemaSite(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-kinds-'))
  made.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return join(root, 'schema')
}

describe('a workflow names the kinds it covers (story 673)', () => {
  test('the schema reads them, and two workflows may name the same kind', () => {
    const loaded = loadSchemaDirectory(
      schemaSite({
        'components/workflows/mediaReview.ts': MEDIA_REVIEW,
        'components/workflows/brandMedia.ts': BRAND_MEDIA,
      }),
    )
    expect(loaded.problems).toEqual([])
    const kinds = Object.fromEntries(
      (loaded.set.workflows ?? []).map((w) => [w.alias, w.appliesTo.kinds]),
    )
    // In their own order, whatever order the file names them in.
    expect(kinds).toEqual({ mediaReview: ['media'], brandMedia: ['media', 'library'] })
  })

  test('a kind there is not is refused', () => {
    const loaded = loadSchemaDirectory(
      schemaSite({
        'components/workflows/mediaReview.ts': MEDIA_REVIEW.replace("['media']", "['images']"),
      }),
    )
    expect(loaded.problems.map((p) => p.message).join('\n')).toContain(
      'expected one of media, library, types, settings',
    )
  })

  test('written back out as they were; a workflow naming none keeps its version', () => {
    const loaded = loadSchemaDirectory(
      schemaSite({ 'components/workflows/brandMedia.ts': BRAND_MEDIA }),
    )
    const brand = loaded.set.workflows?.[0]
    if (!brand) throw new Error('no workflow')
    expect(canonicalWorkflow(brand)).toContain(
      'applies-to = { branches = [], content-types = [], kinds = ["media", "library"] }',
    )
    const text = setupText(
      join(dirname(loaded.files.get('workflow:brandMedia') as string), 'brandMedia.ts'),
      undefined,
      { kind: 'workflow', workflow: brand },
      setupPlacesOf(loaded),
    )
    expect(text).toContain("kinds: ['media', 'library']")
    const none = { ...brand, appliesTo: { branches: [], contentTypes: [] } }
    expect(canonicalWorkflow(none)).toContain('applies-to = { branches = [], content-types = [] }')
    expect(workflowVersion({ ...none, appliesTo: { ...none.appliesTo, kinds: [] } })).toBe(
      workflowVersion(none),
    )
  })

  test('an update adds and takes away kinds, keeping the rest', () => {
    const loaded = loadSchemaDirectory(
      schemaSite({ 'components/workflows/mediaReview.ts': MEDIA_REVIEW }),
    )
    const media = loaded.set.workflows?.[0]
    if (!media) throw new Error('no workflow')
    const more = updateWorkflow(media, { addKinds: ['settings', 'library'] })
    expect(more.ok && more.workflow.appliesTo.kinds).toEqual(['media', 'library', 'settings'])
    const less = updateWorkflow(media, { name: 'Pictures', removeKinds: ['media'] })
    expect(less.ok && less.workflow.appliesTo.kinds).toBeUndefined()
    expect(updateWorkflow(media, { removeKinds: ['types'] })).toEqual({
      ok: false,
      reason: '"mediaReview" does not cover types',
    })
  })

  test('a file is of the kind a merge’s permissions put it in', () => {
    expect(
      [
        'schema/content-types/policy.ts',
        'schema/data-types/richText.ts',
        'components/content-types/policy.type.ts',
        'components/forms/contact.ts',
        'components/parts/header.tsx',
        'stylesheets/site.css',
        'scripts/site.js',
        'components/actions/cart.ts',
      ].map(workflowKindOfFile),
    ).toEqual(['types', 'types', 'types', 'types', 'types', 'types', 'types', 'types'])
    expect(['settings/seo.jsonl'].map(workflowKindOfFile)).toEqual(['settings'])
    // Story 708: a webhook is the environment's own, of no kind.
    expect(
      [
        'schema/webhooks/orders.ts',
        'schema/languages.ts',
        'content/dictionary.jsonl',
        'schema/schema.ts',
      ].map(workflowKindOfFile),
    ).toEqual([undefined, undefined, undefined, undefined])
  })

  test('the back office: the Covers box’s kinds, the list, and what a workflow is asked', () => {
    expect(kindsWith(['settings'], 'media', true)).toEqual(['media', 'settings'])
    expect(kindsWith(['media', 'settings'], 'media', false)).toEqual(['settings'])
    expect(coversOf({ branches: ['a'], contentTypes: ['policy'], kinds: ['types', 'media'] })).toBe(
      '1 branch(es), policy, Media, Types and code',
    )
    expect(
      coversWords([
        { kind: 'page' },
        { kind: 'types' },
        { kind: 'types' },
        { kind: 'settings' },
        { kind: 'library' },
      ]),
    ).toBe(
      '1 page, 1 edited · 1 Library item, 1 edited · 2 changes to types and code, 2 edited · 1 change to settings, 1 edited',
    )
    expect(itemOf({ kind: 'types', key: 'stylesheets/site.css' })).toEqual({
      path: 'stylesheets/site.css',
    })
    expect(itemOf({ kind: 'media', key: 'abc' })).toEqual({ page: 'abc' })
  })
})

describe('the command line (story 673)', () => {
  test('workflows new --kind writes the kinds, and workflows show names them', () => {
    const local = localSite('workflow-kinds')
    made.push(local.dir)
    const created = cli(local, [
      'workflows',
      'new',
      'mediaReview',
      '--kind',
      'media',
      '--kind',
      'settings',
      '--approver',
      'editor',
    ])
    expect(created.code, created.out + created.err).toBe(0)
    const file = join(local.dir, 'components', 'workflows', 'mediaReview.ts')
    expect(readFileSync(file, 'utf8')).toContain("appliesTo: { kinds: ['media', 'settings'] },")
    const shown = cli(local, ['workflows', 'show', 'mediaReview'])
    expect(shown.code, shown.out + shown.err).toBe(0)
    expect(shown.out).toContain('everything in  Media, Settings')
    const json = cli(local, ['workflows', 'show', 'mediaReview', '--json'])
    expect(JSON.parse(json.out).appliesTo.kinds).toEqual(['media', 'settings'])
    const updated = cli(local, ['workflows', 'update', 'mediaReview', '--remove-kind', 'settings'])
    expect(updated.code, updated.out + updated.err).toBe(0)
    expect(readFileSync(file, 'utf8')).toContain("appliesTo: { kinds: ['media'] },")
  })
})

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const png = () =>
  encodePng({ width: 2, height: 2, data: new Uint8Array(16).fill(255) }) as Uint8Array<ArrayBuffer>

interface Shown {
  state: string
  workflows: Array<{ workflow: { name: string }; state: string }>
}

async function site(workflows: Record<string, string>, config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workflow-kinds-'))
  made.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': POLICY,
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'css/site.css': 'body { color: black; }\n',
    ...workflows,
  })
  const admin = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
      ...config,
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  const people: Record<string, Harness> = {}
  for (const alias of ['legal', 'media', 'brand', 'code']) {
    expect(
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias,
        name: alias,
        sections: [...writer.sections, 'approvals'],
      }),
    ).toBe('saved')
    people[alias] = await signInAsGroup(admin, alias)
    open.push(people[alias] as Harness)
  }
  const call = (method: string, path: string, body?: unknown, workspace?: string) =>
    admin.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const opened = async (name: string) =>
    ((await (await ok(await call('POST', WORKSPACES, { name }), 201)).json()) as { key: string })
      .key
  const image = async (name: string, workspace: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([png()], 'dot.png'))
    await ok(await admin.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
    await ok(
      await call(
        'POST',
        `${V1}/media`,
        {
          mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
          parent: null,
          values: [
            {
              alias: 'umbracoFile',
              culture: null,
              segment: null,
              value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
            },
          ],
          variants: [{ culture: null, segment: null, name }],
        },
        workspace,
      ),
      201,
    )
  }
  const policy = async (name: string, workspace: string) => {
    const typeKey = (await new ContentTypeRepository(db).byAlias('policy'))?.key as string
    await ok(
      await call(
        'POST',
        `${V1}/document`,
        {
          documentType: { id: typeKey },
          template: { id: typeTemplateKey(typeKey) },
          parent: null,
          values: [],
          variants: [{ culture: null, segment: null, name }],
        },
        workspace,
      ),
      201,
    )
  }
  const stylesheet = async (workspace: string) =>
    ok(
      await call(
        'PUT',
        `${V1}/stylesheet/${encodeURIComponent('/site.css')}`,
        { content: 'body { color: red; }\n' },
        workspace,
      ),
    )
  const coverage = async (key: string) => {
    const found = (await new WorkspaceRepository(db).byKey(key)) as Workspace
    return workspaceCoverage(db, found, await previewWorkspaceMerge(db, undefined, found))
  }
  const covers = async (key: string) =>
    Object.fromEntries(
      (await coverage(key)).workflows.map((w) => [
        w.workflow.name,
        w.items.map((i) => `${i.kind}:${i.name}`).sort(),
      ]),
    )
  const findings = async (key: string) =>
    (
      await admin.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/publish`)
    ).findings.map((f) => f.id)
  const send = async (key: string) =>
    ok(await call('POST', `${WORKSPACES}/${key}/send`, { accept: await findings(key) }), 201)
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const asked = (who: string, key: string, accept?: string[]) =>
    remote(people[who] as Harness, 'POST', `approvals/workspaces/${key}/approve`, { accept })
  const approve = async (who: string, key: string, accept?: string[]) =>
    (await (await ok(await asked(who, key, accept))).json()) as Shown
  const inFull = async (who: string, key: string) =>
    (await (
      await ok(await remote(people[who] as Harness, 'GET', `approvals/workspaces/${key}`))
    ).json()) as {
      groups: Array<{ workflow: { name: string }; items: Array<{ kind: string; name: string }> }>
      uncovered: Array<{ kind: string; name: string }>
    }
  return {
    admin,
    root,
    people,
    call,
    ok,
    opened,
    image,
    policy,
    stylesheet,
    coverage,
    covers,
    send,
    approve,
    asked,
    inFull,
  }
}

const CART_ACTION = "export function add() {\n  return 'added'\n}\n"
const CART_MORE = "export function add() {\n  return 'more'\n}\n"
const GIFT_ACTION = "export function give() {\n  return 'given'\n}\n"

/** A workspace that changes the cart's action and makes a gift's (stories 722, 723). */
async function actionsChanged(s: Awaited<ReturnType<typeof site>>, name: string): Promise<string> {
  const key = await s.opened(name)
  await s.ok(
    await s.call(
      'PUT',
      `${V1}/partial-view/${encodeURIComponent('/actions/cart.ts')}`,
      { content: CART_MORE },
      key,
    ),
  )
  await s.ok(
    await s.call(
      'POST',
      `${V1}/partial-view`,
      { name: 'gift.ts', parent: { path: '/actions' }, content: GIFT_ACTION },
      key,
    ),
    201,
  )
  return key
}

describe(`a workspace changing a kind a workflow covers (${dialectUnderTest}, story 673)`, () => {
  test('a workspace of media only needs the media workflow', async () => {
    const s = await site({ 'components/workflows/mediaReview.ts': MEDIA_REVIEW })
    const key = await s.opened('New photos')
    await s.image('Harbour', key)
    expect(await s.covers(key)).toEqual({ 'Media review': ['media:Harbour'] })
    // Covered, it is not merged directly.
    expect((await s.call('POST', `${WORKSPACES}/${key}/publish`, {})).status).toBe(409)
    await s.send(key)
    const full = await s.inFull('media', key)
    expect(full.groups.map((g) => [g.workflow.name, g.items.map((i) => i.name)])).toEqual([
      ['Media review', ['Harbour']],
    ])
    expect((await s.approve('media', key)).state).toBe('published')
  })

  test('a kind beside pages: each workflow is asked for its own, the rest rides along', async () => {
    const s = await site({
      'components/workflows/legalReview.ts': LEGAL,
      'components/workflows/codeReview.ts': CODE_REVIEW,
    })
    const key = await s.opened('Cookies')
    await s.policy('Cookie policy', key)
    await s.stylesheet(key)
    await s.image('Banner', key)
    expect(await s.covers(key)).toEqual({
      Legal: ['page:Cookie policy'],
      'Code review': ['types:site.css'],
    })
    expect((await s.coverage(key)).uncovered.map((i) => `${i.kind}:${i.name}`)).toEqual([
      'media:Banner',
    ])
    await s.send(key)
    const full = await s.inFull('code', key)
    expect(full.groups.map((g) => [g.workflow.name, g.items.map((i) => i.name)]).sort()).toEqual([
      ['Code review', ['site.css']],
      ['Legal', ['Cookie policy']],
    ])
    expect((await s.approve('legal', key)).state).toBe('waiting')
    expect((await s.approve('code', key)).state).toBe('published')
  })

  test('a workspace’s action covered by Types and code (story 722)', async () => {
    const s = await site({
      'components/workflows/codeReview.ts': CODE_REVIEW,
      'components/actions/cart.ts': CART_ACTION,
    })
    const key = await actionsChanged(s, 'Cart')
    expect(await s.covers(key)).toEqual({ 'Code review': ['types:cart.ts', 'types:gift.ts'] })
    expect((await s.coverage(key)).uncovered).toEqual([])
  })

  test('Types and code stops a workspace of actions only, and its approval merges them (story 723)', async () => {
    const s = await site({
      'components/workflows/codeReview.ts': CODE_REVIEW,
      'components/actions/cart.ts': CART_ACTION,
    })
    const key = await actionsChanged(s, 'Cart')
    const direct = await s.call('POST', `${WORKSPACES}/${key}/publish`, {})
    expect(direct.status).toBe(409)
    expect(readFileSync(join(s.root, 'components/actions/cart.ts'), 'utf8')).toBe(CART_ACTION)
    await s.send(key)
    const full = await s.inFull('code', key)
    expect(full.groups.map((g) => [g.workflow.name, g.items.map((i) => i.name)])).toEqual([
      ['Code review', ['cart.ts', 'gift.ts']],
    ])
    // The Inbox's comparison of one, as its approver opens it.
    const compared = await (s.people.code as Harness).call(
      `${WORKSPACES}/${key}/changes/diff?path=${encodeURIComponent('components/actions/cart.ts')}`,
    )
    expect(compared.status, await compared.clone().text()).toBe(200)
    expect(JSON.stringify(await compared.json())).toContain('more')
    expect((await s.approve('code', key)).state).toBe('published')
    expect(readFileSync(join(s.root, 'components/actions/cart.ts'), 'utf8')).toBe(CART_MORE)
    expect(readFileSync(join(s.root, 'components/actions/gift.ts'), 'utf8')).toBe(GIFT_ACTION)
  })

  test('Types and code stops a workspace of a route, and its approval merges it (story 769)', async () => {
    const routed = (path: string) =>
      `import { ok, route } from '@crombolo/common'\n\nexport const one = route('${path}', { GET: () => ok('one') })\n`
    const s = await site({
      'components/workflows/codeReview.ts': CODE_REVIEW,
      'components/routes/one.ts': routed('/api/one'),
    })
    const key = await s.opened('Routes')
    await s.ok(
      await s.call(
        'PUT',
        `${V1}/partial-view/${encodeURIComponent('/routes/one.ts')}`,
        { content: routed('/api/two') },
        key,
      ),
    )
    const answers = async (path: string) =>
      (await s.admin.server.fetch(new Request(`${ORIGIN}${path}`))).status
    expect((await s.call('POST', `${WORKSPACES}/${key}/publish`, {})).status).toBe(409)
    // Story 842: that /api/one goes is for its approver to accept.
    await s.ok(await s.call('POST', `${WORKSPACES}/${key}/send`, {}), 201)
    expect(await answers('/api/two')).toBe(404)
    expect((await s.asked('code', key)).status).toBe(409)
    expect((await s.approve('code', key, ['route-removed:/api/one'])).state).toBe('published')
    expect([await answers('/api/one'), await answers('/api/two')]).toEqual([404, 200])
  })

  test('Types and code stops a workspace of a middleware, and its approval merges it (story 771)', async () => {
    const s = await site(
      { 'components/workflows/codeReview.ts': CODE_REVIEW },
      { middleware: { request: [componentMiddleware()] } },
    )
    const key = await s.opened('Middleware')
    const content = `import { defineRequestMiddleware } from '@crombolo/common'

export const busy = defineRequestMiddleware({ name: 'Busy', matcher: '/busy' }, () => new Response('busy'))
`
    await s.ok(
      await s.call(
        'POST',
        `${V1}/partial-view`,
        { name: 'busy.ts', parent: { path: '/middleware' }, content },
        key,
      ),
      201,
    )
    const busy = async () => (await s.admin.server.fetch(new Request(`${ORIGIN}/busy`))).text()
    expect((await s.call('POST', `${WORKSPACES}/${key}/publish`, {})).status).toBe(409)
    await s.ok(await s.call('POST', `${WORKSPACES}/${key}/send`, {}), 201)
    expect(await busy()).not.toBe('busy')
    expect((await s.approve('code', key)).state).toBe('published')
    expect(await busy()).toBe('busy')
  })

  test('a workflow of pages only lets an action ride along (story 723)', async () => {
    const s = await site({
      'components/workflows/legalReview.ts': LEGAL,
      'components/actions/cart.ts': CART_ACTION,
    })
    // Actions only: no workflow covers it, so it merges at once.
    const alone = await actionsChanged(s, 'Cart')
    expect(await s.covers(alone)).toEqual({})
    await s.ok(await s.call('POST', `${WORKSPACES}/${alone}/publish`, {}))
    expect(readFileSync(join(s.root, 'components/actions/cart.ts'), 'utf8')).toBe(CART_MORE)

    // Beside a covered page: Legal's approval merges both.
    const key = await s.opened('Cookies')
    await s.policy('Cookie policy', key)
    const later = CART_MORE.replace("'more'", "'most'")
    await s.ok(
      await s.call(
        'PUT',
        `${V1}/partial-view/${encodeURIComponent('/actions/cart.ts')}`,
        { content: later },
        key,
      ),
    )
    expect(await s.covers(key)).toEqual({ Legal: ['page:Cookie policy'] })
    expect((await s.coverage(key)).uncovered.map((i) => `${i.kind}:${i.name}`)).toEqual([
      'types:cart.ts',
    ])
    await s.send(key)
    expect((await s.approve('legal', key)).state).toBe('published')
    expect(readFileSync(join(s.root, 'components/actions/cart.ts'), 'utf8')).toBe(later)
  })

  test('an administrator merges one without approval, with a reason (stories 672, 723)', async () => {
    const s = await site({
      'components/workflows/codeReview.ts': CODE_REVIEW,
      'components/actions/cart.ts': CART_ACTION,
    })
    const key = await actionsChanged(s, 'Cart')
    const done = (await (
      await s.ok(
        await s.call('POST', `${WORKSPACES}/${key}/without-approval`, { reason: 'Checkout down' }),
      )
    ).json()) as { request: { state: string } }
    expect(done.request.state).toBe('published')
    expect(readFileSync(join(s.root, 'components/actions/cart.ts'), 'utf8')).toBe(CART_MORE)
    expect(readFileSync(join(s.root, 'components/actions/gift.ts'), 'utf8')).toBe(GIFT_ACTION)
  })

  test('a kind two workflows cover needs both', async () => {
    const s = await site({
      'components/workflows/mediaReview.ts': MEDIA_REVIEW,
      'components/workflows/brandMedia.ts': BRAND_MEDIA,
    })
    const key = await s.opened('Campaign')
    await s.image('Poster', key)
    expect(await s.covers(key)).toEqual({
      'Media review': ['media:Poster'],
      Brand: ['media:Poster'],
    })
    const sent = (await (await s.send(key)).json()) as Shown
    expect(sent.workflows.map((w) => w.workflow.name).sort()).toEqual(['Brand', 'Media review'])
    expect((await s.approve('media', key)).state).toBe('waiting')
    expect((await s.approve('brand', key)).state).toBe('published')
  })
})
