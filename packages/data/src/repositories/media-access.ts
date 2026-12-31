/**
 * Who may read and change media (story 196): a rule on a folder or item, and
 * each item's own policies and creator. docs/media.md, "Protected media".
 *
 * Rules are few — one per folder given permissions — so the nearest one is
 * found from `node.path`, as `PublicAccessRepository.entryFor` finds a page's.
 * An item's settings are columns on its `content` row, so a library of
 * millions of files holds no rule rows for them.
 */

import {
  type DocumentAggregate,
  type DocumentValue,
  FILE_VALUE_EDITORS,
  fileAddress,
  type MediaItemAccess,
  type MediaPolicy,
  type MediaRule,
  mediaFileOf,
  mediaFiles,
  NEW_MEDIA_READ,
  NEW_MEDIA_WRITE,
  type NewMediaRead,
  type NewMediaWrite,
  nearestMediaRule,
  normaliseUuid,
  ObjectTypes,
  parseMediaPolicy,
  SYSTEM_MEDIA_TYPE_KEYS,
  stampedPolicies,
} from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'

export interface MediaAccessGroup {
  name: string
  read: boolean
  write: boolean
}

/** Story 850: groups by the names `now` gives them; two that come to one name do what either did. Pure. */
export function mediaGroupsRenamed(
  groups: readonly MediaAccessGroup[],
  now: (name: string) => string,
): MediaAccessGroup[] {
  const out = new Map<string, MediaAccessGroup>()
  for (const group of groups) {
    const name = now(group.name)
    const held = out.get(name.toLowerCase())
    out.set(name.toLowerCase(), {
      ...group,
      name: held && name === group.name ? held.name : name,
      read: group.read || held?.read === true,
      write: group.write || held?.write === true,
    })
  }
  return [...out.values()]
}

export interface MediaAccessMember {
  key: string
  read: boolean
  write: boolean
}

/** A rule as it is set on one folder or item. */
export interface MediaAccessInput {
  nodeKey: string
  publicRead: boolean
  groups: readonly MediaAccessGroup[]
  members?: readonly MediaAccessMember[]
  newRead: NewMediaRead | null
  newWrite: NewMediaWrite | null
  /** File types a member may upload below (story 198); none when absent. */
  memberTypes?: readonly string[]
  memberMaxBytes?: number | null
}

export interface MediaAccessEntry extends MediaAccessInput {
  nodeId: number
  groups: MediaAccessGroup[]
  memberTypes: string[]
  memberMaxBytes: number | null
}

/** The item a `/media/…` path names, with what decides who may read it. */
export interface MediaByUrl {
  id: number
  key: string
  path: string
  trashed: boolean
  access: MediaItemAccess
  rule: MediaRule | undefined
  /** False for a file an earlier version had, and the item no longer shows (story 846). */
  current: boolean
}

/** A rule in the shape `memberMay` reads. Pure. */
export const ruleOf = (entry: MediaAccessEntry): MediaRule => ({
  nodeId: entry.nodeId,
  publicRead: entry.publicRead,
  readGroups: entry.groups.filter((g) => g.read).map((g) => g.name),
  writeGroups: entry.groups.filter((g) => g.write).map((g) => g.name),
  readMembers: entry.members?.filter((m) => m.read).map((m) => m.key),
  writeMembers: entry.members?.filter((m) => m.write).map((m) => m.key),
  newRead: entry.newRead,
  newWrite: entry.newWrite,
  memberTypes: entry.memberTypes,
  memberMaxBytes: entry.memberMaxBytes,
})

/** A stored list of member file types: lowercase names, each once. Pure. */
export const memberTypesOf = (value: unknown): string[] =>
  typeof value === 'string'
    ? [
        ...new Set(
          value
            .split(',')
            .map((name) => name.trim().toLowerCase())
            .filter(Boolean),
        ),
      ]
    : []

const storedTypes = (types: readonly string[] | undefined): string | null => {
  const list = memberTypesOf((types ?? []).join(','))
  return list.length > 0 ? list.join(',') : null
}
const storedBytes = (bytes: number | null | undefined): number | null =>
  typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : null

const newRead = (value: unknown): NewMediaRead | null =>
  NEW_MEDIA_READ.includes(value as NewMediaRead) ? (value as NewMediaRead) : null
const newWrite = (value: unknown): NewMediaWrite | null =>
  NEW_MEDIA_WRITE.includes(value as NewMediaWrite) ? (value as NewMediaWrite) : null

/** An item's own settings from its `content` columns; null policies are `inherit`. */
export const itemAccessOf = (row: Record<string, unknown>): MediaItemAccess => ({
  readPolicy: parseMediaPolicy(row.read_policy),
  writePolicy: parseMediaPolicy(row.write_policy),
  creatorMemberKey: row.creator_member_key ? normaliseUuid(String(row.creator_member_key)) : null,
})

