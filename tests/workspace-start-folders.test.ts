/**
 * Story 890: a start folder and a page's own permissions hold in a workspace as in Main, for what
 * was made or moved there, and what a workspace made is nobody's to change from outside it.
 */
import { describe, expect, test } from 'bun:test'
import { type Principal, WORKSPACE_OPERATIONS } from '@crombolo/api-management'
import { createElementOperations, userActor } from '@crombolo/content'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { DocumentPermissions as D, ElementPermissions as E, ROOT_ACCESS } from '@crombolo/core'
import { NodeRepository, type NodeRow, WorkspaceRepository } from '@crombolo/data'
import { createElementPort } from '../packages/server/src/adapters/elements.ts'
import { reachOf } from '../packages/server/src/content-commands/reach.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import {
  closeSites,
  KINDS,
  type Kind,
  WORKSPACES,
  workspaceSite,
} from './support/workspace-site.ts'

closeSites()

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
      const s = await workspaceSite()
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
      const s = await workspaceSite()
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
      const s = await workspaceSite()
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
    const s = await workspaceSite()
    const inside = await s.folder('document', 'Inside')
    const outside = await s.folder('document', 'Outside')
    const sale = await s.workspace('Sale')
    const who = await s.person('limited', [sale], s.startingAt('document', inside))
    const key = await s.make('document', 'There', outside, sale)
    await s.make('document', 'In Main', inside, undefined, key)
    expect(await s.status(who, 'GET', `${V1}/document/${key}`, undefined, sale)).toBe(403)
    expect(await s.status(who, 'GET', `${V1}/document/${key}`)).toBe(200)
  }, 60_000)

  for (const kind of ['document', 'element', 'media'] as const)
    test(`${kind}: theirs is moved, binned and deleted there, and never into or out of what is outside`, async () => {
      const s = await workspaceSite()
      const inside = await s.folder(kind, 'Inside')
      const outside = await s.folder(kind, 'Outside')
      const sale = await s.workspace('Sale')
      const who = await s.person('limited', [sale], s.startingAt(kind, inside))
      const nested = kind !== 'element'
      const theirs = nested ? await s.make(kind, 'Their folder', outside, sale) : outside
      const others = await s.make(kind, 'Theirs', theirs, sale)
      const ours = nested ? await s.make(kind, 'Our folder', inside, sale) : inside
      const [one, two, three] = [
        await s.make(kind, 'One', inside, sale),
        await s.make(kind, 'Two', ours, sale),
        await s.make(kind, 'Three', ours, sale),
      ]
      const at = (key: string, act = '') => `${V1}/${kind}/${key}${act}`
      const to = (id: string | null) => ({ target: id ? { id } : null })
      for (const target of [theirs, outside, null])
        expect(await s.status(who, 'PUT', at(one, '/move'), to(target), sale)).toBe(403)
      expect(await s.status(who, 'PUT', at(others, '/move'), to(ours), sale)).toBe(403)
      expect(await s.status(who, 'PUT', at(others, '/move-to-recycle-bin'), {}, sale)).toBe(403)
      expect(await s.status(who, 'DELETE', at(others), undefined, sale)).toBe(403)
      if (nested) {
        const sorting = { parent: { id: theirs }, sorting: [{ id: others, sortOrder: 0 }] }
        expect(await s.status(who, 'PUT', `${V1}/${kind}/sort`, sorting, sale)).toBe(403)
      }
      expect(await s.nameOf(kind, others, sale)).toBe('Theirs')
      expect(await s.status(who, 'PUT', at(one, '/move'), to(ours), sale)).toBe(200)
      expect(await s.status(who, 'PUT', at(two, '/move-to-recycle-bin'), {}, sale)).toBe(200)
      expect(await s.status(who, 'DELETE', at(three), undefined, sale)).toBe(200)
      for (const key of [two, three]) expect(await s.nameOf(kind, key, sale)).toBe(404)
      expect(await s.nameOf(kind, one, sale)).toBe('One')
    }, 60_000)

  test('publishing carries nothing taken from outside', async () => {
    const s = await workspaceSite()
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
    const s = await workspaceSite()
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
    const s = await workspaceSite()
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
    const s = await workspaceSite()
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
    // Someone kept to a folder is refused what has no place in it, whether or not it exists (988).
    for (const [who, answer] of [
      [stranger, 404],
      [limited, 403],
    ] as const)
      for (const key of [promo, crypto.randomUUID()])
        expect(await s.status(who, 'GET', `${V1}/element/${key}`, undefined, sale)).toBe(answer)
    expect(await s.nameOf('element', promo, sale)).toBe('Promo')
  }, 60_000)

  test('a Library item deleted in one is deleted in Main when it is published', async () => {
    const s = await workspaceSite()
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
    const s = await workspaceSite()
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
    const s = await workspaceSite()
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
