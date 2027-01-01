/**
 * Workspaces (story 375): a named place to change pages apart from Main,
 * its owner's and shared with the people they choose. Opening one is a single
 * row; discarding one removes every row that carries it.
 */

import { type DocumentValue, normaliseUuid, SystemNodes } from '@crombolo/core'
import { putBackInOrder } from '../child-order.ts'
import { releasesChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { asServer } from '../editing.ts'
import { Locks } from '../locks.ts'
import { deleteKeyValue } from '../migrations.ts'
import { type MovedFromMain, movedFromMainOf } from '../moved-from-main.ts'
import { nowLiveOf } from '../now-live.ts'
import { inChunks } from '../read-ahead.ts'
import { assertOpen, namesNoLonger, namesWorkspace } from '../workspace-open.ts'
import { ApprovalNoticeRepository } from './approval-notices.ts'
import { ChangeSourceRepository, IMPORT_SOURCE } from './change-sources.ts'
import { type ChangeApproval, ChangeRepository } from './changes.ts'
import { type ContentKind, deleteNodeRows } from './documents.ts'
import { LinkedWorkspaceRepository } from './linked-workspaces.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { dropWorkspaceComments } from './page-comments.ts'
import { reopenTranslationJob, settleTranslationJob } from './translation-jobs.ts'
import { workedIn } from './workspace-activity.ts'
import {
  type AnnouncedChange,
  type ConflictedItem,
  type GoLiveEvent,
  type MergedPage,
  recordWorkspaceEvent,
  WORKSPACE_CONFLICTED,
  WORKSPACE_DISCARDED,
  WORKSPACE_OPENED,
  WORKSPACE_PUBLISHED,
  type WorkspaceFacts,
} from './workspace-events.ts'
import { WorkspaceFileRepository } from './workspace-files.ts'
import { goLiveOf, standIn, type WorkspaceGoLive, wentLiveOf } from './workspace-go-live.ts'
import { placesIn, type WorkspacePlaces } from './workspace-places.ts'
import { OPEN_REQUEST_STATES, requestFrom, type WorkspaceRequest } from './workspace-requests.ts'
import {
  type TakesDown,
  takesDownOf,
  untilMadeOf,
  untilOf,
  type WorkspaceUntil,
} from './workspace-until.ts'

/** A change staged in a workspace (story 383), with the schedules its merge sets (story 395). */
/** Story 447: the key the workspace routes answer Main by, which no workspace has. */
export const MAIN_WORKSPACE_KEY = 'main'

export interface StagedDraft {
  key: string
  kind: string
  /** What it goes beside, as `draftOver` says it: one that isn't what went live leaves no draft. */
  over: string
  values: DocumentValue[]
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
}

/** What an item says, whoever may see it and wherever it is. Pure. */
export const draftOver = (item: {
  values: readonly DocumentValue[]
  variants: ReadonlyArray<{ culture: string | null; name: string }>
}): string =>
  JSON.stringify([
    item.values
      .map((v) => [v.alias, v.culture, v.segment, v.environment ?? null, v.value ?? null])
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
    item.variants.map((v) => [v.culture, v.name]).sort(([a], [b]) => (`${a}` < `${b}` ? -1 : 1)),
  ])

/** The languages in which a staged draft differs from what it goes beside. Pure. */
export function draftLanguages(draft: StagedDraft): string[] {
  const parts = (over: string) => {
    const [values, names] = JSON.parse(over) as [
      Array<[string, string | null, string | null, string | null, unknown]>,
      Array<[string | null, string]>,
    ]
    return new Map([
      ...values.map(([alias, culture, segment, environment, value]) => [
        JSON.stringify([alias, culture, segment, environment]),
        { culture, says: JSON.stringify(value) },
      ]),
      ...names.map(([culture, name]) => [JSON.stringify([culture]), { culture, says: name }]),
    ] as Array<[string, { culture: string | null; says: string }]>)
  }
  const [live, own] = [parts(draft.over), parts(draftOver(draft))]
  const found = [...new Set([...live.keys(), ...own.keys()])].flatMap((id) => {
    const [was, now] = [live.get(id), own.get(id)]
    return was?.says === now?.says ? [] : ((was ?? now)?.culture ?? [])
  })
  return [...new Set(found)]
}

/** Told of a page whose draft is saved beside what goes live. */
export const NEWER_DRAFT_BESIDE =
  'has a newer draft where it came from, which is saved here beside what goes live.'

export interface StagedChange {
  key: string
  name: string | null
  /**
   * Story 730: brought by the link to a workspace on another site, which goes on changing
   * there: its merge is this workspace's own, and records nothing of the other's as held.
   */
  linked?: true
  /** Story 598: the pages a workflow covers where it was made, for a change that took effect there. */
  covered?: { publish: string[]; unpublish: string[] }
  /** Story 676: the workflows that let it through where it was made, recorded with its merge. */
  approvals?: ChangeApproval[]
  /** Story 458: the changes whose effect it carries, recorded as applied with it. */
  includes?: string[]
  /**
   * Story 462: the extensions it touches, at the versions it was made with: its merge waits
   * until this site runs each of them.
   */
  extensions?: Array<{ id: string; name: string; version: string }>
  /**
   * Story 439: for a field this site changed since the change began, the value the change
   * found, by page key and merge field: the merge reads it as the field's base, so it asks.
   */
  bases?: Record<string, Record<string, unknown>>
  /** Story 739: the pages it brought beside one here of the same name: one is renamed first. */
  beside?: string[]
  /** Story 739: the pages it brought that share a name with each other, as where they came from. */
  together?: string[]
  /** Story 980: what an import with nothing remembered replaced, by item. */
  replaced?: Array<{ key: string; name: string; says: string }>
  /** Story 604: pages only members see where it was made, whose rule it does not carry. */
  openPages?: Array<{ key: string; name: string }>
  /**
   * Story 616: what goes in a folder Main lacked when it was staged, with the folders above
   * it, outermost first. The merge makes them, and files what is still where staging left it.
   */
  filed?: Array<{
    key: string
    kind: 'element' | 'blueprint'
    from: string | null
    /** `here` is one Main had then: it is never made again (story 1021). */
    folders: Array<{ key: string; name: string; here?: true }>
  }>
  /** Story 1078: the Library folders it puts in the recycle bin, once what it bins of them is there. */
  foldersBinned?: Array<{
    key: string
    name: string
    parentKey: string | null
    /** What the same change binned out of it, which stays with it where a later one takes it out. */
    items?: string[]
  }>
  /** Story 1293: the folders it makes whatever is in them, each after the one it is in. */
  foldersMade?: Array<{
    key: string
    kind: 'element' | 'blueprint'
    name: string
    parentKey: string | null
  }>
  /** Story 1076: the drafts it leaves beside what it makes live, written once it is published. */
  drafts?: StagedDraft[]
  schedules?: Array<{
    key: string
    kind: string
    entries: Array<{
      culture: string | null
      publishTime: string | null
      unpublishTime: string | null
    }>
  }>
}

export interface Workspace {
  id: number
  key: string
  name: string
  ownerKey: string
  memberKeys: string[]
  /** The user groups it is shared with (story 451): everyone in one is a member. */
  groupKeys: string[]
  /** Open, or merged into Main (story 380), when it takes nothing more. */
  state: 'open' | 'merged'
  mergedAt: Date | null
  mergedBy: string | null
  createdAt: Date
  updatedAt: Date
  /** Changes from another site it holds (story 383), which its merge applies. */
  stagedChanges: StagedChange[] | null
  /**
   * Staged to be looked at and applied: nobody edits it. A refused apply's is open to edit.
   * Story 664: set too while it waits for approval, which `sent` says.
   */
  stagedReadOnly: boolean
  /**
   * Story 681: the staged change's own flag, not raised by a waiting request: locked as it
   * came, so its merge applies it under its own key. False once it is opened to work in.
   */
  stagedAsCame: boolean
  /**
   * Story 1148: only a change: what was done in one step, or a change staged from another site as it
   * came. It is in no list of workspaces, takes no name and is read only until it is made one.
   */
  changeOnly: boolean
  /** Story 1148: someone not in it who was found to be able to do all it does, for what they asked. */
  actsFor?: string
  /** Story 1138: someone not in it who was asked to publish it, for what they asked. */
  askedOf?: string
  /**
   * Story 664: sent for approval and not ended, so read only until it is decided. Story 788: set
   * for a scheduled one too, which `goLive` says.
   */
  sent?: boolean
  /** Story 1138: asked to be published, of the groups it says, and not ended; `sent` is true too. */
  asks?: WorkspaceRequest
  /** Story 787: approved since when, waiting to be merged; `sent` is true too. */
  approvedAt?: Date
  /** Story 788: the time it is published at, while it waits or once it was not published. */
  goLive?: WorkspaceGoLive
  /** Story 788: published at a time: the one it was scheduled for, and who set it. */
  wentLive?: { at: Date; by: string }
  /** Story 1117: when the pages it puts up come down again. */
  until?: WorkspaceUntil
  /** Story 1117: what it takes down, which another put up until now. */
  takesDown?: TakesDown
  /** Story 1117: the key of the change made as this was published, to take down what it put up. */
  untilMade?: string
  /** Story 790: the release it is in, open or published. */
  release?: {
    id: number
    key: string
    name: string
    /** The time the release has, while it waits or once it was not published then. */
    goLive?: { at: Date; state: 'scheduled' | 'failed' }
  }
  /** Who can see it (story 384): its members, or everyone who may edit, reading only. */
  visibility: 'members' | 'editors'
  /** No longer chosen: anyone opening an item it changed lately is told so. Kept as stored. */
  tellOthers: boolean
  /** What it is for, in its owner's words. */
  description: string | null
  /** The colour its owner chose, `#rrggbb`; null for the one the back office gives it. */
  colour: string | null
  /** Story 1121: opened at the upgrade for the drafts someone had in Main. */
  movedFromMain?: MovedFromMain
  /** Story 793: open at the upgrade, the pages only saved in it, and whether it has said so. */
  nowLive?: { pages: string[]; said: boolean }
  /**
   * Story 793: opened by the publishing request to be merged at once, so only what the request
   * published goes live. Never stored: one that is kept is published whole.
   */
  asPublished?: boolean
}

/** Story 784: a workspace that changes an item, and when it last did. */
export interface WorkspaceDraft {
  workspace: Workspace
  at: Date
}

/** A move, reorder or delete waiting for the merge, with where its page stood (story 380). */
export interface WorkspacePending {
  /** Which kind it is, once the merge has looked (story 390). */
  objectKind?: ContentKind
  /** Story 1151: a folder of the Library, coming out of the recycle bin with what is in it. */
  folder?: true
  /** Null for a page Main has since deleted. */
  key: string | null
  nodeId: number
  name: string
  /** What it was called when this was asked for, which `name` may not be any more. */
  nameThen?: string
  kind: 'move' | 'sort' | 'trash' | 'delete' | 'orphaned' | 'gone'
  targetParentId: number | null
  sortOrder: number | null
  /** What it was in when this was asked for: the recycle bin itself for one anywhere in it. */
  baseParentId: number | null
  baseSortOrder: number | null
  baseEventId: number | null
}

/**
 * Markers, orders, moves, binnings, then deletions, so that nothing goes with what it was moved or
 * binned out of. Moves go outermost first, those out of the bin before the others.
 */
function inOrder<
  T extends {
    id: unknown
    node_id: unknown
    kind: unknown
    path: string | null
    base_parent_id: unknown
  },
>(rows: readonly T[], places: WorkspacePlaces | undefined): T[] {
  const latest = new Map(
    rows.flatMap((row) => (row.kind === 'move' ? [[Number(row.node_id), Number(row.id)]] : [])),
  )
  const rank = (row: T): [number, number] => {
    if (row.kind === 'sort') return [1, 0]
    if (row.kind === 'trash') return [4, 0]
    if (row.kind === 'delete') return [5, 0]
    if (row.kind !== 'move') return [0, 0]
    // Moved into what is deleted, by an earlier release: refused at the publish, not deleted.
    if (!places?.given.has(Number(row.node_id))) return [6, 0]
    const depth = places.of({ path: String(row.path) }).ids.length
    return [Number(row.base_parent_id) < SystemNodes.Root ? 2 : 3, depth]
  }
  return rows
    .filter(
      (row) => row.kind !== 'trash' || !((latest.get(Number(row.node_id)) ?? 0) > Number(row.id)),
    )
    .map((row) => ({ row, rank: rank(row) }))
    .sort(
      (a, b) =>
        a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || Number(a.row.id) - Number(b.row.id),
    )
    .map(({ row }) => row)
}

/** What a workspace holds that Main does not, page by page. */
export interface WorkspaceChange {
  key: string
  name: string
  /** `changed` and `made` are its versions; the rest wait for the merge. */
  kind: 'changed' | 'made' | 'move' | 'sort' | 'trash' | 'delete' | 'orphaned' | 'gone'
}

/** How an item in conflict is kept: a file by its path, anything else by its kind and key. */
const conflictId = (item: ConflictedItem) =>
  (item.path ? `file:${item.path}` : `${item.kind}:${item.key}`).slice(0, 512)

/**
 * Whether someone is in a workspace: its owner, a person it is shared with, or someone in a
 * group it is shared with (story 451), or found to act for it (story 1148).
 */
export function isWorkspaceMember(
  workspace: Pick<Workspace, 'ownerKey' | 'memberKeys' | 'groupKeys' | 'actsFor'>,
  userKey: string,
  groupKeys: readonly string[] = [],
): boolean {
  const me = normaliseUuid(userKey)
  return (
    workspace.ownerKey === me ||
    workspace.memberKeys.includes(me) ||
    workspace.actsFor === me ||
    groupKeys.some((group) => workspace.groupKeys.includes(normaliseUuid(group)))
  )
}

/** A workspace as its events carry it (story 400). */
const factsOf = (workspace: Workspace): WorkspaceFacts => ({
  key: workspace.key,
  name: workspace.name,
  owner: workspace.ownerKey,
  state: workspace.state === 'merged' ? 'published' : workspace.state,
})

/** The longest name the column holds. */
const NAME_LENGTH = 255

export class WorkspaceRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async open(input: {
    name: string
    ownerKey: string
    visibility?: 'members' | 'editors'
    tellOthers?: boolean
    description?: string | null
    /** Opened only to see what something would do, then discarded: raises nothing. */
    quiet?: boolean
    /** One made for it already, as its files were held before it is opened (story 1314). */
    key?: string
  }): Promise<Workspace> {
    const key = normaliseUuid(input.key ?? crypto.randomUUID())
    if (key === MAIN_WORKSPACE_KEY) throw new Error('No workspace may have the key of Main.')
    const now = DbDate.toDb(new Date())
    await this.#db.q
      .insertInto('workspace')
      .values({
        key,
        name: input.name,
        owner_key: normaliseUuid(input.ownerKey),
        visibility: input.visibility ?? 'members',
        tell_others: this.#db.dialect.boolValue(input.tellOthers !== false) as boolean,
        description: input.description?.trim() || null,
        created_at: now,
        updated_at: now,
      })
      .execute()
    const opened = (await this.byKey(key)) as Workspace
    if (!input.quiet)
      await recordWorkspaceEvent(this.#db, WORKSPACE_OPENED, factsOf(opened), {
        by: input.ownerKey,
      })
    return opened
  }

  async byId(id: number): Promise<Workspace | undefined> {
    const rows = await this.#db.q.selectFrom('workspace').selectAll().where('id', '=', id).execute()
    return (await this.#withMembers(rows))[0]
  }

  async byKey(key: string): Promise<Workspace | undefined> {
    if (normaliseUuid(key) === MAIN_WORKSPACE_KEY) return undefined
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('key', '=', normaliseUuid(key))
      .execute()
    return (await this.#withMembers(rows))[0]
  }

  /** One that a request names: what it then writes to workspaces is written while this is open (story 1330). */
  async asked(key: string): Promise<Workspace | undefined> {
    const found = await this.byKey(key)
    if (found) namesWorkspace(found.id)
    return found
  }

  /** Those a person owns or is a member of, themselves or by one of `groupKeys`, newest first. */
  async forUser(userKey: string, groupKeys: readonly string[] = []): Promise<Workspace[]> {
    const user = normaliseUuid(userKey)
    const groups = [...new Set(groupKeys.map(normaliseUuid))]
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where((eb) =>
        eb.or([
          eb('owner_key', '=', user),
          eb(
            'id',
            'in',
            eb.selectFrom('workspace_member').select('workspace_id').where('user_key', '=', user),
          ),
          ...(groups.length > 0
            ? [
                eb(
                  'id',
                  'in',
                  eb
                    .selectFrom('workspace_group')
                    .select('workspace_id')
                    .where('group_key', 'in', groups),
                ),
              ]
            : []),
        ]),
      )
      .orderBy('id', 'desc')
      .execute()
    return this.#withMembers(rows)
  }

  /** Every workspace, for an administrator clearing ones left behind. */
  async all(): Promise<Workspace[]> {
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .orderBy('id', 'desc')
      .execute()
    return this.#withMembers(rows)
  }

  async byKeys(keys: readonly string[]): Promise<Workspace[]> {
    const out: Workspace[] = []
    const asked = new Set(keys.map(normaliseUuid))
    asked.delete(MAIN_WORKSPACE_KEY)
    for (const some of inChunks(asked)) {
      const rows = await this.#db.q
        .selectFrom('workspace')
        .selectAll()
        .where('key', 'in', some)
        .execute()
      out.push(...(await this.#withMembers(rows)))
    }
    return out
  }

  async byIds(ids: readonly number[]): Promise<Workspace[]> {
    if (ids.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('id', 'in', [...new Set(ids)])
      .execute()
    return this.#withMembers(rows)
  }

  /**
   * Story 791: the open workspaces with a time and in no release, by their time and then as they
   * were scheduled; with `stuck`, only those that can't be, or were not, published.
   */
  async timed(options: { stuck?: boolean } = {}): Promise<Workspace[]> {
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('state', '=', 'open')
      .where('release_id', 'is', null)
      .where('go_live_state', 'in', ['scheduled', 'failed'])
      .$if(options.stuck === true, (q) =>
        q.where((eb) =>
          eb.or([eb('go_live_state', '=', 'failed'), eb('go_live_reason', 'is not', null)]),
        ),
      )
      .orderBy('go_live_at')
      .orderBy('go_live_set_at')
      .orderBy('id')
      .execute()
    return this.#withMembers(rows)
  }

  /** Story 791: how many changes each of these holds, its files among them, reading none of them. */
  async changeCounts(ids: readonly number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>()
    if (ids.length === 0) return out
    const some = [...new Set(ids)]
    const counted = [
      await this.#db.q
        .selectFrom('workspace_document as wd')
        .innerJoin('node as n', 'n.id', 'wd.node_id')
        .select(['wd.workspace_id', (eb) => eb.fn.countAll<number>().as('n')])
        .where('wd.workspace_id', 'in', some)
        .groupBy('wd.workspace_id')
        .execute(),
      await this.#db.q
        .selectFrom('workspace_pending')
        .select(['workspace_id', (eb) => eb.fn.countAll<number>().as('n')])
        .where('workspace_id', 'in', some)
        .groupBy('workspace_id')
        .execute(),
      await this.#db.q
        .selectFrom('workspace_file')
        .select(['workspace_id', (eb) => eb.fn.countAll<number>().as('n')])
        .where('workspace_id', 'in', some)
        .where((eb) =>
          eb(eb.fn.coalesce('base_hash', eb.val('')), '!=', eb.fn.coalesce('hash', eb.val(''))),
        )
        .groupBy('workspace_id')
        .execute(),
    ]
    for (const row of counted.flat())
      out.set(Number(row.workspace_id), (out.get(Number(row.workspace_id)) ?? 0) + Number(row.n))
    return out
  }

  /** Story 682: given a new owner, who is no longer listed as a member besides. */
  async setOwner(id: number, ownerKey: string): Promise<void> {
    const owner = normaliseUuid(ownerKey)
    await this.#db.q
      .updateTable('workspace')
      .set({ owner_key: owner, updated_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .execute()
    await this.#db.q
      .deleteFrom('workspace_member')
      .where('workspace_id', '=', id)
      .where('user_key', '=', owner)
      .execute()
  }

  /** Story 849: every workspace with this name, whatever its case: an open one first, then the latest. */
  async allNamed(name: string): Promise<Workspace[]> {
    const wanted = name.trim().toLowerCase()
    const rows = await this.#db.q
      .selectFrom('workspace')
      .select(['id', 'name', 'state'])
      .orderBy('id', 'desc')
      .execute()
    const found = rows.filter((r) => String(r.name).trim().toLowerCase() === wanted)
    const order = [
      ...found.filter((r) => r.state === 'open'),
      ...found.filter((r) => r.state !== 'open'),
    ]
    const named = new Map((await this.byIds(order.map((r) => Number(r.id)))).map((w) => [w.id, w]))
    return order.flatMap((r) => named.get(Number(r.id)) ?? [])
  }

  /** Story 729: an open workspace with this name, whatever its case. */
  async openNamed(name: string): Promise<Workspace | undefined> {
    const wanted = name.trim().toLowerCase()
    const found = (await this.#openWithNames()).find((r) => nameOf(r) === wanted)
    return found ? this.byId(Number(found.id)) : undefined
  }

  /** The open workspaces whose names are taken: a change with no workspace takes none (story 1148). */
  async #openWithNames() {
    const rows = await this.#db.q
      .selectFrom('workspace')
      // Every column: `change_only` is not there before the upgrade.
      .selectAll()
      .where('state', '=', 'open')
      .execute()
    return rows.filter((row) => !changeOnlyOf(row, stagedOf(row.staged_changes)))
  }

  /**
   * Story 1114: `name`, or with the first number from 2 that no other open workspace has it with,
   * whoever's and whatever its case. Main's own name is taken.
   */
  async freeName(name: string): Promise<string> {
    const taken = new Set(['main', ...(await this.#openWithNames()).map(nameOf)])
    const wanted = name.trim()
    for (let n = 1; ; n += 1) {
      const number = n === 1 ? '' : ` ${n}`
      const free = `${wanted.slice(0, NAME_LENGTH - number.length).trimEnd()}${number}`
      if (!taken.has(free.toLowerCase())) return free
    }
  }

  async rename(id: number, name: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ name, updated_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .execute()
  }

  /**
   * Story 1148: what was done in it in one step is only a change from here on, called `name`. False
   * where it is not open any more.
   */
  async makeChangeOnly(id: number, name: string): Promise<boolean> {
    const made = await this.#db.q
      .updateTable('workspace')
      .set({
        change_only: this.#db.dialect.boolValue(true) as boolean,
        name: name.trim().slice(0, NAME_LENGTH),
        updated_at: DbDate.toDb(new Date()),
      })
      .where('id', '=', id)
      .where('state', '=', 'open')
      .executeTakeFirst()
    return Number(made.numUpdatedRows) > 0
  }

  /** Story 1148: a change with no workspace made one to work in: `by` is in it, and it has a name of its own. */
  async makeWorkspace(workspace: Workspace, by: string): Promise<void> {
    if (!workspace.changeOnly) return this.setStaged(workspace.id, workspace.stagedChanges, false)
    const name = await this.freeName(workspace.name)
    await this.#db.q
      .updateTable('workspace')
      .set({
        change_only: this.#db.dialect.boolValue(false) as boolean,
        name,
        updated_at: DbDate.toDb(new Date()),
        ...(workspace.stagedChanges
          ? {
              staged_changes: JSON.stringify({
                readOnly: false,
                changes: workspace.stagedChanges,
              }),
            }
          : {}),
      })
      .where('id', '=', workspace.id)
      .execute()
    if (!isWorkspaceMember(workspace, by)) await this.addMember(workspace.id, by)
  }

  /** Adds a member; false when they already are one. */
  async addMember(id: number, userKey: string): Promise<boolean> {
    const user = normaliseUuid(userKey)
    const existing = await this.#db.q
      .selectFrom('workspace_member')
      .select('user_key')
      .where('workspace_id', '=', id)
      .where('user_key', '=', user)
      .execute()
    if (existing.length > 0) return false
    await this.#db.q
      .insertInto('workspace_member')
      .values({ workspace_id: id, user_key: user, added_at: DbDate.toDb(new Date()) })
      .execute()
    return true
  }

  /** Removes a member; false when they were not one. */
  async removeMember(id: number, userKey: string): Promise<boolean> {
    const user = normaliseUuid(userKey)
    const existing = await this.#db.q
      .selectFrom('workspace_member')
      .select('user_key')
      .where('workspace_id', '=', id)
      .where('user_key', '=', user)
      .execute()
    if (existing.length === 0) return false
    await this.#db.q
      .deleteFrom('workspace_member')
      .where('workspace_id', '=', id)
      .where('user_key', '=', user)
      .execute()
    return true
  }

  /** Shares it with a user group (story 451); false when it already is. */
  async addGroup(id: number, groupKey: string): Promise<boolean> {
    const group = normaliseUuid(groupKey)
    const existing = await this.#db.q
      .selectFrom('workspace_group')
      .select('group_key')
      .where('workspace_id', '=', id)
      .where('group_key', '=', group)
      .execute()
    if (existing.length > 0) return false
    await this.#db.q
      .insertInto('workspace_group')
      .values({ workspace_id: id, group_key: group, added_at: DbDate.toDb(new Date()) })
      .execute()
    return true
  }

  /** Stops sharing it with a user group; false when it was not. */
  async removeGroup(id: number, groupKey: string): Promise<boolean> {
    const group = normaliseUuid(groupKey)
    const removed = await this.#db.q
      .deleteFrom('workspace_group')
      .where('workspace_id', '=', id)
      .where('group_key', '=', group)
      .executeTakeFirst()
    return Number(removed.numDeletedRows) > 0
  }

  /** The pages it changed or made, and what waits for the merge, by page. */
  async changes(id: number): Promise<WorkspaceChange[]> {
    const touched = await this.#db.q
      .selectFrom('workspace_document as wd')
      .innerJoin('node as n', 'n.id', 'wd.node_id')
      .select(['n.unique_id', 'n.text', 'wd.created', 'wd.node_id'])
      .where('wd.workspace_id', '=', id)
      .orderBy('wd.node_id')
      .execute()
    const heads = new Map<number, string>()
    for (const row of await this.#db.q
      .selectFrom('content_version')
      .select(['node_id', 'text', 'id'])
      .where('workspace_id', '=', id)
      .orderBy('id')
      .execute())
      heads.set(Number(row.node_id), String(row.text ?? ''))
    const pending = await this.#db.q
      .selectFrom('workspace_pending as p')
      .leftJoin('node as n', 'n.id', 'p.node_id')
      .select(['n.unique_id', 'n.text', 'p.kind', 'p.name', 'p.node_id'])
      .where('p.workspace_id', '=', id)
      .orderBy('p.id')
      .execute()
    return [
      ...touched.map((row) => ({
        key: normaliseUuid(String(row.unique_id)),
        name: heads.get(Number(row.node_id)) ?? String(row.text ?? ''),
        kind: (Number(row.created) ? 'made' : 'changed') as WorkspaceChange['kind'],
      })),
      ...pending.map((row) => ({
        // A page Main deleted since is named by what it was called.
        key: row.unique_id ? normaliseUuid(String(row.unique_id)) : `gone:${row.node_id}`,
        name: String(row.text ?? row.name ?? ''),
        kind: String(row.kind) as WorkspaceChange['kind'],
      })),
    ]
  }

  /**
   * Story 679: the keys of the pages it changed (not made) that Main has an event for since
   * the one the workspace's copy began from.
   */
  async pagesBehindMain(id: number): Promise<Set<string>> {
    const rows = await this.#db.q
      .selectFrom('workspace_document as wd')
      .innerJoin('node as n', 'n.id', 'wd.node_id')
      .select('n.unique_id')
      .where('wd.workspace_id', '=', id)
      .where('wd.created', '=', this.#db.dialect.boolValue(false) as boolean)
      .where('wd.base_event_id', 'is not', null)
      .where((eb) =>
        eb.or([
          // Story 907: some of its conflicts are answered, and some still asked.
          eb('wd.kept_bases', 'is not', null),
          eb.exists(
            eb
              .selectFrom('content_version as v')
              .innerJoin('document_version as dv', 'dv.id', 'v.id')
              .select('v.id')
              .whereRef('v.node_id', '=', 'wd.node_id')
              .where('v.workspace_id', 'is', null)
              .whereRef('v.id', '>', 'wd.base_event_id'),
          ),
        ]),
      )
      .execute()
    return new Set(rows.map((row) => normaliseUuid(String(row.unique_id))))
  }

  /** Removes the workspace and everything carrying it; Main is as it was. `by` discarded it. */
  /**
   * Story 434: what outside this workspace is of a content type it made, by name, with the
   * workspace that holds it, null for Main. While any is, it cannot be discarded.
   */
  async typesUsedElsewhere(
    id: number,
  ): Promise<Array<{ id: number; name: string; type: string; workspace: string | null }>> {
    const rows = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .leftJoin('workspace as w', 'w.id', 'n.workspace_id')
      .select(['n.id', 'n.text', 't.alias', 'w.name'])
      .where('t.workspace_id', '=', id)
      .where((eb) => eb.or([eb('n.workspace_id', 'is', null), eb('n.workspace_id', '!=', id)]))
      .execute()
    return rows.map((row) => ({
      id: Number(row.id),
      name: String(row.text ?? ''),
      type: String(row.alias),
      workspace: row.name === null || row.name === undefined ? null : String(row.name),
    }))
  }

  /** `quiet` is a workspace its own request opened and takes away: no edit, so a pause lets it. */
  async discard(id: number, by?: string | null, options: { quiet?: boolean } = {}): Promise<void> {
    await (options.quiet
      ? asServer(() => this.#discard(id, by, true))
      : this.#discard(id, by, false))
  }

  async #discard(id: number, by: string | null | undefined, quiet: boolean): Promise<void> {
    await this.#db.locks.withLock(Locks.ContentTree, () =>
      this.#db.transaction(async (tx) => {
        await assertOpen(tx, [id], 'update')
        namesNoLonger(id)
        const gone = await new WorkspaceRepository(tx).byId(id)
        if (gone && !quiet)
          await recordWorkspaceEvent(tx, WORKSPACE_DISCARDED, factsOf(gone), { by })
        if (gone) await new LinkedWorkspaceRepository(tx).end(gone, 'discarded')
        if (gone && !quiet) await notPublished(tx, gone)
        const versions = () =>
          tx.q.selectFrom('content_version').select('id').where('workspace_id', '=', id)
        // Story 434: its pages first; its types and data types go with its schema, after them.
        const made = (
          await tx.q
            .selectFrom('node')
            .select('id')
            .where('workspace_id', '=', id)
            .where('id', 'not in', (eb) =>
              eb.selectFrom('content_type').select('node_id').where('workspace_id', '=', id),
            )
            .where('id', 'not in', (eb) =>
              eb.selectFrom('data_type').select('node_id').where('workspace_id', '=', id),
            )
            .execute()
        ).map((row) => Number(row.id))
        await tx.q.deleteFrom('property_value').where('workspace_id', '=', id).execute()
        await tx.q
          .deleteFrom('content_version_culture_variation')
          .where('version_id', 'in', versions())
          .execute()
        await tx.q.deleteFrom('document_version').where('id', 'in', versions()).execute()
        await tx.q.deleteFrom('content_version').where('workspace_id', '=', id).execute()
        await tx.q.deleteFrom('content_schedule').where('workspace_id', '=', id).execute()
        await tx.q.deleteFrom('workspace_schedule').where('workspace_id', '=', id).execute()
        await tx.q.deleteFrom('workspace_schedule').where('workspace_id', '=', id).execute()
        for (const table of [
          'workspace_pending',
          'workspace_document_culture',
          'workspace_document',
          'workspace_member',
          'workspace_group',
          'workspace_link',
          'workspace_conflict_raised',
          'change_source_staged',
        ] as const)
          await tx.q.deleteFrom(table).where('workspace_id', '=', id).execute()
        await dropWorkspaceComments(tx, id)
        await reopenTranslationJob(tx, id)
        if (made.length > 0) await deleteNodeRows(tx, { ids: made })
        await dropWorkspaceSchema(tx, id)
        if (gone) await deleteKeyValue(tx, workspaceMiddlewareKey(gone.key))
        await tx.q.deleteFrom('workspace').where('id', '=', id).execute()
        if (gone?.goLive || gone?.release) await releasesChanged(tx)
      }),
    )
  }

  /** Whether the workspace has rows of its own for its types yet (story 376). */
  /** Its owner's choice of who sees it and whether others are told (story 384). */
  async setPrivacy(
    id: number,
    privacy: { visibility?: 'members' | 'editors'; tellOthers?: boolean },
  ): Promise<void> {
    const set: Record<string, unknown> = {}
    if (privacy.visibility) set.visibility = privacy.visibility
    if (privacy.tellOthers !== undefined)
      set.tell_others = this.#db.dialect.boolValue(privacy.tellOthers)
    if (Object.keys(set).length === 0) return
    await this.#db.q.updateTable('workspace').set(set).where('id', '=', id).execute()
  }

  /** What it is for, changed by its owner; empty clears it. */
  /** Its colour, or null to go back to the one it is given. */
  async setColour(id: number, colour: string | null): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ colour, updated_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .execute()
  }

  async setDescription(id: number, description: string | null): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ description: description?.trim() || null })
      .where('id', '=', id)
      .execute()
  }

  /**
   * Stories 784 and 1118: the open workspaces that change an item, with when each last did, however
   * long ago: `viewer`'s own, those they own first, and other people's; latest first.
   */
  async drafts(
    nodeId: number,
    viewer: { key: string; groupKeys: readonly string[] },
  ): Promise<{ mine: WorkspaceDraft[]; others: WorkspaceDraft[] }> {
    const documents = await this.#db.q
      .selectFrom('content_version')
      .select(['workspace_id', 'version_date as at'])
      .where('node_id', '=', nodeId)
      .where('workspace_id', 'is not', null)
      .execute()
    const pending = await this.#db.q
      .selectFrom('workspace_pending')
      .select(['workspace_id', 'recorded_at as at'])
      .where('node_id', '=', nodeId)
      .execute()
    // One taken down or brought back alone has no version, so no time of its own.
    const held = await this.#db.q
      .selectFrom('workspace_document')
      .select('workspace_id')
      .where('node_id', '=', nodeId)
      .execute()
    const last = new Map<number, Date | undefined>(
      held.map((row) => [Number(row.workspace_id), undefined]),
    )
    for (const row of [...documents, ...pending]) {
      const at = DbDate.fromDb(row.at) ?? new Date(0)
      const id = Number(row.workspace_id)
      const before = last.get(id)
      if (!before || at > before) last.set(id, at)
    }
    if (last.size === 0) return { mine: [], others: [] }
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('id', 'in', [...last.keys()])
      .where('state', '=', 'open')
      .execute()
    const found = (await this.#withMembers(rows)).map((workspace) => ({
      workspace,
      at: last.get(workspace.id) ?? workspace.createdAt,
    }))
    const latest = (a: WorkspaceDraft, b: WorkspaceDraft) => b.at.getTime() - a.at.getTime()
    const me = normaliseUuid(viewer.key)
    const owned = (d: WorkspaceDraft) => (d.workspace.ownerKey === me ? 0 : 1)
    return {
      mine: found
        .filter((d) => isWorkspaceMember(d.workspace, viewer.key, viewer.groupKeys))
        .sort((a, b) => owned(a) - owned(b) || latest(a, b)),
      others: found
        .filter((d) => !isWorkspaceMember(d.workspace, viewer.key, viewer.groupKeys))
        .sort(latest),
    }
  }

  /**
   * Story 546: for each of these pages or media items, by key, an open workspace that holds a
   * version of it or a move, reorder or delete waiting, and that `viewer` may see: one they
   * are in first, else one shown to every editor; however long ago.
   */
  async holdingPages(
    keys: readonly string[],
    viewer: { key: string; groupKeys: readonly string[] },
  ): Promise<Map<string, { key: string; name: string }>> {
    const out = new Map<string, { key: string; name: string }>()
    const wanted = [...new Set(keys.map(normaliseUuid))]
    if (wanted.length === 0) return out
    const nodes = await this.#db.q
      .selectFrom('node')
      .select(['id', 'unique_id'])
      .where('unique_id', 'in', wanted)
      .execute()
    if (nodes.length === 0) return out
    const keyOf = new Map(nodes.map((n) => [Number(n.id), normaliseUuid(String(n.unique_id))]))
    const ids = [...keyOf.keys()]
    const versions = await this.#db.q
      .selectFrom('content_version')
      .select(['node_id', 'workspace_id'])
      .where('node_id', 'in', ids)
      .where('workspace_id', 'is not', null)
      .execute()
    const pending = await this.#db.q
      .selectFrom('workspace_pending')
      .select(['node_id', 'workspace_id'])
      .where('node_id', 'in', ids)
      .execute()
    const held = [...versions, ...pending]
    const workspaceIds = [...new Set(held.map((r) => Number(r.workspace_id)))]
    if (workspaceIds.length === 0) return out
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('id', 'in', workspaceIds)
      .where('state', '=', 'open')
      .execute()
    const rank = (w: Workspace) =>
      isWorkspaceMember(w, viewer.key, viewer.groupKeys) ? 2 : w.visibility === 'editors' ? 1 : 0
    const seen = new Map(
      (await this.#withMembers(rows)).filter((w) => rank(w) > 0).map((w) => [w.id, w]),
    )
    const chosen = new Map<string, Workspace>()
    for (const r of held) {
      const w = seen.get(Number(r.workspace_id))
      const key = keyOf.get(Number(r.node_id))
      if (!w || !key) continue
      const before = chosen.get(key)
      if (
        !before ||
        rank(w) > rank(before) ||
        (rank(w) === rank(before) && w.updatedAt > before.updatedAt)
      )
        chosen.set(key, w)
    }
    for (const [key, w] of chosen) out.set(key, { key: w.key, name: w.name })
    return out
  }

  /** Marks a workspace as holding changes from another site, read-only or open to edit (story 383). */
  async setStaged(
    id: number,
    changes: readonly StagedChange[] | null,
    readOnly = true,
  ): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ staged_changes: changes ? JSON.stringify({ readOnly, changes }) : null })
      .where('id', '=', id)
      .execute()
  }

  /** Story 980: what an import staged here replaced, said as the workspace is published. */
  async sayReplaced(
    id: number,
    changeKey: string,
    replaced: NonNullable<StagedChange['replaced']>,
  ): Promise<void> {
    const workspace = await this.byId(id)
    if (!workspace?.stagedChanges) return
    const changes = workspace.stagedChanges.map((change) =>
      normaliseUuid(change.key) === normaliseUuid(changeKey) ? { ...change, replaced } : change,
    )
    await this.setStaged(id, changes, workspace.stagedAsCame)
  }

  /** Story 439: a page's staged bases, every change's together; none once answered. */
  async stagedBases(id: number, pageKey: string): Promise<Record<string, unknown>> {
    return (await this.allStagedBases(id)).get(normaliseUuid(pageKey)) ?? {}
  }

  /** Every page's staged bases, by its key. */
  async allStagedBases(id: number): Promise<Map<string, Record<string, unknown>>> {
    const row = await this.#db.q
      .selectFrom('workspace')
      .select('staged_changes')
      .where('id', '=', id)
      .executeTakeFirst()
    const out = new Map<string, Record<string, unknown>>()
    for (const change of stagedOf(row?.staged_changes as string | null).stagedChanges ?? [])
      for (const [key, bases] of Object.entries(change.bases ?? {}))
        out.set(key, { ...out.get(key), ...bases })
    return out
  }

  /**
   * The open workspace each of these changes is staged in and waits in, by the change's key. One
   * linked to a workspace on another site is somebody's own work, not that change.
   */
  async waitingWith(changes: readonly string[]): Promise<Map<string, Workspace>> {
    const wanted = new Set(changes.map(normaliseUuid))
    const out = new Map<string, Workspace>()
    if (wanted.size === 0) return out
    const rows = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('state', '=', 'open')
      .where('staged_changes', 'is not', null)
      .orderBy('id')
      .execute()
    for (const workspace of await this.#withMembers(rows))
      for (const { key, linked } of workspace.stagedChanges ?? [])
        if (!linked && wanted.has(normaliseUuid(key))) out.set(normaliseUuid(key), workspace)
    return out
  }

  /** Story 439: a page's conflicts answered, its staged bases go. */
  async clearStagedBases(id: number, pageKey: string): Promise<void> {
    const row = await this.#db.q
      .selectFrom('workspace')
      .select('staged_changes')
      .where('id', '=', id)
      .executeTakeFirst()
    const staged = stagedOf(row?.staged_changes as string | null)
    if (!staged.stagedChanges) return
    const key = normaliseUuid(pageKey)
    const changes = staged.stagedChanges.map((change) => {
      if (!change.bases?.[key]) return change
      const { [key]: _gone, ...rest } = change.bases
      return { ...change, bases: rest }
    })
    await this.setStaged(id, changes, staged.stagedReadOnly)
  }

  async movedFrom(id: number, moved: MovedFromMain): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ moved_from_main: JSON.stringify(moved) })
      .where('id', '=', id)
      .execute()
  }

  /** The open workspaces the upgrade made for what someone had in Main (story 1121). */
  async allMovedFromMain(): Promise<Workspace[]> {
    const rows = await this.#db.q
      .selectFrom('workspace')
      .select('id')
      .where('state', '=', 'open')
      .where('moved_from_main', 'is not', null)
      .orderBy('id')
      .execute()
    return this.byIds(rows.map((row) => Number(row.id)))
  }

  /** Someone has been told where what they had in Main went (story 1121). */
  async toldOfMoved(id: number, userKey: string): Promise<void> {
    await this.#db.locks.withLock(Locks.ContentTree, async () => {
      const moved = (await this.byId(id))?.movedFromMain
      const key = normaliseUuid(userKey)
      if (moved && !moved.told.includes(key))
        await this.movedFrom(id, { ...moved, told: [...moved.told, key] })
    })
  }

  /** Story 793: a workspace open at the upgrade has said which pages now go live with it. */
  async saidNowLive(id: number): Promise<void> {
    const row = await this.#db.q
      .selectFrom('workspace')
      .select('now_live')
      .where('id', '=', id)
      .executeTakeFirst()
    if (!row?.now_live) return
    const { pages } = nowLiveOf(row.now_live)
    await this.#db.q
      .updateTable('workspace')
      .set({ now_live: JSON.stringify({ pages, said: true }) })
      .where('id', '=', id)
      .execute()
  }

  async schemaBuilt(id: number): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('workspace')
      .select('schema_built')
      .where('id', '=', id)
      .execute()
    return fromDbBool(rows[0]?.schema_built)
  }

  /** Marks the workspace's types as built, or not, so the next save builds them again. */
  async setSchemaBuilt(id: number, built: boolean): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ schema_built: this.#db.dialect.boolValue(built) as boolean })
      .where('id', '=', id)
      .execute()
  }

  /** Story 1151: the open workspaces and changes that take something out of Main's recycle bin. */
  async movingOutOfBin(nodeId: number): Promise<Array<{ id: number; key: string }>> {
    const rows = await this.#db.q
      .selectFrom('workspace_pending as p')
      .innerJoin('workspace as w', 'w.id', 'p.workspace_id')
      .select(['w.id', 'w.key'])
      .where('p.node_id', '=', nodeId)
      .where('p.kind', '=', 'move')
      .where('p.base_parent_id', 'in', [
        SystemNodes.ContentRecycleBin,
        SystemNodes.MediaRecycleBin,
        SystemNodes.ElementRecycleBin,
      ])
      .where('w.state', '=', 'open')
      .orderBy('w.id')
      .execute()
    return rows.map((row) => ({ id: Number(row.id), key: normaliseUuid(String(row.key)) }))
  }

  /**
   * Whether an open workspace has edited or moved an item of Main's, or one below it (story 1329): what
   * is lost there as it is deleted for good. One it deletes, and hasn't edited, isn't.
   */
  async worksOn({ id, path }: Pick<NodeRow, 'id' | 'path'>): Promise<boolean> {
    const open = () => this.#db.q.selectFrom('workspace').select('id').where('state', '=', 'open')
    const found = await this.#db.q
      .selectFrom('node as n')
      .select('n.id')
      .where((eb) => eb.or([eb('n.id', '=', id), eb('n.path', 'like', `${path},%`)]))
      .where('n.workspace_id', 'is', null)
      .where((eb) =>
        eb.or([
          eb.exists(
            eb
              .selectFrom('workspace_document as e')
              .select('e.node_id')
              .whereRef('e.node_id', '=', 'n.id')
              .where('e.workspace_id', 'in', open()),
          ),
          eb.exists(
            eb
              .selectFrom('workspace_pending as m')
              .select('m.id')
              .whereRef('m.node_id', '=', 'n.id')
              .where('m.kind', '=', 'move')
              .where('m.workspace_id', 'in', open())
              .where((each) =>
                each.not(
                  each.exists(
                    each
                      .selectFrom('workspace_pending as d')
                      .select('d.id')
                      .whereRef('d.workspace_id', '=', 'm.workspace_id')
                      .whereRef('d.node_id', '=', 'm.node_id')
                      .where('d.kind', 'in', ['trash', 'delete']),
                  ),
                ),
              ),
          ),
        ]),
      )
      .limit(1)
      .executeTakeFirst()
    return found !== undefined
  }

  /** Story 1151: a Library folder of Main's bin to come out of it, into another or to the top level. */
  async restoresFolder(
    id: number,
    folder: Pick<NodeRow, 'id' | 'text' | 'sortOrder'>,
    into: string | null,
  ): Promise<void> {
    const target = into === null ? undefined : await new NodeRepository(this.#db).byKey(into)
    await this.#db.q
      .insertInto('workspace_pending')
      .values({
        workspace_id: id,
        node_id: folder.id,
        kind: 'move',
        target_parent_id: target?.id ?? SystemNodes.Root,
        sort_order: null,
        user_id: null,
        recorded_at: DbDate.toDb(new Date()),
        base_parent_id: SystemNodes.ElementRecycleBin,
        base_sort_order: folder.sortOrder,
        base_event_id: null,
        name: folder.text,
      })
      .execute()
  }

  /**
   * Story 1273: a Library folder to go to the recycle bin, once the items binned out of it are
   * there; with `delete`, one of blueprints, which has none (story 1302).
   */
  async binsFolder(
    id: number,
    folder: Pick<NodeRow, 'id' | 'text' | 'parentId'>,
    kind: 'trash' | 'delete' = 'trash',
  ): Promise<void> {
    await this.#db.q
      .insertInto('workspace_pending')
      .values({
        workspace_id: id,
        node_id: folder.id,
        kind,
        target_parent_id: null,
        sort_order: null,
        user_id: null,
        recorded_at: DbDate.toDb(new Date()),
        base_parent_id: folder.parentId,
        base_sort_order: null,
        base_event_id: null,
        name: folder.text,
      })
      .execute()
  }

  /** The open changes that wait to put a Library folder in the recycle bin, oldest first. */
  async binningFolder(nodeId: number): Promise<Workspace[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_pending as p')
      .innerJoin('workspace as w', 'w.id', 'p.workspace_id')
      .select('w.id')
      .where('p.node_id', '=', nodeId)
      .where('p.kind', '=', 'trash')
      .where('w.state', '=', 'open')
      .orderBy('w.id')
      .execute()
    return this.byIds(rows.map(({ id }) => Number(id)))
  }

  /**
   * What waits for the merge: each page's latest move, reorder and delete, and each marker, in the
   * order a publish does them (docs/workspaces.md, "Where a workspace has an item").
   */
  async pending(id: number): Promise<WorkspacePending[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_pending as p')
      .leftJoin('node as n', 'n.id', 'p.node_id')
      .select([
        'n.unique_id',
        'n.text',
        'n.path',
        'p.id',
        'p.node_id',
        'p.name',
        'p.kind',
        'p.target_parent_id',
        'p.sort_order',
        'p.base_parent_id',
        'p.base_sort_order',
        'p.base_event_id',
      ])
      .where('p.workspace_id', '=', id)
      .orderBy('p.id')
      .execute()
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    const moved = rows.some((row) => row.kind === 'move')
    const places = moved ? await placesIn(this.#db, id) : undefined
    return inOrder(rows, places).map((row) => ({
      key: row.unique_id ? normaliseUuid(String(row.unique_id)) : null,
      nodeId: Number(row.node_id),
      name: String(row.text ?? row.name ?? ''),
      ...(row.name && row.name !== row.text ? { nameThen: String(row.name) } : {}),
      kind: String(row.kind) as WorkspacePending['kind'],
      targetParentId: num(row.target_parent_id),
      sortOrder: num(row.sort_order),
      baseParentId: num(row.base_parent_id),
      baseSortOrder: num(row.base_sort_order),
      baseEventId: num(row.base_event_id),
    }))
  }

  /** Drops what waits for the merge for one page, or one marker: the change is not to go. */
  /**
   * The pages a workspace set a schedule for (story 414), each with Main's schedule as
   * it was when it first did.
   */
  async scheduled(
    id: number,
  ): Promise<Array<{ nodeId: number; key: string; name: string; base: unknown[] }>> {
    const rows = await this.#db.q
      .selectFrom('workspace_schedule as w')
      .innerJoin('node as n', 'n.id', 'w.node_id')
      .select(['w.node_id', 'n.unique_id', 'n.text', 'w.base'])
      .where('w.workspace_id', '=', id)
      .execute()
    return rows.map((r) => ({
      nodeId: Number(r.node_id),
      key: normaliseUuid(String(r.unique_id)),
      name: String(r.text ?? ''),
      base: JSON.parse(String(r.base)) as unknown[],
    }))
  }

  async dropPending(
    id: number,
    nodeId: number,
    kinds?: ReadonlyArray<WorkspacePending['kind']>,
  ): Promise<void> {
    let rows = this.#db.q
      .deleteFrom('workspace_pending')
      .where('workspace_id', '=', id)
      .where('node_id', '=', nodeId)
    if (kinds) rows = rows.where('kind', 'in', [...kinds])
    await rows.execute()
    await workedIn(this.#db, id)
  }

  /**
   * All that waits for an item in the workspace goes, or these kinds, and it is where Main has it
   * among the rest (stories 1159, 1163).
   */
  async takeOut(
    id: number,
    nodeId: number,
    kinds?: ReadonlyArray<WorkspacePending['kind']>,
  ): Promise<void> {
    const placed = await this.#db.q
      .selectFrom('workspace_pending')
      .select('id')
      .where('workspace_id', '=', id)
      .where('node_id', '=', nodeId)
      .where('kind', 'in', [...(kinds ?? (['sort', 'move', 'trash', 'delete'] as const))])
      .executeTakeFirst()
    await this.dropPending(id, nodeId, kinds)
    if (placed) await putBackInOrder(this.#db, id, nodeId)
  }

  /** A page's rows in the workspace go: its versions, values and state there. */
  async dropPage(id: number, nodeId: number): Promise<void> {
    const versions = () =>
      this.#db.q
        .selectFrom('content_version')
        .select('id')
        .where('workspace_id', '=', id)
        .where('node_id', '=', nodeId)
    await this.#db.q
      .deleteFrom('property_value')
      .where('workspace_id', '=', id)
      .where('node_id', '=', nodeId)
      .execute()
    await this.#db.q
      .deleteFrom('content_version_culture_variation')
      .where('version_id', 'in', versions())
      .execute()
    await this.#db.q.deleteFrom('document_version').where('id', 'in', versions()).execute()
    await this.#db.q
      .deleteFrom('content_version')
      .where('workspace_id', '=', id)
      .where('node_id', '=', nodeId)
      .execute()
    for (const table of ['workspace_document_culture', 'workspace_document'] as const)
      await this.#db.q
        .deleteFrom(table)
        .where('workspace_id', '=', id)
        .where('node_id', '=', nodeId)
        .execute()
    await workedIn(this.#db, id)
  }

  /**
   * Closes a merged workspace (story 380): every row carrying it goes, as a
   * discard removes them, and the workspace stays, marked merged, by whom and
   * when. Called inside the merge's transaction, holding the tree's lock.
   */
  async closeMerged(id: number, by: string): Promise<void> {
    namesNoLonger(id)
    const timed = await this.#db.q
      .selectFrom('workspace')
      .select(['go_live_state', 'release_id'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (timed?.go_live_state || timed?.release_id) await releasesChanged(this.#db)
    // Story 585: before its rows go, which say the pages it still held.
    await settleTranslationJob(this.#db, id)
    // Story 436: its own copies of items Main had already went in as changes to Main's.
    const copies = (
      await this.#db.q
        .selectFrom('node')
        .select('id')
        .where('workspace_id', '=', id)
        .where('id', 'not in', (eb) =>
          eb.selectFrom('content_type').select('node_id').where('workspace_id', '=', id),
        )
        .where('id', 'not in', (eb) =>
          eb.selectFrom('data_type').select('node_id').where('workspace_id', '=', id),
        )
        .execute()
    ).map((row) => Number(row.id))
    if (copies.length > 0) await deleteNodeRows(this.#db, { ids: copies })
    const versions = () =>
      this.#db.q.selectFrom('content_version').select('id').where('workspace_id', '=', id)
    await this.#db.q.deleteFrom('property_value').where('workspace_id', '=', id).execute()
    await this.#db.q
      .deleteFrom('content_version_culture_variation')
      .where('version_id', 'in', versions())
      .execute()
    await this.#db.q.deleteFrom('document_version').where('id', 'in', versions()).execute()
    await this.#db.q.deleteFrom('content_version').where('workspace_id', '=', id).execute()
    await this.#db.q.deleteFrom('content_schedule').where('workspace_id', '=', id).execute()
    await this.#db.q.deleteFrom('workspace_schedule').where('workspace_id', '=', id).execute()
    for (const table of [
      'workspace_pending',
      'workspace_document_culture',
      'workspace_document',
      'workspace_conflict_raised',
    ] as const)
      await this.#db.q.deleteFrom(table).where('workspace_id', '=', id).execute()
    // Story 675: its comments stay, kept with the change its merge makes (keepMergedComments).
    await dropWorkspaceSchema(this.#db, id)
    // Story 399: what it staged from a source is now that source's base.
    await new ChangeSourceRepository(this.#db).merged(id)
    const merged = await this.byId(id)
    if (merged) await new LinkedWorkspaceRepository(this.#db).end(merged, 'merged')
    if (merged) await deleteKeyValue(this.#db, workspaceMiddlewareKey(merged.key))
    const now = DbDate.toDb(new Date())
    await this.#db.q
      .updateTable('workspace')
      .set({
        state: 'merged',
        merged_at: now,
        merged_by: normaliseUuid(by),
        updated_at: now,
        // Story 788: published at its time says so itself, after this.
        go_live_state: null,
      })
      .where('id', '=', id)
      .execute()
    await standIn(this.#db, id)
  }

  /**
   * Story 400: a merge closed it, making `change`: raises `WorkspacePublished`, in the merge's
   * transaction, with what it did to each page (story 783).
   */
  async announceMerged(
    id: number,
    change: AnnouncedChange,
    by: string | null,
    pages?: readonly MergedPage[],
    scheduledFor?: Date,
  ): Promise<void> {
    const merged = await this.byId(id)
    if (merged) await new ApprovalNoticeRepository(this.#db).goLiveSettled(merged.key)
    if (merged)
      await recordWorkspaceEvent(this.#db, WORKSPACE_PUBLISHED, factsOf(merged), {
        by,
        change,
        ...(pages ? { pages } : {}),
        ...(scheduledFor ? { goLive: { at: scheduledFor.toISOString() } } : {}),
      })
  }

  /**
   * Story 788: raises what became of a workspace's time: set, taken off, in doubt or missed, on
   * the transaction that did it.
   */
  async announceGoLive(
    id: number,
    alias: GoLiveEvent,
    goLive: { at: string; reason?: string },
    by: string | null,
  ): Promise<void> {
    const found = await this.byId(id)
    if (!found) return
    await recordWorkspaceEvent(this.#db, alias, factsOf(found), { by, goLive })
    await releasesChanged(this.#db)
  }

  /**
   * Story 400: the items now in conflict with Main. Those not raised before raise
   * `WorkspaceConflicted` together, and are kept so they are raised once until settled.
   */
  async conflicted(id: number, items: readonly ConflictedItem[], by: string | null): Promise<void> {
    if (items.length === 0) return
    const raised = new Set(
      (
        await this.#db.q
          .selectFrom('workspace_conflict_raised')
          .select('item')
          .where('workspace_id', '=', id)
          .execute()
      ).map((r) => String(r.item)),
    )
    const fresh = items.filter((i) => !raised.has(conflictId(i)))
    if (fresh.length === 0) return
    const now = DbDate.toDb(new Date())
    for (const item of fresh)
      await this.#db.q
        .insertInto('workspace_conflict_raised')
        .values({ workspace_id: id, item: conflictId(item), raised_at: now })
        .execute()
    const workspace = await this.byId(id)
    if (workspace)
      await recordWorkspaceEvent(this.#db, WORKSPACE_CONFLICTED, factsOf(workspace), {
        by,
        items: fresh,
      })
  }

  /** Story 407: how many items each workspace has in conflict, as last found; none where it has none. */
  async conflictCounts(ids: readonly number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>()
    if (ids.length === 0) return out
    for (const row of await this.#db.q
      .selectFrom('workspace_conflict_raised')
      .select(['workspace_id', (eb) => eb.fn.countAll<number>().as('n')])
      .where('workspace_id', 'in', [...ids])
      .groupBy('workspace_id')
      .execute())
      out.set(Number(row.workspace_id), Number(row.n))
    return out
  }

  /**
   * Story 400: what a person settled in the workspace, a page by its key or a file by its
   * path, so a conflict there later is raised again. `keepFiles` are files still in conflict.
   */
  async settled(id: number, settled: { key?: string; files?: { keep: readonly string[] } }) {
    if (settled.key) {
      const key = normaliseUuid(settled.key)
      await this.#db.q
        .deleteFrom('workspace_conflict_raised')
        .where('workspace_id', '=', id)
        .where(
          'item',
          'in',
          ['document', 'media', 'element', 'blueprint'].map((kind) => `${kind}:${key}`),
        )
        .execute()
    }
    if (settled.files) {
      let query = this.#db.q
        .deleteFrom('workspace_conflict_raised')
        .where('workspace_id', '=', id)
        .where('item', 'like', 'file:%')
      const keep = settled.files.keep.map((path) => `file:${path}`)
      if (keep.length > 0) query = query.where('item', 'not in', keep)
      await query.execute()
    }
  }

  /** Story 400: items no longer in conflict, so a conflict there later is raised again. */
  async settle(id: number, items: readonly ConflictedItem[]): Promise<void> {
    for (const some of inChunks(items))
      await this.#db.q
        .deleteFrom('workspace_conflict_raised')
        .where('workspace_id', '=', id)
        .where('item', 'in', some.map(conflictId))
        .execute()
  }

  async #withMembers(
    rows: ReadonlyArray<{
      id: number
      key: string
      name: string
      owner_key: string
      state?: string | null
      merged_at?: unknown
      merged_by?: string | null
      created_at: unknown
      updated_at: unknown
      staged_changes?: string | null
      visibility?: string | null
      tell_others?: unknown
      description?: string | null
      colour?: string | null
      now_live?: string | null
      moved_from_main?: string | null
      go_live_state?: string | null
      go_live_token?: string | null
      until_with?: string | null
      release_id?: number | null
      change_only?: unknown
    }>,
  ): Promise<Workspace[]> {
    if (rows.length === 0) return []
    const members = await this.#db.q
      .selectFrom('workspace_member')
      .select(['workspace_id', 'user_key'])
      .where(
        'workspace_id',
        'in',
        rows.map((row) => Number(row.id)),
      )
      .orderBy('added_at')
      .execute()
    const groups = await this.#db.q
      .selectFrom('workspace_group')
      .select(['workspace_id', 'group_key'])
      .where(
        'workspace_id',
        'in',
        rows.map((row) => Number(row.id)),
      )
      .orderBy('added_at')
      .orderBy('group_key')
      .execute()
    // Story 664: one waiting for approval is read only, as a staged change is.
    const sent = new Map(
      (
        await this.#db.q
          .selectFrom('workspace_request')
          // Every column: read before the upgrade too, when `approved_at` is not there yet.
          .selectAll()
          .where(
            'workspace_id',
            'in',
            rows.map((row) => Number(row.id)),
          )
          .where('state', 'in', [...OPEN_REQUEST_STATES])
          .execute()
      )
        // Story 788: one that stands in for an older server beside this one is no request.
        .filter((row) => !row.stands_in)
        .map((row) => [
          Number(row.workspace_id),
          {
            key: String(row.key),
            approved:
              row.state === 'approved' ? (DbDate.fromDb(row.approved_at) ?? new Date(0)) : null,
            ...(row.asks ? { asks: requestFrom(row) } : {}),
          },
        ]),
    )
    const inReleases = rows.flatMap((row) => (row.release_id ? [Number(row.release_id)] : []))
    const releases = new Map(
      inReleases.length === 0
        ? []
        : (
            await this.#db.q
              .selectFrom('workspace_release')
              .select(['id', 'key', 'name', 'go_live_at', 'go_live_state'])
              .where('id', 'in', [...new Set(inReleases)])
              .execute()
          ).map((row) => [
            Number(row.id),
            {
              id: Number(row.id),
              key: normaliseUuid(String(row.key)),
              name: String(row.name),
              ...releaseTime(row),
            },
          ]),
    )
    return rows.map((row) => ({
      id: Number(row.id),
      key: normaliseUuid(String(row.key)),
      name: String(row.name),
      ownerKey: normaliseUuid(String(row.owner_key)),
      memberKeys: members
        .filter((m) => Number(m.workspace_id) === Number(row.id))
        .map((m) => normaliseUuid(String(m.user_key))),
      groupKeys: groups
        .filter((g) => Number(g.workspace_id) === Number(row.id))
        .map((g) => normaliseUuid(String(g.group_key))),
      state: row.state === 'merged' ? 'merged' : 'open',
      mergedAt: DbDate.fromDb(row.merged_at) ?? null,
      mergedBy: row.merged_by ? normaliseUuid(String(row.merged_by)) : null,
      createdAt: DbDate.fromDb(row.created_at) ?? new Date(0),
      updatedAt: DbDate.fromDb(row.updated_at) ?? new Date(0),
      ...readOnlyOf(row, sent.get(Number(row.id))?.approved, goLiveOf(row)),
      ...untilAnd(row, sent.get(Number(row.id))?.key),
      ...asksOf(sent.get(Number(row.id))?.asks),
      ...(row.state === 'merged' && wentLiveOf(row) ? { wentLive: wentLiveOf(row) } : {}),
      ...(row.release_id && releases.has(Number(row.release_id))
        ? { release: releases.get(Number(row.release_id)) as NonNullable<Workspace['release']> }
        : {}),
      visibility: row.visibility === 'editors' ? 'editors' : 'members',
      tellOthers: row.tell_others === undefined ? true : fromDbBool(row.tell_others),
      description: row.description ?? null,
      colour: row.colour ?? null,
      ...(row.now_live ? { nowLive: nowLiveOf(row.now_live) } : {}),
      ...(row.moved_from_main ? { movedFromMain: movedFromMainOf(row.moved_from_main) } : {}),
    }))
  }
}

/** Where `key_value` keeps the middleware a workspace turned on for itself (story 771), until it closes. */
export const workspaceMiddlewareKey = (key: string) =>
  `Crombolo.ComponentMiddleware.Workspace.${normaliseUuid(key)}`

/**
 * Removes a workspace's own schema (story 376): its copies of types and data types,
 * with their properties, groups and relations, then its file list and every text
 * nothing else keeps. Its pages must be gone, or moved to Main's types, first.
 */
export async function dropWorkspaceSchema(db: Db, id: number): Promise<void> {
  const types = (
    await db.q.selectFrom('content_type').select('node_id').where('workspace_id', '=', id).execute()
  ).map((row) => Number(row.node_id))
  const dataTypes = (
    await db.q.selectFrom('data_type').select('node_id').where('workspace_id', '=', id).execute()
  ).map((row) => Number(row.node_id))
  if (types.length > 0) {
    const properties = () =>
      db.q.selectFrom('property_type').select('id').where('content_type_id', 'in', types)
    await db.q.deleteFrom('property_value').where('property_type_id', 'in', properties()).execute()
    await db.q
      .deleteFrom('member_property_type')
      .where('property_type_id', 'in', properties())
      .execute()
    await db.q.deleteFrom('property_type').where('content_type_id', 'in', types).execute()
    await db.q
      .deleteFrom('property_type_group')
      .where('content_type_node_id', 'in', types)
      .execute()
    await db.q
      .deleteFrom('content_type_composition')
      .where((eb) =>
        eb.or([
          eb('child_content_type_id', 'in', types),
          eb('parent_content_type_id', 'in', types),
        ]),
      )
      .execute()
    await db.q
      .deleteFrom('content_type_allowed_child')
      .where((eb) =>
        eb.or([eb('content_type_id', 'in', types), eb('allowed_content_type_id', 'in', types)]),
      )
      .execute()
    await db.q.deleteFrom('content_type').where('workspace_id', '=', id).execute()
  }
  await db.q.deleteFrom('data_type').where('workspace_id', '=', id).execute()
  const nodes = [...types, ...dataTypes]
  if (nodes.length > 0) await db.q.deleteFrom('node').where('id', 'in', nodes).execute()
  await new WorkspaceFileRepository(db).discard(id)
}

/**
 * Story 458: what a staged workspace's merge records as applied: each change staged there
 * and each change one of them includes, once each. Pure.
 */
export function appliedWith(
  staged: readonly StagedChange[],
): Array<{ key: string; name: string | null; linked?: true }> {
  const out = new Map<string, { key: string; name: string | null; linked?: true }>()
  for (const change of staged) {
    const key = normaliseUuid(change.key)
    if (!out.has(key))
      out.set(key, {
        key: change.key,
        name: change.name,
        ...(change.linked ? { linked: true as const } : {}),
      })
    for (const included of change.includes ?? [])
      if (!out.has(normaliseUuid(included)))
        out.set(normaliseUuid(included), { key: included, name: null })
  }
  return [...out.values()]
}

const releaseTime = (row: {
  go_live_at: unknown
  go_live_state: string | null
}): Pick<NonNullable<Workspace['release']>, 'goLive'> => {
  const at = DbDate.fromDb(row.go_live_at as never)
  const state = row.go_live_state
  return at && (state === 'scheduled' || state === 'failed') ? { goLive: { at, state } } : {}
}

/** What is read only as it was made, held up too while the workspace waits for approval. */
const readOnlyOf = (
  row: { staged_changes?: string | null; change_only?: unknown },
  /** When it was approved, null while it waits; undefined where it is not sent. */
  sent: Date | null | undefined,
  goLive: WorkspaceGoLive | undefined,
): Pick<
  Workspace,
  | 'stagedChanges'
  | 'stagedReadOnly'
  | 'stagedAsCame'
  | 'changeOnly'
  | 'sent'
  | 'approvedAt'
  | 'goLive'
> => {
  const staged = stagedOf(row.staged_changes)
  const changeOnly = changeOnlyOf(row, staged)
  return {
    ...staged,
    stagedReadOnly:
      staged.stagedReadOnly || changeOnly || sent !== undefined || goLive !== undefined,
    stagedAsCame: !!staged.stagedChanges && staged.stagedReadOnly,
    changeOnly,
    ...(sent !== undefined || goLive ? { sent: true } : {}),
    ...(sent ? { approvedAt: sent } : {}),
    ...(goLive ? { goLive } : {}),
  }
}

/** Story 1117: the time its pages come down, and what one made for such a time takes down. */
const untilAnd = (
  row: { state?: string | null },
  request: string | undefined,
): Pick<Workspace, 'until' | 'takesDown' | 'untilMade'> => {
  const until = row.state === 'merged' ? undefined : untilOf(row, request)
  const takesDown = takesDownOf(row)
  const untilMade = untilMadeOf(row)
  return {
    ...(until ? { until } : {}),
    ...(takesDown ? { takesDown } : {}),
    ...(untilMade ? { untilMade } : {}),
  }
}

const asksOf = (request: WorkspaceRequest | undefined): Pick<Workspace, 'asks'> =>
  request ? { asks: request } : {}

const nameOf = (row: { name: string }) => String(row.name).trim().toLowerCase()

/** Story 1148: a link to another site's belongs to a workspace, so one that has it is one. */
/**
 * Story 1119: a declared import whose workspace is discarded is not to come: the files a start-up
 * found for it stay on the site, as a finished change of its own.
 */
async function notPublished(tx: Db, gone: Workspace): Promise<void> {
  const sources = new ChangeSourceRepository(tx)
  const bundle = await sources.bundleOf(gone.id)
  const changes = new ChangeRepository(tx)
  if (bundle === undefined || (await changes.expected())?.bundleId !== bundle) return
  const others = (await sources.stagedAllFrom(`${IMPORT_SOURCE}${bundle}`)).some(
    (id) => id !== gone.id,
  )
  if (!others) await changes.finishExpected(gone.name)
}

const changeOnlyOf = (
  row: { change_only?: unknown },
  { stagedChanges, stagedReadOnly }: Pick<Workspace, 'stagedChanges' | 'stagedReadOnly'>,
): boolean =>
  fromDbBool(row.change_only ?? false) ||
  (!!stagedChanges && stagedReadOnly && !stagedChanges.some((change) => change.linked))

/**
 * Story 1148: whether what is staged under its name goes into it: a workspace, or a change staged
 * from another site before. Never what someone did here in one step. Pure.
 */
export const isStagedInto = (workspace: Workspace): boolean =>
  workspace.state === 'open' && (!workspace.changeOnly || workspace.stagedAsCame)

export function stagedOf(
  text: string | null | undefined,
): Pick<Workspace, 'stagedChanges' | 'stagedReadOnly'> {
  if (!text) return { stagedChanges: null, stagedReadOnly: false }
  const parsed = JSON.parse(String(text)) as { readOnly: boolean; changes: StagedChange[] }
  return { stagedChanges: parsed.changes, stagedReadOnly: parsed.readOnly }
}