/** Whether a file's row says nothing of who may see or change it. Pure. */
const unsaid = (row: { type_key: unknown; read_policy: unknown; write_policy: unknown }) =>
  row.read_policy === null &&
  row.write_policy === null &&
  normaliseUuid(String(row.type_key)) !== normaliseUuid(SYSTEM_MEDIA_TYPE_KEYS.Folder)

const stored = (policy: MediaPolicy): string | null => (policy === 'inherit' ? null : policy)

/** The `/media/…` paths a node's upload and image cropper values name. Pure. */
export function filesOf(values: readonly DocumentValue[]): string[] {
  const urls = new Set<string>()
  for (const value of values) {
    if (!value.editorAlias || !FILE_VALUE_EDITORS.has(value.editorAlias)) continue
    const file = mediaFileOf({ values: [{ ...value, alias: 'umbracoFile' }] })
    if (file) urls.add(file)
  }
  return [...urls]
}

/**
 * Records where a node's files are served, so `/media/…` serves only files
 * something owns: a media item's on its `content` row, anything else's — a
 * page's upload field — in `node_file`.
 */
export async function recordFiles(
  db: Db,
  kind: string,
  nodeId: number,
  aggregate: Pick<DocumentAggregate, 'values'>,
): Promise<void> {
  if (kind === 'media') {
    const files = mediaFiles(aggregate.values)
    const byLanguage = files.some((file) => file.culture !== null)
    const was = await db.q
      .selectFrom('content')
      .select('file_url')
      .where('node_id', '=', nodeId)
      .executeTakeFirst()
    const now = byLanguage ? await firstFile(db, files) : mediaFileOf(aggregate)
    await db.q.updateTable('content').set({ file_url: now }).where('node_id', '=', nodeId).execute()
    // A file replaced is its versions' still (story 846).
    const kept = was?.file_url && was.file_url !== now ? [was.file_url] : []
    await answerForFiles(db, nodeId, [
      ...kept,
      ...(byLanguage ? files.map((file) => file.src) : []),
    ])
    return
  }
  await recordNodeFiles(db, [{ nodeId, values: aggregate.values }])
}

/** The default language's file, or the first there is. */
async function firstFile(db: Db, files: ReturnType<typeof mediaFiles>): Promise<string | null> {
  const main = await db.q
    .selectFrom('language')
    .select('iso_code')
    .where('is_default', '=', db.dialect.boolValue(true) as boolean)
    .executeTakeFirst()
  const own = files.find(
    (file) => file.culture?.toLowerCase() === String(main?.iso_code ?? '').toLowerCase(),
  )
  return (own ?? files[0])?.src ?? null
}

/**
 * An item answers for each file any language or version of it has until it leaves the store,
 * so one it no longer shows still goes with the item (stories 581, 846).
 */
export async function answerForFiles(
  db: Db,
  nodeId: number,
  urls: readonly string[],
): Promise<void> {
  if (urls.length === 0) return
  const held = await db.q
    .selectFrom('media_file')
    .select('url')
    .where('node_id', '=', nodeId)
    .execute()
  const added = [...new Set(urls)].filter((url) => !held.some((row) => row.url === url))
  if (added.length > 0)
    await db.q
      .insertInto('media_file')
      .values(added.map((url) => ({ node_id: nodeId, url })))
      .execute()
}

/** The media item answering for each of these addresses, in any language. */
export async function fileOwners(db: Db, urls: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const of = (rows: ReadonlyArray<{ url: string | null; id: unknown }>) => {
    for (const row of rows) if (row.url && !out.has(row.url)) out.set(row.url, Number(row.id))
  }
  for (const some of inChunks([...new Set(urls)]))
    of(
      await db.q
        .selectFrom('content as c')
        .innerJoin('node as n', 'n.id', 'c.node_id')
        .select(['c.file_url as url', 'n.id'])
        .where('c.file_url', 'in', some)
        .where('n.node_object_type', '=', ObjectTypes.Media)
        .orderBy('n.trashed')
        .orderBy('n.id')
        .execute(),
    )
  for (const some of inChunks(urls.filter((url) => !out.has(url))))
    of(
      await db.q
        .selectFrom('media_file as f')
        .innerJoin('node as n', 'n.id', 'f.node_id')
        .select(['f.url', 'n.id'])
        .where('f.url', 'in', some)
        .where('n.node_object_type', '=', ObjectTypes.Media)
        .orderBy('n.trashed')
        .orderBy('n.id')
        .execute(),
    )
  return out
}

/** Files asked about at a time: a large bin is emptied in few statements (story 246). */
const FILES = 5_000

