/**
 * Story 890: a start folder and a page's own permissions hold in a workspace as in Main, for what
 * was made or moved there, and what a workspace made is nobody's to change from outside it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type Principal, WORKSPACE_OPERATIONS } from '@crombolo/api-management'
import { createElementOperations, userActor } from '@crombolo/content'
import { listOperations, loadSpec } from '@crombolo/contracts'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
  ROOT_ACCESS,
  SYSTEM_MEDIA_TYPE_KEYS,
  typeTemplateKey,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  NodeRepository,
  type NodeRow,
  WorkspaceRepository,
} from '@crombolo/data'
import { createElementPort } from '../packages/server/src/adapters/elements.ts'
import { reachOf } from '../packages/server/src/content-commands/reach.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const KINDS = ['document', 'element', 'media', 'document-blueprint'] as const
type Kind = (typeof KINDS)[number]
const START: Record<Kind, string> = {
  document: 'document',
  element: 'element',
  media: 'media',
  'document-blueprint': 'documentBlueprint',
}

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`
const PROMO = `import { blockType } from '@crombolo/crombolo/schema'

export const promo = blockType({ name: 'Promo', allowInLibrary: true })
`

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-start-folders-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/promo.type.ts': PROMO,
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const page = (await types.byAlias('contentPage'))?.key as string
  const promo = (await types.byAlias('promo'))?.key as string
  const send = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const status = async (...asked: Parameters<typeof send>) => (await send(...asked)).status
  const body = (kind: Kind, name: string, parent: string | null) => ({
    ...(kind === 'media'
      ? { mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder } }
      : { documentType: { id: kind === 'element' ? promo : page } }),
    ...(kind === 'document' ? { template: { id: typeTemplateKey(page) } } : {}),
    parent: parent ? { id: parent } : null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const make = async (
    kind: Kind,
    name: string,
    parent: string | null,
    workspace?: string,
    id?: string,
  ) => {
    const made = await send(
      h,
      'POST',
      `${V1}/${kind}`,
      { ...body(kind, name, parent), ...(id ? { id } : {}) },
      workspace,
    )
    expect(made.status, `${kind} ${name}: ${await made.clone().text()}`).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  /** Something of the kind's to start at: a folder, or for pages and media an item. */
  const folder = async (kind: Kind, name: string) => {
    if (kind === 'document' || kind === 'media') return make(kind, name, null)
    const made = await h.post(`${V1}/${kind}/folder`, { name, parent: null })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const workspace = async (name: string) =>
    ((await (await send(h, 'POST', WORKSPACES, { name })).json()) as { key: string }).key
  /** Someone with every permission but for what `group` says, in the workspaces named. */
  const person = async (
    alias: string,
    workspaces: readonly string[],
    group: Record<string, unknown> = {},
  ) => {
    const made = await h.post(`${V1}/user-group`, {
      name: alias,
      alias,
      sections: [
        'Umb.Section.Content',
        'Crombolo.Section.Pages',
        'Umb.Section.Media',
        'Umb.Section.Library',
      ],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: true,
      elementStartNode: null,
      documentBlueprintRootAccess: true,
      documentBlueprintStartNode: null,
      fallbackPermissions: [...Object.values(D), ...Object.values(E), ...Object.values(M)],
      permissions: [],
      ...group,
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const who = await signInAsGroup(h, alias)
    open.push(who)
    for (const key of workspaces)
      expect(
        await status(h, 'POST', `${WORKSPACES}/${key}/members`, { email: `${alias}@example.com` }),
      ).toBe(200)
    return who
  }
  const startingAt = (kind: Kind, id: string) => ({
    [`${START[kind]}RootAccess`]: false,
    [`${START[kind]}StartNode`]: { id },
  })
  const nameOf = async (kind: Kind, key: string, where?: string) => {
    const read = await send(h, 'GET', `${V1}/${kind}/${key}`, undefined, where)
    return read.status === 200
      ? ((await read.json()) as { variants: Array<{ name: string }> }).variants[0]?.name
      : read.status
  }
  return { h, send, status, body, make, folder, workspace, person, startingAt, nameOf }
}

/** The workspace's operations on one item of a kind, by its key. */
const operationsOn = (kind: Kind) =>
  listOperations(loadSpec()).filter(
    (op) =>
      WORKSPACE_OPERATIONS.has(op.operationId) &&
      op.path.replace(/^.*\/api\/v1\//, '').startsWith(`${kind}/{id}`),
  )

describe(`a start folder in a workspace (${dialectUnderTest})`, () => {
  for (const kind of KINDS)
    test(`${kind}: every operation on one made outside it is refused, and changes nothing`, async () => {
      const s = await site()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const sale = await s.workspace('Sale')
      const who = await s.person('limited', [sale], s.startingAt(kind, inside))
      const theirs = await s.make(kind, 'Theirs', outside, sale)
      const operations = operationsOn(kind)
      expect(operations.length).toBeGreaterThan(3)
      const said: Array<[string, number]> = []
      for (const op of operations)
        said.push([
          op.operationId,
          await s.status(
            who,
            op.method.toUpperCase(),
            op.path.replace('{id}', theirs),
            op.method === 'get' || op.method === 'delete'
              ? undefined
              : { ...s.body(kind, 'Mine now', null), target: { id: inside } },
            sale,
          ),
        ])
      // What a new page would hold is asked of the Content section alone, in Main too.
      const open = ['GetDocumentBlueprintByIdScaffold']
      expect(said.filter(([id, status]) => status !== 403 && !open.includes(id))).toEqual([])
      if (kind !== 'element' && kind !== 'document-blueprint')
        expect(
          await s.status(who, 'POST', `${V1}/${kind}`, s.body(kind, 'Under', theirs), sale),
        ).toBe(403)
      expect(await s.nameOf(kind, theirs, sale)).toBe('Theirs')
    }, 60_000)

  for (const kind of KINDS)
    test(`${kind}: inside it they work as they did, on what they made there too`, async () => {
      const s = await site()
      const inside = await s.folder(kind, 'Inside')
      const sale = await s.workspace('Sale')
      const who = await s.person('limited', [sale], s.startingAt(kind, inside))
      const others = await s.make(kind, 'Another’s', inside, sale)
      const mains = await s.make(kind, 'In Main', inside)
      const made = await s.send(who, 'POST', `${V1}/${kind}`, s.body(kind, 'Mine', inside), sale)
      expect(made.status, await made.clone().text()).toBe(201)
      const mine = made.headers.get('umb-generated-resource') as string
      for (const key of [mine, others, mains]) {
        const at = `${V1}/${kind}/${key}`
        expect(await s.status(who, 'GET', at, undefined, sale)).toBe(200)
        const name = `Renamed ${key}`
        const renamed = { ...s.body(kind, name, null), parent: undefined }
        expect(await s.status(who, 'PUT', at, renamed, sale)).toBe(200)
        expect(await s.nameOf(kind, key, sale)).toBe(name)
      }
      if (kind === 'document' || kind === 'media') {
        const under = await s.send(who, 'POST', `${V1}/${kind}`, s.body(kind, 'Under', mine), sale)
        expect(under.status).toBe(201)
      }
      if (kind === 'document-blueprint') return
      const to = { target: { id: kind === 'document' ? mine : inside } }
      const moved = kind === 'media' ? mains : others
      expect(await s.status(who, 'PUT', `${V1}/${kind}/${moved}/move`, to, sale)).toBe(200)
      expect(await s.status(who, 'GET', `${V1}/${kind}/${moved}`, undefined, sale)).toBe(200)
      expect(
        await s.status(who, 'PUT', `${V1}/${kind}/${mains}/move-to-recycle-bin`, {}, sale),
      ).toBe(200)
    }, 60_000)

  for (const kind of ['document', 'element', 'media'] as const)
    test(`${kind}: one moved there is judged by where it is there, and to change it, in Main too`, async () => {
      const s = await site()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const out = await s.make(kind, 'Moved out', inside)
      const into = await s.make(kind, 'Moved in', outside)
      const below = kind === 'element' ? undefined : await s.make(kind, 'Below', out)
      const sale = await s.workspace('Sale')
      const who = await s.person('limited', [sale], s.startingAt(kind, inside))
      const move = async (key: string, id: string) =>
        expect(
          await s.status(s.h, 'PUT', `${V1}/${kind}/${key}/move`, { target: { id } }, sale),
        ).toBe(200)
      await move(out, outside)
      await move(into, inside)
      const save = { ...s.body(kind, 'Changed', null), parent: undefined }
      const tried = async (key: string) => [
        await s.status(who, 'GET', `${V1}/${kind}/${key}`, undefined, sale),
        await s.status(who, 'PUT', `${V1}/${kind}/${key}`, save, sale),
      ]
      expect(await tried(out)).toEqual([403, 403])
      if (below) expect(await tried(below)).toEqual([403, 403])
      expect(await tried(into)).toEqual([200, 403])
      expect(await s.status(who, 'GET', `${V1}/${kind}/${out}`)).toBe(200)
    }, 60_000)

  test('a workspace’s own copy of a page is judged before Main’s of the same key', async () => {
    const s = await site()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const sale = await s.workspace('Sale')
    const who = await s.person('limited', [sale], s.startingAt('document', inside))
    const key = await s.make('document', 'There', outside, sale)
    await s.make('document', 'In Main', inside, undefined, key)
    expect(await s.status(who, 'GET', `${V1}/document/${key}`, undefined, sale)).toBe(403)
    expect(await s.status(who, 'GET', `${V1}/document/${key}`)).toBe(200)
  }, 60_000)

  test('publishing carries nothing taken from outside', async () => {
    const s = await site()
    const inside = await s.folder('element', 'Inside')
    const outside = await s.folder('element', 'Outside')
    const sale = await s.workspace('Sale')
    const who = await s.person('limited', [sale], s.startingAt('element', inside))
    const theirs = await s.make('element', 'Theirs', outside, sale)
    await s.status(who, 'PUT', `${V1}/element/${theirs}/move`, { target: { id: inside } }, sale)
    expect(await s.status(who, 'POST', `${WORKSPACES}/${sale}/publish`, {})).toBe(403)
    expect(await s.nameOf('element', theirs)).toBe(404)
  }, 60_000)
})

describe(`a page’s own permissions in a workspace (${dialectUnderTest})`, () => {
  const on = (id: string, verbs: string[]) => ({
    permissions: [{ $type: 'DocumentPermissionPresentationModel', document: { id }, verbs }],
  })

  test('are those of the branch it was made on', async () => {
    const s = await site()
    const branch = await s.folder('document', 'Branch')
    const sale = await s.workspace('Sale')
    const page = await s.make('document', 'Page', branch, sale)
    const at = `${V1}/document/${page}`
    const reader = await s.person('readers', [sale], on(branch, [D.Read]))
    expect(await s.status(reader, 'GET', at, undefined, sale)).toBe(200)
    expect(await s.status(reader, 'PUT', at, s.body('document', 'X', null), sale)).toBe(403)
    expect(await s.status(reader, 'DELETE', at, undefined, sale)).toBe(403)
    const nobody = await s.person('nobodies', [sale], on(branch, []))
    expect(await s.status(nobody, 'GET', at, undefined, sale)).toBe(403)
  }, 60_000)

  test('of a page made or moved in beneath one hold the whole branch back', async () => {
    const s = await site()
    const top = await s.folder('document', 'Top')
    const closed = await s.folder('document', 'Closed')
    const sale = await s.workspace('Sale')
    const publish = (who: Harness, key: string) =>
      s.status(
        who,
        'PUT',
        `${V1}/document/${key}/publish-with-descendants`,
        { cultures: [], includeUnpublishedDescendants: true },
        sale,
      )
    const who = await s.person('some', [sale], on(closed, [D.Read]))
    // Published with the workspace, so refused as that and not for want of a permission.
    expect(await publish(who, top)).toBe(409)
    expect(
      await s.status(s.h, 'PUT', `${V1}/document/${closed}/move`, { target: { id: top } }, sale),
    ).toBe(200)
    expect(await publish(who, top)).toBe(403)
  }, 60_000)
})

describe(`from outside a workspace (${dialectUnderTest})`, () => {
  test('what it made is not there, named or not, and stays as it was', async () => {
    const s = await site()
    const sale = await s.workspace('Sale')
    const other = await s.workspace('Other')
    const inside = await s.folder('element', 'Inside')
    const stranger = await s.person('strangers', [other])
    const limited = await s.person('limited', [other], s.startingAt('element', inside))
    const promo = await s.make('element', 'Promo', null, sale)
    const db = s.h.server.db
    const version = await db.q
      .selectFrom('content_version as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select('v.id')
      .where('n.unique_id', '=', promo)
      .executeTakeFirstOrThrow()
    const tried: Array<[string, string, unknown?]> = [
      ['GET', `element/${promo}`],
      ['PUT', `element/${promo}`, s.body('element', 'Theirs', null)],
      ['PUT', `element/${promo}/move-to-recycle-bin`, {}],
      ['DELETE', `element/${promo}`],
      ['POST', `element-version/${version.id}/rollback`],
      ['PUT', `element-version/${version.id}/prevent-cleanup?preventCleanup=true`, {}],
      ['PUT', `document-version/${version.id}/prevent-cleanup?preventCleanup=true`, {}],
      ['DELETE', `recycle-bin/element/${promo}`],
    ]
    for (const [method, path, body] of tried)
      expect([path, await s.status(stranger, method, `${V1}/${path}`, body)]).toEqual([path, 404])
    for (const who of [stranger, limited])
      for (const key of [promo, crypto.randomUUID()])
        expect(await s.status(who, 'GET', `${V1}/element/${key}`, undefined, sale)).toBe(404)
    expect(await s.nameOf('element', promo, sale)).toBe('Promo')
  }, 60_000)

  test('a Library item deleted in one is deleted in Main when it is published', async () => {
    const s = await site()
    const promo = await s.make('element', 'Promo', null)
    const sale = await s.workspace('Sale')
    expect(await s.status(s.h, 'DELETE', `${V1}/element/${promo}`, undefined, sale)).toBe(200)
    expect(await s.nameOf('element', promo)).toBe('Promo')
    const published = await s.send(s.h, 'POST', `${WORKSPACES}/${sale}/publish`, {
      accept: ['page-deleted'],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    expect(await s.nameOf('element', promo)).not.toBe('Promo')
  }, 60_000)
})

describe(`Crombolo’s own routes (${dialectUnderTest})`, () => {
  test('an item’s history is for who may open it', async () => {
    const s = await site()
    const sale = await s.workspace('Sale')
    const at = {
      document: (key: string) => `${BACKOFFICE}/crombolo/api/history/content/${key}/history`,
      element: (key: string) => `${BACKOFFICE}/crombolo/api/history/content/${key}/history`,
      media: (key: string) => `${BACKOFFICE}/crombolo/api/media-history/${key}/history`,
    }
    const starts: Record<string, unknown> = {}
    const made: Array<[string, number, string | undefined]> = []
    for (const kind of ['document', 'element', 'media'] as const) {
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      Object.assign(starts, s.startingAt(kind, inside))
      made.push([at[kind](await s.make(kind, 'Mine', inside, sale)), 200, sale])
      made.push([at[kind](await s.make(kind, 'Theirs', outside, sale)), 404, sale])
      made.push([at[kind](await s.make(kind, 'Main’s', outside)), 404, undefined])
    }
    const who = await s.person('limited', [sale], starts)
    for (const [path, status, where] of made)
      expect([path, await s.status(who, 'GET', path, undefined, where)]).toEqual([path, status])
  }, 60_000)

  test('a Library item is checked as it is written, and as a command finds it', async () => {
    const s = await site()
    const db = s.h.server.db
    const inside = await s.folder('element', 'Inside')
    const outside = await s.folder('element', 'Outside')
    const sale = await s.workspace('Sale')
    const mine = await s.make('element', 'Mine', inside, sale)
    const theirs = await s.make('element', 'Theirs', outside, sale)
    const workspace = Number((await new WorkspaceRepository(db).byKey(sale))?.id)
    const operations = createElementOperations({
      db,
      inWorkspace: true,
      workspace,
      store: (tx) => createElementPort(tx, { nodeState: s.h.server.schema.nodeState, workspace }),
      events: { record: async () => {} },
    })
    const principal = {
      id: crypto.randomUUID(),
      name: 'Shelf',
      isAdmin: false,
      allowedSections: ['Umb.Section.Content', 'Umb.Section.Library'],
      hasAccessToAllLanguages: true,
      languages: [],
      startNodes: {
        document: ROOT_ACCESS,
        media: ROOT_ACCESS,
        element: { root: false, keys: [inside] },
      },
      groups: [{ key: 'g', alias: 'shelf', defaults: Object.values(E), granular: new Map() }],
    }
    const who = userActor(principal)
    const refused = { ok: false, kind: 'forbidden', status: 403 }
    expect(await operations.move(who, theirs, inside)).toMatchObject(refused)
    expect(await operations.trash(who, theirs)).toMatchObject(refused)
    const reach = reachOf(db, principal as unknown as Principal, workspace)
    const nodes = new NodeRepository(db, { workspace })
    const holds = async (key: string) => reach.holds((await nodes.byKey(key)) as NodeRow)
    expect([await holds(mine), await holds(theirs)]).toEqual([true, false])
    expect((await operations.trash(who, mine)).ok).toBe(true)
  }, 60_000)
})
