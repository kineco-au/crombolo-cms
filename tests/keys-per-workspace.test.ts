/**
 * Story 436: an item's key is unique in Main, and within each workspace, so a workspace
 * makes its own copy of a page whatever another holds. A lookup with no workspace answers
 * Main's; a workspace's answers its own first. Every raw query by key is one someone has
 * said which row it answers for: a new one fails here until it is.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { type DataTypeModel, ObjectTypes, SystemNodes } from '@crombolo/core'
import {
  DataTypeRepository,
  type Db,
  NodeRepository,
  PageCommentRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
})

/** Each file's raw queries by key, and why each answers the right row once keys repeat. */
const REVIEWED: Record<string, { count: number; why: string }> = {
  'packages/data/src/schema/area-names.ts': {
    count: 1,
    why: "migration 140: a group's granular permission beside its own row for the same page, whatever workspace made it",
  },
  'packages/data/src/repositories/goes-with.ts': {
    count: 1,
    why: "a type the workspace deletes, its copy and Main's: only what waits in that workspace is then asked of",
  },
  'packages/data/src/id-in-use.ts': {
    count: 1,
    why: "whether a new item's id is in use: Main's row and the row of the workspace it is made in, never another workspace's",
  },
  'packages/data/src/repositories/rule-of-copy.ts': {
    count: 1,
    why: "what an item in the recycle bin was in: Main's only, workspace_id IS NULL, as a workspace has no bin of its own",
  },
  'packages/data/src/repositories/stored-damage.ts': {
    count: 1,
    why: 'whether what a field names is there at all: any row will do, as one only a workspace has is not gone',
  },
  'packages/data/src/schema/form-elements.ts': {
    count: 2,
    why: "the name of a Library element an entry came through: Main's only, workspace_id IS NULL; and a content type, never workspace-made",
  },
  'packages/data/src/schema/file-type-wording.ts': {
    count: 2,
    why: 'the File type and its body: every copy, which ships with the same wording',
  },
  'packages/server/src/content-commands/made.ts': {
    count: 1,
    why: 'whether a key is taken anywhere: refused where more than one row has it, and the one is read again in its own workspace',
  },
  'packages/server/src/media-history.ts': {
    count: 1,
    why: "a media item's files over time: Main's values, and those of the workspace asking",
  },
  'packages/server/src/scheduled-in-main.ts': {
    count: 1,
    why: "the items a workspace just published: Main's only, workspace_id IS NULL",
  },
  'packages/content/src/media-operations.ts': {
    count: 1,
    why: 'a media type, never workspace-made',
  },
  'packages/content/src/operations.ts': { count: 1, why: 'a content type, never workspace-made' },
  'packages/data/src/audit.ts': {
    count: 1,
    why: "the name a workspace has for an item: that workspace's versions only, whichever row under the key they are of",
  },
  'packages/data/src/content-query.ts': { count: 1, why: "Main's object types only" },
  'packages/data/src/overview.ts': { count: 1, why: "Main's document type only" },
  'packages/data/src/repositories/bin-expiry.ts': {
    count: 1,
    why: "Main's bins only, workspace_id IS NULL",
  },
  'packages/data/src/repositories/binned-from.ts': {
    count: 1,
    why: 'filters workspace_id IS NULL',
  },
  'packages/data/src/repositories/changes.ts': { count: 2, why: 'filters workspace_id IS NULL' },
  'packages/data/src/repositories/live-since.ts': {
    count: 1,
    why: "Main's versions only: filters workspace_id IS NULL",
  },
  'packages/data/src/repositories/commerce-references.ts': {
    count: 1,
    why: "the types of Main's pages: the document object type only, whose type is Main's",
  },
  'packages/data/src/repositories/workspaces.ts': {
    count: 1,
    why: 'holdingPages: every copy, since a page held in any workspace counts',
  },
  'packages/transfer/src/import.ts': {
    count: 1,
    why: "where an import's pages stand: Main's only, workspace_id IS NULL",
  },
  'packages/server/src/remote-received.ts': {
    count: 1,
    why: "a received media item: Main's only, workspace_id IS NULL",
  },
  'packages/server/src/remote-published.ts': {
    count: 1,
    why: "a published page's type: Main's only, workspace_id IS NULL",
  },
  'packages/data/src/repositories/type-uses.ts': {
    count: 1,
    why: "a type and every workspace's copy of it: what names any of them uses the type",
  },
  'packages/data/src/repositories/content-types.ts': {
    count: 20,
    why: 'types, a deleted one’s Main row by the key its workspace copy came from among them; Main’s properties, twice, joined to a type of no workspace; whether a parent is a File or a Product catalogue, which its own type key says alike in every copy; a workspace’s own copy of a property, by its own key',
  },
  'packages/data/src/repositories/data-types.ts': {
    count: 5,
    why: "data types, and which of Main's are live: a workspace's copy is under a key of its own (`workspaceRowKey`); a property by key, Main's or the workspace's own",
  },
  'packages/data/src/rejection-notes.ts': {
    count: 1,
    why: "a rejected page: the workspace's own copy, else Main's",
  },
  'packages/data/src/repositories/document-listing.ts': {
    count: 2,
    why: "Main's document type; people by key name either copy's creator",
  },
  'packages/data/src/repositories/documents.ts': {
    count: 2,
    why: "Main's object type only; Main's copy of a page the workspace has its own of",
  },
  'packages/data/src/repositories/dynamic-roots.ts': { count: 1, why: "Main's document type" },
  'packages/data/src/repositories/media-access.ts': {
    count: 2,
    why: "Main's first (byNodeKey); Main's media type (itemAccess)",
  },
  'packages/data/src/repositories/media-listing.ts': {
    count: 2,
    why: "Main's media type; the workspace's own, and Main's it has no copy of",
  },
  'packages/data/src/repositories/members.ts': {
    count: 2,
    why: 'members are never workspace-made',
  },
  'packages/data/src/repositories/nodes.ts': {
    count: 7,
    why: 'byKey and byKeys rank by scope; children and siblings hide Main copies; types by key',
  },
  'packages/data/src/repositories/public-access.ts': { count: 2, why: "Main's first" },
  'packages/data/src/repositories/references.ts': {
    count: 2,
    why: "hides Main's copy where the workspace has its own; every copy of the item itself, Main's and its own",
  },
  'packages/data/src/repositories/templates.ts': { count: 1, why: 'templates' },
  'packages/data/src/repositories/users.ts': {
    count: 3,
    why: "Main's last into a map, so it is kept; one filters workspace_id IS NULL",
  },
  'packages/data/src/schema/image-alt-text.ts': {
    count: 1,
    why: 'a released migration, data types',
  },
  'packages/data/src/schema/media-tree-order.ts': { count: 1, why: 'a released migration' },
  'packages/data/src/schema/template-keys.ts': {
    count: 1,
    why: "a template's derived key, which only a Main template takes: a workspace makes none",
  },
  'packages/data/src/schema/published-names.ts': { count: 1, why: 'permission keys, not nodes' },
  'packages/data/src/schema/workspace-now-live.ts': {
    count: 1,
    why: "the names of a workspace's pages: Main's and its own only",
  },
  'packages/data/src/schema/pruned-permissions.ts': { count: 2, why: 'permission keys, not nodes' },
  'packages/data/src/search.ts': { count: 1, why: 'checks a hit still exists; either row will do' },
  'packages/data/src/repositories/workspace-until.ts': {
    count: 1,
    why: "what was deleted and is live again under its key: Main's only, workspace_id IS NULL, as that is what the change takes down",
  },
  'packages/data/src/repositories/workspace-twins.ts': {
    count: 3,
    why: "workspaces' own copies of what Main has, workspace_id IS NOT NULL, each beside Main's, workspace_id IS NULL",
  },
  'packages/schema/src/check.ts': { count: 2, why: 'types' },
  'packages/schema/src/sync.ts': { count: 1, why: 'types' },
  'packages/server/src/adapters/search-index.ts': { count: 1, why: "Main's first" },
  'packages/server/src/adapters/blueprints.ts': { count: 1, why: 'a content type' },
  'packages/server/src/adapters/content.ts': { count: 1, why: 'a type folder' },
  'packages/server/src/adapters/elements.ts': {
    count: 2,
    why: "Main's element type; every menu, by the type they are of",
  },
  'packages/server/src/approvals.ts': { count: 1, why: 'a content type' },
  'packages/server/src/change-transfer.ts': {
    count: 2,
    why: "types read by their type row; a page's versions, Main's only (publishedBy)",
  },
  'packages/server/src/changes-api.ts': {
    count: 2,
    why: "a media item's type, which every copy shares, and the type's own key",
  },
  'packages/server/src/change-does.ts': {
    count: 1,
    why: "a page live, Main's only, workspace_id IS NULL",
  },
  'packages/server/src/entry-pages.ts': {
    count: 1,
    why: "the page or Library form an entry was sent from: Main's object types only",
  },
  'packages/server/src/file-items.ts': {
    count: 1,
    why: "a File's own row and its parent's: name and type, which a workspace copy shares",
  },
  'packages/server/src/member-admin.ts': { count: 1, why: 'members' },
  'packages/server/src/seed/compile.ts': { count: 2, why: 'a seed, written before any workspace' },
  'packages/server/src/seed/export.ts': { count: 1, why: 'a seed, read from Main' },
  'packages/server/src/seed/values.ts': { count: 2, why: 'a seed, written before any workspace' },
  'packages/server/src/webhooks.ts': { count: 1, why: "Main's first; webhooks are Main's" },
  'packages/server/src/workspace-conflicts.ts': { count: 1, why: 'filters workspace_id IS NULL' },
  'packages/server/src/workspace-marks.ts': {
    count: 1,
    why: "the paths above marked items; both copies' ancestors are marked",
  },
  'packages/server/src/workspaces.ts': { count: 1, why: 'filters workspace_id IS NULL' },
  'packages/server/src/workspace-requests.ts': {
    count: 2,
    why: "a content type; a page's type, which every copy of it shares",
  },
}