/** The files items and all below them answer for, in every language. */
export async function filesOfNodes(
  db: Db,
  of: { branch: NodeRow } | { ids: readonly number[] },
): Promise<string[]> {
  const out = new Set<string>()
  const add = (rows: ReadonlyArray<{ url: string | null }>) => {
    for (const row of rows) if (row.url) out.add(row.url)
  }
  const read = async (within: number[] | NodeRow) => {
    add(
      await db.q
        .selectFrom('node as n')
        .innerJoin('content as c', 'c.node_id', 'n.id')
        .select('c.file_url as url')
        .where('c.file_url', 'is not', null)
        .where('n.node_object_type', '=', ObjectTypes.Media)
        .where((eb) =>
          Array.isArray(within)
            ? eb('n.id', 'in', within)
            : eb.or([eb('n.id', '=', within.id), eb('n.path', 'like', `${within.path},%`)]),
        )
        .execute(),
    )
    add(
      await db.q
        .selectFrom('node as n')
        .innerJoin('media_file as f', 'f.node_id', 'n.id')
        .select('f.url')
        .where((eb) =>
          Array.isArray(within)
            ? eb('n.id', 'in', within)
            : eb.or([eb('n.id', '=', within.id), eb('n.path', 'like', `${within.path},%`)]),
        )
        .execute(),
    )
    // One made in a workspace has its file in its values alone.
    for (const row of await fileRows(db)
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .where('n.node_object_type', '=', ObjectTypes.WorkspaceMedia)
      .where((eb) =>
        Array.isArray(within)
          ? eb('n.id', 'in', within)
          : eb.or([eb('n.id', '=', within.id), eb('n.path', 'like', `${within.path},%`)]),
      )
      .execute()) {
      const url = fileAddress(row.varchar_value ?? row.text_value)
      if (url) out.add(url)
    }
  }
  if ('branch' in of) await read(of.branch)
  else for (const ids of inChunks(of.ids, FILES)) await read(ids)
  return [...out]
}

/**
 * Which of these files nothing holds any more, once `nodeIds` were written or are gone: not an
 * item or a page, any version of one in any language (story 846), or an open workspace.
 * `without` leaves out values about to go.
 */
export async function filesNotNeeded(
  db: Db,
  urls: readonly string[],
  nodeIds: readonly number[] = [],
  without: ReadonlySet<number> = new Set(),
): Promise<string[]> {
  const asked = [...new Set(urls)].filter(Boolean)
  if (asked.length === 0) return []
  const needed = new Set<string>()
  const owners = new Set(nodeIds)
  for (const some of inChunks(asked, FILES)) {
    for (const row of await db.q
      .selectFrom('content')
      .select('file_url as url')
      .where('file_url', 'in', some)
      .execute())
      needed.add(String(row.url))
    for (const row of await db.q
      .selectFrom('node_file')
      .select('url')
      .where('url', 'in', some)
      .execute())
      needed.add(String(row.url))
    for (const row of await db.q
      .selectFrom('media_file')
      .select('node_id')
      .where('url', 'in', some)
      .execute())
      owners.add(Number(row.node_id))
  }
  for (const ids of inChunks([...owners]))
    for (const row of await fileRows(db)
      .where('v.node_id', 'in', ids)
      .where('v.workspace_id', 'is', null)
      .execute()) {
      const src = without.has(Number(row.id))
        ? null
        : fileAddress(row.varchar_value ?? row.text_value)
      if (src) needed.add(src)
    }
  const open = await db.q.selectFrom('workspace').select('id').where('state', '=', 'open').execute()
  for (const ids of inChunks(open.map((row) => Number(row.id))))
    for (const src of await filesInWorkspaces(db, ids)) needed.add(src)
  return asked.filter((url) => !needed.has(url))
}

/** The files these workspaces' items have there now: a workspace keeps no earlier ones. */
async function filesInWorkspaces(db: Db, ids: readonly number[]): Promise<Set<string>> {
  const latest = new Map<string, string | null>()
  for (const row of await fileRows(db)
    .select([
      'v.node_id',
      'v.workspace_id',
      'v.property_type_id',
      'v.language_id',
      'v.segment',
      'v.environment',
    ])
    .where('v.workspace_id', 'in', ids)
    .orderBy('v.id')
    .execute())
    latest.set(
      [
        row.workspace_id,
        row.node_id,
        row.property_type_id,
        row.language_id,
        row.segment,
        row.environment,
      ].join('|'),
      fileAddress(row.varchar_value ?? row.text_value) ?? null,
    )
  return new Set([...latest.values()].filter((src) => src !== null))
}

/** Every value naming a file, in any version, language or workspace. */
const fileRows = (db: Db) =>
  db.q
    .selectFrom('property_value as v')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .select(['v.id', 'v.varchar_value', 'v.text_value'])
    .where('d.editor_alias', 'in', [...FILE_VALUE_EDITORS])

/** The files items answer for beside the one each shows, by address, a batch at a time. */
export async function keptFiles(
  db: Db,
  after: string,
  limit: number,
): Promise<Array<{ url: string; nodeId: number }>> {
  const urls = await db.q
    .selectFrom('media_file')
    .select('url')
    .distinct()
    .where('url', '>', after)
    .orderBy('url')
    .limit(limit)
    .execute()
  if (urls.length === 0) return []
  const rows = await db.q
    .selectFrom('media_file')
    .select(['url', 'node_id'])
    .where(
      'url',
      'in',
      urls.map((row) => row.url),
    )
    .orderBy('url')
    .execute()
  return rows.map((row) => ({ url: row.url, nodeId: Number(row.node_id) }))
}

/**
 * Which of these files an item, or one in the workspace read, still answers for: any other
 * left the store when it was replaced.
 */
export async function filesAnswered(
  db: Db,
  urls: readonly string[],
  workspace?: number,
): Promise<Set<string>> {
  const out = new Set<string>()
  if (workspace !== undefined)
    for (const src of await filesInWorkspaces(db, [workspace])) if (urls.includes(src)) out.add(src)
  for (const some of inChunks(new Set(urls))) {
    for (const row of await db.q
      .selectFrom('content')
      .select('file_url as url')
      .where('file_url', 'in', some)
      .execute())
      out.add(String(row.url))
    for (const row of await db.q
      .selectFrom('media_file')
      .select('url')
      .where('url', 'in', some)
      .execute())
      out.add(row.url)
  }
  return out
}

/** Which of these files Main's items show now, in some language. */
export async function filesShown(db: Db, urls: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const some of inChunks(urls)) {
    for (const row of await db.q
      .selectFrom('content')
      .select('file_url as url')
      .where('file_url', 'in', some)
      .execute())
      out.add(String(row.url))
    const owners = await db.q
      .selectFrom('media_file')
      .select('node_id')
      .distinct()
      .where('url', 'in', some)
      .execute()
    for (const ids of inChunks(owners.map((row) => Number(row.node_id))))
      for (const row of await fileRows(db)
        .where('v.node_id', 'in', ids)
        .where('v.workspace_id', 'is', null)
        .where('v.is_current', '=', db.dialect.boolValue(true) as boolean)
        .execute()) {
        const src = fileAddress(row.varchar_value ?? row.text_value)
        if (src) out.add(src)
      }
  }
  return out
}

/** Items no longer answer for files gone from the store. */
export async function forgetFiles(db: Db, urls: readonly string[]): Promise<void> {
  for (const some of inChunks(new Set(urls), FILES))
    await db.q.deleteFrom('media_file').where('url', 'in', some).execute()
}

/** The same of several items, none of them media. */
export async function recordNodeFiles(
  db: Db,
  items: ReadonlyArray<{ nodeId: number; values: readonly DocumentValue[] }>,
): Promise<void> {
  for (const some of inChunks(items))
    await db.q
      .deleteFrom('node_file')
      .where(
        'node_id',
        'in',
        some.map((item) => item.nodeId),
      )
      .execute()
  const rows = items.flatMap(({ nodeId, values }) =>
    filesOf(values).map((url) => ({ node_id: nodeId, url })),
  )
  for (const some of inChunks(rows)) await db.q.insertInto('node_file').values(some).execute()
}

interface EntryRow {
  id: number
  node_id: number
  node_key: string
  public_read: unknown
  new_read: string | null
  new_write: string | null
  member_types: string | null
  member_max_bytes: unknown
}

const entries = (db: Db) =>
  db.q
    .selectFrom('media_access as a')
    .innerJoin('node as n', 'n.id', 'a.node_id')
    .select([
      'a.id',
      'a.node_id',
      'n.unique_id as node_key',
      'a.public_read',
      'a.new_read',
      'a.new_write',
      'a.member_types',
      'a.member_max_bytes',
    ])

export class MediaAccessRepository {
  #db: Db
  #nodes: NodeRepository
  #workspace: number | undefined

  /** With a workspace, an item made there is set too, and has it still once it is published. */
  constructor(db: Db, { workspace }: { workspace?: number } = {}) {
    this.#db = db
    this.#workspace = workspace
    this.#nodes = new NodeRepository(db, { workspace })
  }