const QUERY_BY_KEY = /'([a-z]+\.)?unique_id', '(=|in|not in)'/g

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sources(path, out)
    else if (/\.ts$/.test(name) && !name.endsWith('.d.ts') && !name.endsWith('.gen.ts'))
      out.push(path)
  }
  return out
}

test('every raw query by key says which row it answers', () => {
  const found: Record<string, number> = {}
  for (const pkg of readdirSync('packages')) {
    const src = join('packages', pkg, 'src')
    if (!statSync(join('packages', pkg)).isDirectory()) continue
    try {
      statSync(src)
    } catch {
      continue
    }
    for (const file of sources(src)) {
      const count = [...readFileSync(file, 'utf8').matchAll(QUERY_BY_KEY)].length
      if (count > 0) found[file] = count
    }
  }
  const unreviewed = Object.entries(found).filter(([file, n]) => REVIEWED[file]?.count !== n)
  expect(
    unreviewed.map(([file, n]) => `${file}: ${n}, reviewed ${REVIEWED[file]?.count ?? 0}`),
    'a new query by key: say in REVIEWED which row it answers once keys repeat (story 436)',
  ).toEqual([])
})

describe(`a key in Main and in workspaces (${dialectUnderTest})`, () => {
  async function twoCopies() {
    const db = await migratedDb()
    dbs.push(db)
    const workspaces = new WorkspaceRepository(db)
    const one = await workspaces.open({ name: 'One', ownerKey: crypto.randomUUID() })
    const two = await workspaces.open({ name: 'Two', ownerKey: crypto.randomUUID() })
    const key = crypto.randomUUID()
    const nodes = new NodeRepository(db)
    const shared = await nodes.create({
      key,
      parentId: SystemNodes.Root,
      objectType: ObjectTypes.Document,
      text: 'Main',
    })
    const mine = await nodes.create({
      key,
      parentId: SystemNodes.Root,
      objectType: ObjectTypes.WorkspaceDocument,
      text: 'One',
      workspaceId: one.id,
    })
    const theirs = await nodes.create({
      key,
      parentId: SystemNodes.Root,
      objectType: ObjectTypes.WorkspaceDocument,
      text: 'Two',
      workspaceId: two.id,
    })
    return { db, one, two, key, shared, mine, theirs }
  }

  test('each workspace makes its own, and a lookup answers its scope’s', async () => {
    const { db, one, two, key, shared, mine, theirs } = await twoCopies()
    expect(new Set([shared.id, mine.id, theirs.id]).size).toBe(3)
    expect((await new NodeRepository(db).byKey(key))?.id).toBe(shared.id)
    expect((await new NodeRepository(db, { workspace: one.id }).byKey(key))?.id).toBe(mine.id)
    expect((await new NodeRepository(db, { workspace: two.id }).byKey(key))?.id).toBe(theirs.id)
    expect((await new NodeRepository(db).byKeys([key])).map((n) => n.id)).toEqual([shared.id])
    expect(
      (await new NodeRepository(db, { workspace: one.id }).byKeys([key])).map((n) => n.id),
    ).toEqual([mine.id])
    // A workspace's children show its own copy, never Main's beside it.
    const children = await new NodeRepository(db).children(
      SystemNodes.Root,
      ObjectTypes.Document,
      0,
      100,
      false,
      [],
      one.id,
    )
    expect(children.items.filter((n) => n.key === key).map((n) => n.id)).toEqual([mine.id])
  })

  test('a rejected page’s thread is on its workspace’s copy, else Main’s, never another’s', async () => {
    const { db, one, key, shared, mine } = await twoCopies()
    const third = await new WorkspaceRepository(db).open({
      name: 'Three',
      ownerKey: crypto.randomUUID(),
    })
    const comments = new PageCommentRepository(db)
    const nodeOf = async (workspaceId: number) => {
      const { thread } = await comments.onRejection({
        workspaceId,
        item: { kind: 'page', key, name: 'Page' },
        author: { key: crypto.randomUUID(), name: 'Sam' },
        text: 'Why',
        told: [],
      })
      return (await comments.thread(thread))?.nodeId
    }
    expect(await nodeOf(one.id)).toBe(mine.id)
    expect(await nodeOf(third.id)).toBe(shared.id)
    await new NodeRepository(db).delete(shared.id)
    const fourth = await new WorkspaceRepository(db).open({
      name: 'Four',
      ownerKey: crypto.randomUUID(),
    })
    expect(await nodeOf(fourth.id)).toBe(0)
  })

  test('data types saved together in Main go by Main’s, whatever a workspace’s copy is', async () => {
    const db = await migratedDb()
    dbs.push(db)
    const one = await new WorkspaceRepository(db).open({
      name: 'One',
      ownerKey: crypto.randomUUID(),
    })
    const main = new DataTypeRepository(db)
    const there = new DataTypeRepository(db, { workspace: one })
    const named = (name: string): DataTypeModel => ({
      key: crypto.randomUUID(),
      alias: name.toLowerCase(),
      name,
      editorAlias: 'Umbraco.TextBox',
      editorUiAlias: null,
      dbType: 'Nvarchar',
      values: [],
      parentKey: null,
    })
    const [gone, kept] = [named('Gone'), named('Kept')]
    for (const model of [gone, kept]) {
      await main.save(model)
      await there.save(model)
    }
    await main.retire(gone.key)
    await there.delete(kept.key)
    const saved: string[] = []
    await main.saveAll([gone, kept], (model, save) => {
      saved.push(model.name)
      return save()
    })
    expect(saved).toEqual(['Gone'])
    expect((await main.byKeys([gone.key, kept.key])).map(({ name }) => name)).toEqual([
      'Gone',
      'Kept',
    ])
    expect(await there.byKey(kept.key)).toBeUndefined()
  })

  test('Main never holds two under one key, nor a workspace two of its own', async () => {
    const { db, one, key } = await twoCopies()
    const nodes = new NodeRepository(db)
    await expect(
      nodes.create({
        key,
        parentId: SystemNodes.Root,
        objectType: ObjectTypes.Document,
        text: 'X',
      }),
    ).rejects.toThrow()
    await expect(
      nodes.create({
        key,
        parentId: SystemNodes.Root,
        objectType: ObjectTypes.WorkspaceDocument,
        text: 'Y',
        workspaceId: one.id,
      }),
    ).rejects.toThrow()
  })
})