  async #media(key: string): Promise<NodeRow | undefined> {
    const node = await this.#nodes.byKey(key)
    const made =
      this.#workspace !== undefined &&
      node?.objectType === ObjectTypes.WorkspaceMedia &&
      node.workspaceId === this.#workspace
    return node && (made || node.objectType === ObjectTypes.Media) ? node : undefined
  }

  async #hydrate(rows: readonly EntryRow[]): Promise<MediaAccessEntry[]> {
    if (rows.length === 0) return []
    const ids = rows.map((row) => Number(row.id))
    const groups = await this.#db.q
      .selectFrom('media_access_rule')
      .select(['media_access_id', 'member_group', 'can_read', 'can_write'])
      .where('media_access_id', 'in', ids)
      .orderBy('member_group')
      .execute()
    const members = await this.#db.q
      .selectFrom('media_access_member')
      .select(['media_access_id', 'member_key', 'can_read', 'can_write'])
      .where('media_access_id', 'in', ids)
      .orderBy('member_key')
      .execute()
    return rows.map((row) => ({
      ...(members.some((m) => Number(m.media_access_id) === Number(row.id))
        ? {
            members: members
              .filter((m) => Number(m.media_access_id) === Number(row.id))
              .map((m) => ({
                key: normaliseUuid(m.member_key),
                read: fromDbBool(m.can_read),
                write: fromDbBool(m.can_write),
              })),
          }
        : {}),
      nodeId: Number(row.node_id),
      nodeKey: normaliseUuid(String(row.node_key)),
      publicRead: fromDbBool(row.public_read),
      newRead: newRead(row.new_read),
      newWrite: newWrite(row.new_write),
      memberTypes: memberTypesOf(row.member_types),
      memberMaxBytes: storedBytes(
        row.member_max_bytes === null || row.member_max_bytes === undefined
          ? null
          : Number(row.member_max_bytes),
      ),
      groups: groups
        .filter((g) => Number(g.media_access_id) === Number(row.id))
        .map((g) => ({
          name: String(g.member_group),
          read: fromDbBool(g.can_read),
          write: fromDbBool(g.can_write),
        })),
    }))
  }

  /** Story 544: Main's rules, each with the folder or item it is set on. */
  async entries(): Promise<MediaAccessEntry[]> {
    const rows = await entries(this.#db)
      .where('n.workspace_id', 'is', null)
      .orderBy('n.unique_id')
      .execute()
    return this.#hydrate(rows)
  }

  /**
   * Story 544: Main's items that set their own policies, but for those a member
   * uploaded, which stay where they were made.
   */
  async carriedItemPolicies(): Promise<
    Array<{ nodeKey: string; readPolicy: MediaPolicy; writePolicy: MediaPolicy }>
  > {
    const rows = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .select(['n.unique_id', 'c.read_policy', 'c.write_policy', 'c.creator_member_key'])
      .where('n.node_object_type', '=', ObjectTypes.Media)
      .where('n.workspace_id', 'is', null)
      .where('c.creator_member_key', 'is', null)
      .where((eb) =>
        eb.or([eb('c.read_policy', 'is not', null), eb('c.write_policy', 'is not', null)]),
      )
      .orderBy('n.unique_id')
      .execute()
    return rows.map((row) => {
      const access = itemAccessOf(row)
      return {
        nodeKey: normaliseUuid(String(row.unique_id)),
        readPolicy: access.readPolicy,
        writePolicy: access.writePolicy,
      }
    })
  }

  /** Every rule, in three queries: what a request deciding over many items reads. */
  async allRules(): Promise<MediaRule[]> {
    const rows = await entries(this.#db).execute()
    return (await this.#hydrate(rows)).map(ruleOf)
  }

  /** Story 931: the rules set on these nodes themselves; one with none is absent. */
  async ofNodes(nodeIds: readonly number[]): Promise<MediaAccessEntry[]> {
    if (nodeIds.length === 0) return []
    return this.#hydrate(
      await entries(this.#db)
        .where('a.node_id', 'in', [...nodeIds])
        .execute(),
    )
  }

  /** Story 931: the own settings of these items, by node. */
  async itemsAccess(nodeIds: readonly number[]): Promise<Map<number, MediaItemAccess>> {
    const out = new Map<number, MediaItemAccess>()
    for (const ids of inChunks(new Set(nodeIds)))
      for (const row of await this.#db.q
        .selectFrom('content')
        .select(['node_id', 'read_policy', 'write_policy', 'creator_member_key'])
        .where('node_id', 'in', ids)
        .execute())
        out.set(Number(row.node_id), itemAccessOf(row))
    return out
  }

  /** The rule set on this folder or item itself, if any. */
  async byNodeKey(nodeKey: string): Promise<MediaAccessEntry | undefined> {
    // Story 436: Main's item under the key first.
    const rows = await entries(this.#db)
      .where('n.unique_id', '=', normaliseUuid(nodeKey))
      .orderBy((eb) => eb.case().when('n.workspace_id', 'is', null).then(0).else(1).end())
      .execute()
    return (await this.#hydrate(rows))[0]
  }

  /**
   * The rule that governs a node: its own, else its nearest ancestor's;
   * `above` skips its own, as for the defaults a new file is given.
   */
  async ruleFor(
    nodeKey: string,
    options: { above?: boolean } = {},
  ): Promise<MediaAccessEntry | undefined> {
    const node = await this.#nodes.byKey(nodeKey)
    return node ? this.#nearest(node.path, options.above ? node.id : undefined) : undefined
  }

  async #nearest(path: string, skip?: number): Promise<MediaAccessEntry | undefined> {
    const ids = path
      .split(',')
      .map(Number)
      .filter((id) => Number.isFinite(id) && id > 0 && id !== skip)
    if (ids.length === 0) return undefined
    const rows = await entries(this.#db)
      .where('a.node_id', 'in', ids)
      .orderBy('n.level', 'desc')
      .limit(1)
      .execute()
    return (await this.#hydrate(rows))[0]
  }

  /** Sets the rule on a media folder or item, replacing any; undefined when it is not media. */
  async save(input: MediaAccessInput): Promise<MediaAccessEntry | undefined> {
    const node = await this.#media(input.nodeKey)
    if (!node) return undefined
    const now = DbDate.toDb(new Date())
    await this.#db.transaction(async (tx) => {
      const existing = await tx.q
        .selectFrom('media_access')
        .select('id')
        .where('node_id', '=', node.id)
        .executeTakeFirst()
      let id = existing ? Number(existing.id) : undefined
      const values = {
        public_read: tx.dialect.boolValue(input.publicRead) as boolean | number,
        new_read: input.newRead,
        new_write: input.newWrite,
        member_types: storedTypes(input.memberTypes),
        member_max_bytes: storedBytes(input.memberMaxBytes),
      }
      if (id === undefined) {
        await tx.q
          .insertInto('media_access')
          .values({ node_id: node.id, ...values, create_date: now, update_date: now })
          .execute()
        const created = await tx.q
          .selectFrom('media_access')
          .select('id')
          .where('node_id', '=', node.id)
          .executeTakeFirst()
        id = Number(created?.id)
      } else {
        await tx.q
          .updateTable('media_access')
          .set({ ...values, update_date: now })
          .where('id', '=', id)
          .execute()
        await tx.q.deleteFrom('media_access_rule').where('media_access_id', '=', id).execute()
      }
      const seen = new Set<string>()
      await tx.q.deleteFrom('media_access_member').where('media_access_id', '=', id).execute()
      const memberKeys = new Set<string>()
      for (const member of input.members ?? []) {
        const key = normaliseUuid(member.key)
        if (memberKeys.has(key) || (!member.read && !member.write)) continue
        memberKeys.add(key)
        await tx.q
          .insertInto('media_access_member')
          .values({
            media_access_id: id,
            member_key: key,
            can_read: tx.dialect.boolValue(member.read) as boolean | number,
            can_write: tx.dialect.boolValue(member.write) as boolean | number,
          })
          .execute()
      }
      for (const group of input.groups) {
        const name = group.name.trim()
        if (name === '' || seen.has(name.toLowerCase()) || (!group.read && !group.write)) continue
        seen.add(name.toLowerCase())
        await tx.q
          .insertInto('media_access_rule')
          .values({
            media_access_id: id,
            member_group: name,
            can_read: tx.dialect.boolValue(group.read) as boolean | number,
            can_write: tx.dialect.boolValue(group.write) as boolean | number,
          })
          .execute()
      }
    })
    return this.byNodeKey(input.nodeKey)
  }

  /** Story 850: every rule names its groups as `now` does; two that come to one name are one. */
  async renameGroups(now: (name: string) => string): Promise<void> {
    const rows = await this.#db.q.selectFrom('media_access_rule').selectAll().execute()
    const ids = new Set(
      rows
        .filter((r) => now(String(r.member_group)) !== String(r.member_group))
        .map((r) => Number(r.media_access_id)),
    )
    for (const id of ids) {
      const groups = mediaGroupsRenamed(
        rows
          .filter((r) => Number(r.media_access_id) === id)
          .map((r) => ({
            name: String(r.member_group),
            read: fromDbBool(r.can_read),
            write: fromDbBool(r.can_write),
          })),
        now,
      )
      await this.#db.q.deleteFrom('media_access_rule').where('media_access_id', '=', id).execute()
      await this.#db.q
        .insertInto('media_access_rule')
        .values(
          groups.map((g) => ({
            media_access_id: id,
            member_group: g.name,
            can_read: this.#db.dialect.boolValue(g.read) as boolean | number,
            can_write: this.#db.dialect.boolValue(g.write) as boolean | number,
          })),
        )
        .execute()
    }
  }

  /** Takes the rule off a folder or item, which then follows the one above it. */
  async remove(nodeKey: string): Promise<boolean> {
    const own = await this.byNodeKey(nodeKey)
    if (!own) return false
    await this.#db.transaction(async (tx) => {
      await tx.q
        .deleteFrom('media_access_rule')
        .where('media_access_id', 'in', (eb) =>
          eb.selectFrom('media_access').select('id').where('node_id', '=', own.nodeId),
        )
        .execute()
      await tx.q.deleteFrom('media_access').where('node_id', '=', own.nodeId).execute()
    })
    return true
  }

  /** An item's own settings; undefined when it is not media. */
  async itemAccess(nodeKey: string): Promise<MediaItemAccess | undefined> {
    if (this.#workspace !== undefined) {
      const node = await this.#media(nodeKey)
      return node && (await this.itemsAccess([node.id])).get(node.id)
    }
    const row = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .select(['c.read_policy', 'c.write_policy', 'c.creator_member_key'])
      .where('n.unique_id', '=', normaliseUuid(nodeKey))
      .where('n.node_object_type', '=', ObjectTypes.Media)
      .executeTakeFirst()
    return row ? itemAccessOf(row) : undefined
  }

  /** Whether a publish gives a file made in the workspace what its folder gives new files. */
  async stampedAtPublish(nodeKey: string): Promise<boolean> {
    const node = await this.#media(nodeKey)
    const row = node?.workspaceId ? (await this.#newRows([node.id]))[0] : undefined
    return row !== undefined && unsaid(row)
  }

  #newRows(ids: readonly number[]) {
    return this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .innerJoin('node as t', 't.id', 'c.content_type_id')
      .select([
        'n.id',
        'n.unique_id',
        'n.path',
        't.unique_id as type_key',
        'c.read_policy',
        'c.write_policy',
        'c.creator_member_key',
      ])
      .where('n.id', 'in', [...ids])
      .execute()
  }

  /**
   * Gives media a workspace made, now in Main, what a file uploaded where each is would get, but
   * for one with policies of its own: `said` by the workspace's media access, or set on it.
   */
  async stampPublished(
    nodeIds: readonly number[],
    said: ReadonlyMap<string, { readPolicy: MediaPolicy; writePolicy: MediaPolicy }> = new Map(),
  ): Promise<void> {
    if (nodeIds.length === 0) return
    const rules = new Map((await this.allRules()).map((rule) => [rule.nodeId, rule]))
    const alike = new Map<string, { read: string | null; write: string | null; ids: number[] }>()
    for (const ids of inChunks(new Set(nodeIds)))
      for (const row of await this.#newRows(ids)) {
        const above = String(row.path).split(',').slice(0, -1).join(',')
        const policies =
          said.get(normaliseUuid(String(row.unique_id))) ??
          (unsaid(row) ? stampedPolicies(nearestMediaRule(above, rules)) : itemAccessOf(row))
        const [read, write] = [stored(policies.readPolicy), stored(policies.writePolicy)]
        if (read === row.read_policy && write === row.write_policy) continue
        const same = alike.get(`${read}|${write}`) ?? { read, write, ids: [] }
        same.ids.push(Number(row.id))
        alike.set(`${read}|${write}`, same)
      }
    for (const { read, write, ids } of alike.values())
      for (const some of inChunks(ids))
        await this.#db.q
          .updateTable('content')
          .set({ read_policy: read, write_policy: write })
          .where('node_id', 'in', some)
          .execute()
  }

  /** Sets who may see and change an item itself; false when it is not media. */
  async setItemAccess(
    nodeKey: string,
    policies: { readPolicy: MediaPolicy; writePolicy: MediaPolicy },
  ): Promise<boolean> {
    const node = await this.#media(nodeKey)
    if (!node) return false
    await this.#db.q
      .updateTable('content')
      .set(
        // One made in a workspace says it inherits, or its publish would give it its folder's.
        node.workspaceId
          ? { read_policy: policies.readPolicy, write_policy: policies.writePolicy }
          : {
              read_policy: stored(policies.readPolicy),
              write_policy: stored(policies.writePolicy),
            },
      )
      .where('node_id', '=', node.id)
      .execute()
    return true
  }

  /** Records the member who created an item; null clears it. */
  async setCreator(nodeKey: string, memberKey: string | null): Promise<boolean> {
    const node = await this.#media(nodeKey)
    if (!node) return false
    await this.#db.q
      .updateTable('content')
      .set({ creator_member_key: memberKey ? normaliseUuid(memberKey) : null })
      .where('node_id', '=', node.id)
      .execute()
    return true
  }

  /**
   * Gives a new item the policies the nearest rule above it sets for new
   * files, and records its creator when a member made it.
   */
  async stampNew(
    nodeKey: string,
    creatorMemberKey: string | null = null,
  ): Promise<MediaItemAccess | undefined> {
    const node = await this.#media(nodeKey)
    if (!node) return undefined
    const above = await this.#nearest(node.path, node.id)
    const policies = stampedPolicies(above ? ruleOf(above) : undefined)
    const creator = creatorMemberKey ? normaliseUuid(creatorMemberKey) : null
    await this.#db.q
      .updateTable('content')
      .set({
        read_policy: stored(policies.readPolicy),
        write_policy: stored(policies.writePolicy),
        creator_member_key: creator,
      })
      .where('node_id', '=', node.id)
      .execute()
    return { ...policies, creatorMemberKey: creator }
  }

  /**
   * The item whose file is served at a `/media/…` path, its settings and the
   * nearest rule, through the `file_url` index; undefined when none owns it.
   * Indexed lookups: the item, its nearest rule among its ancestors, then that rule.
   */
  async byUrl(urls: string | readonly string[]): Promise<MediaByUrl | undefined> {
    const wanted = [...new Set(typeof urls === 'string' ? [urls] : urls)]
    if (wanted.length === 0) return undefined
    const items = this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .select([
        'n.id',
        'n.unique_id',
        'n.path',
        'n.trashed',
        'c.read_policy',
        'c.write_policy',
        'c.creator_member_key',
      ])
      .where('n.node_object_type', '=', ObjectTypes.Media)
      .orderBy('n.id')
    let row = await items.where('c.file_url', 'in', wanted).limit(1).executeTakeFirst()
    let current = row !== undefined
    if (!row) {
      // Another language's file (story 581), or an earlier version's (story 846).
      const answering = await items
        .innerJoin('media_file as f', 'f.node_id', 'n.id')
        .where('f.url', 'in', wanted)
        .execute()
      if (answering.length === 0) return undefined
      const showing = await this.#showing(
        answering.map((each) => Number(each.id)),
        wanted,
      )
      current = showing !== undefined
      row = answering.find((each) => Number(each.id) === showing) ?? answering[0]
    }
    if (!row) return undefined
    // The nearest rule above it, by the ancestor ids its path already holds: a
    // lookup per ancestor rather than a match against every node (story 246).
    const ancestors = String(row.path)
      .split(',')
      .map(Number)
      .filter((id) => id > 0)
    const nearest =
      ancestors.length === 0
        ? undefined
        : await this.#db.q
            .selectFrom('media_access as a')
            .innerJoin('node as an', 'an.id', 'a.node_id')
            .select('a.id')
            .where('a.node_id', 'in', ancestors)
            .orderBy('an.level', 'desc')
            .limit(1)
            .executeTakeFirst()
    const ruleRows = nearest
      ? await entries(this.#db).where('a.id', '=', Number(nearest.id)).execute()
      : []
    const entry = (await this.#hydrate(ruleRows))[0]
    return {
      id: Number(row.id),
      key: normaliseUuid(String(row.unique_id)),
      path: String(row.path),
      trashed: fromDbBool(row.trashed),
      access: itemAccessOf(row),
      rule: entry ? ruleOf(entry) : undefined,
      current,
    }
  }

  /** Which of these items shows one of the files now, in some language. */
  async #showing(nodeIds: readonly number[], urls: readonly string[]): Promise<number | undefined> {
    const rows = await fileRows(this.#db)
      .select('v.node_id')
      .where('v.node_id', 'in', [...nodeIds])
      .where('v.workspace_id', 'is', null)
      .where('v.is_current', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    const found = rows.find((row) =>
      urls.includes(fileAddress(row.varchar_value ?? row.text_value) ?? ''),
    )
    return found && Number(found.node_id)
  }

  /** The media items whose values in an open workspace, now or before, name one of these files. */
  async inWorkspaces(
    urls: readonly string[],
  ): Promise<Array<{ workspaceId: number; workspaceKey: string; nodeId: number }>> {
    if (urls.length === 0) return []
    const rows = await fileRows(this.#db)
      .innerJoin('workspace as w', 'w.id', 'v.workspace_id')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select(['v.workspace_id', 'v.node_id', 'w.key as workspace_key'])
      .where('w.state', '=', 'open')
      .where('n.node_object_type', 'in', [ObjectTypes.Media, ObjectTypes.WorkspaceMedia])
      .where((eb) =>
        eb.or(
          urls.flatMap((url) => [
            eb('v.varchar_value', 'like', `%${url}%`),
            eb('v.text_value', 'like', `%${url}%`),
          ]),
        ),
      )
      .orderBy('v.workspace_id')
      .orderBy('v.id')
      .execute()
    const out = new Map<string, { workspaceId: number; workspaceKey: string; nodeId: number }>()
    for (const row of rows)
      out.set(`${row.workspace_id}|${row.node_id}`, {
        workspaceId: Number(row.workspace_id),
        workspaceKey: normaliseUuid(String(row.workspace_key)),
        nodeId: Number(row.node_id),
      })
    return [...out.values()]
  }

  /**
   * Whether something other than a media item owns this file — a page's,
   * element's or member's upload value — and so is served as before.
   */
  async ownedElsewhere(urls: readonly string[]): Promise<boolean> {
    if (urls.length === 0) return false
    const rows = await this.#db.q
      .selectFrom('node_file')
      .select('node_id')
      .where('url', 'in', urls)
      .limit(1)
      .execute()
    return rows.length > 0
  }

  /** Whether any page, element or member names this file, in any version or workspace. */
  async inAnyValue(url: string): Promise<boolean> {
    const row = await this.#db.q
      .selectFrom('property_value')
      .select('id')
      .where((eb) =>
        eb.or([eb('varchar_value', 'like', `%${url}%`), eb('text_value', 'like', `%${url}%`)]),
      )
      .limit(1)
      .executeTakeFirst()
    return row !== undefined
  }

  /** Every media item that says something of its own, by node id: for the published cache. */
  async itemSettings(): Promise<Map<number, MediaItemAccess>> {
    const rows = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .select(['c.node_id', 'c.read_policy', 'c.write_policy', 'c.creator_member_key'])
      .where('n.node_object_type', '=', ObjectTypes.Media)
      .where((eb) =>
        eb.or([
          eb('c.read_policy', 'is not', null),
          eb('c.write_policy', 'is not', null),
          eb('c.creator_member_key', 'is not', null),
        ]),
      )
      .execute()
    return new Map(rows.map((row) => [Number(row.node_id), itemAccessOf(row)]))
  }
}
