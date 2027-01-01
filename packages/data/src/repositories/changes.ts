/**
 * Every change to a site, recorded (story 381). A change is a run, as an applied
 * bundle is: a merged workspace, a direct edit of the definitions or files, or a
 * revert. Its files are `change_item` rows, each with its text before and after,
 * kept once by hash; its pages are the run's `content_transfer_change` rows. A
 * person's direct edits gather in one change until ten minutes pass with none;
 * their page edits are counted on it from the pages' own history, not listed.
 */

import { normaliseUuid } from '@crombolo/core'
import { sql } from 'kysely'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { readKeyValue } from '../migrations.ts'
import { grouped, inChunks } from '../read-ahead.ts'
import { currentSchemaState } from '../schema-state.ts'
import { ChangeSourceRepository } from './change-sources.ts'
import { ContentEventRepository } from './content-events.ts'
import { fileHash, LostTextError, namingTexts, textsOf, withTexts } from './kept-texts.ts'
import {
  BINNED_BELOW,
  type BinnedWith,
  belowItems,
  binnedItems,
  type KeptBelow,
  keptAbove,
  REMOVED_BELOW,
  type RemovedTop,
} from './removed-below.ts'
import { undoneLastBy } from './run-family.ts'
import { keepServed, type PageMarkers } from './served-before.ts'
import { isListedSiteFile, isSettingsFile, SiteFileRepository } from './site-files.ts'

/** `replace`: a whole site applied over one that held pages (story 383). */
export type ChangeSource =
  | 'bundle'
  | 'replace'
  | 'merge'
  | 'edit'
  | 'revert'
  | 'outside'
  | 'approval'

/** Story 690: the status of a run declared for a bundle's import that has not come yet. */
export const EXPECTED = 'expected'

/** What went with an item a change removed is counted with its pages, not its files. */
const WENT_BELOW = [REMOVED_BELOW, BINNED_BELOW]

/** Story 544: set while a site's settings wait to travel whole in its next change. */
export const SETTINGS_LEVELLING = 'Crombolo.SiteFiles.SettingsLevelling'

/** A settings file carried whole to level the site it reaches; a revert leaves it. */
export const LEVELLED = 'file-levelled'

/**
 * Runs that moved people rather than content (story 477's members files): recorded with the
 * imports so they revert the same way, and never a change, so never listed, looked up or
 * moved as one.
 */
export const PEOPLE_RUN_KINDS = ['members', 'users'] as const

/**
 * Story 549: what a site runs as a person's edit opens, by the database it was set on. Kept
 * by the database's lock manager, which every transaction on it shares.
 */
const beforeEdits = new WeakMap<object, (db: Db) => Promise<void>>()

/** Runs `hook`, on the handle the edit opens on, before each person's edit opens on `db`'s database. */
export function beforeEditBegins(db: Db, hook: ((db: Db) => Promise<void>) | undefined): void {
  if (hook) beforeEdits.set(db.locks, hook)
  else beforeEdits.delete(db.locks)
}

/** How long a person's direct edits keep gathering in one change. */
export const EDIT_WINDOW_MS = 10 * 60 * 1000

/** Story 411: where a change keeps a page's place and whether it was published: `places/<key>`. */
export const PLACE_PREFIX = 'places/'

/** Story 460: where a change keeps who may see a page, before and after: `access/<key>`. */
export const ACCESS_PREFIX = 'access/'

/**
 * Story 955: where an import's change keeps who may see a media item, before and after:
 * `media-access/<key>`. One made any other way is in the media access file.
 */
export const MEDIA_ACCESS_PREFIX = 'media-access/'

/**
 * Story 957: where a revert keeps what the last import had left for the next to compare with,
 * before it and after: `imported/<key>`.
 */
export const IMPORTED_PREFIX = 'imported/'

/**
 * Story 492: where an applied bundle's change keeps each file it wrote that a change does
 * not carry: `left-out/<the bundle's path>`, with what it did to it.
 */
export const LEFT_OUT_PREFIX = 'left-out/'
/** What such an item says of a file that an import left as somebody had changed it meanwhile (story 1284). */
const STAYED = 'stayed'
/** Takes an item of a change as named so, and answers the file's path in a bundle. */
export const stayedIn = (item: Pick<ChangeItem, 'path' | 'after'>): string | undefined =>
  item.path.startsWith(LEFT_OUT_PREFIX) && item.after === STAYED
    ? item.path.slice(LEFT_OUT_PREFIX.length)
    : undefined

/** Story 411: where a change keeps the order of a parent's children: `orders/<key>` or `orders/root`. */
export const ORDER_PREFIX = 'orders/'

/** Story 900: where a change keeps each language it added, not there before it: `languages-added/<iso>`. */
export const LANGUAGE_ADDED_PREFIX = 'languages-added/'

/** A language a change added, as the change keeps it. */
export const languageAdded = (iso: string, name: string): ChangeItemInput => ({
  path: `${LANGUAGE_ADDED_PREFIX}${iso}`,
  kind: 'page',
  class: 'none',
  before: null,
  after: name,
})

/** Where a page stood, beside its content, as a change carries it (story 411). */
export interface PagePlace {
  parentKey: string | null
  published: boolean
  /** In the recycle bin. */
  trashed?: boolean
  /** Story 833: where it stood among the pages beside it, before 0.113.0 not kept. */
  sortOrder?: number
  /** What it had been in before the recycle bin (story 908); absent where nothing said, and before 0.117.0. */
  binnedFrom?: string | null | undefined
  /** Story 935: what came out of the recycle bin with it, below it, by key. */
  along?: string[]
  /** Story 1162: the languages the change took it down in, after it; absent before 0.118.0. */
  down?: string[]
}

/** Story 425: where a change keeps the order a page it made or moved stood in: `siblings/<parent>` or `siblings/root`. */
export const SIBLINGS_PREFIX = 'siblings/'

/** The item path for the order a parent's children stood in when a change put a page among them. */
export const siblingsPath = (parentKey: string | null) =>
  `${SIBLINGS_PREFIX}${parentKey ? normaliseUuid(parentKey) : 'root'}`

/** The item path for a parent's children's order. */
export const orderPath = (parentKey: string | null) =>
  `${ORDER_PREFIX}${parentKey ? normaliseUuid(parentKey) : 'root'}`

export interface Change {
  id: string
  kind: ChangeSource
  name: string | null
  /** The identity that travels with it to another site (story 383). */
  key: string
  madeBy: string | null
  appliedBy: string | null
  workspaceKey: string | null
  revertsId: string | null
  status: string
  startedAt: Date
  finishedAt: Date | null
  closedAt: Date | null
  items: number
  pages: number
  /** Story 664: the workflows that approved a workspace's merge, each with who approved it. */
  approvals?: ChangeApproval[]
}

/** Story 664: a workflow that approved a change, and the people who approved it at each stage. */
export interface ChangeApproval {
  workflow: string
  approvedBy: Array<{ key: string; name: string }>
  /** Story 671: who chose to skip it, where it was skipped. */
  skippedBy?: { key: string; name: string }
  /** Story 672: the administrator who went ahead without its approval, and why. */
  notApproved?: { by: { key: string; name: string }; reason: string }
}

/** Story 546: a change as an item it touched names it: its travelling key, name and when. */
export interface AppliedChange {
  key: string
  name: string | null
  appliedAt: Date
  /** Story 560: the changes from elsewhere its run applied with it, as a staged release's merge does. */
  includes?: string[]
}

const appliedChangeOf = (r: {
  id: string
  change_key: string | null
  name: string | null
  started_at: unknown
  finished_at: unknown
}): AppliedChange => ({
  key: String(r.change_key ?? r.id),
  name: r.name ?? null,
  appliedAt: DbDate.fromDb(r.finished_at) ?? DbDate.fromDb(r.started_at) ?? new Date(0),
})

/**
 * The key a change goes to another site by: an import's is its bundle's id. The undo of one from
 * before story 1082 has none kept, and is known by its run's.
 */
const travellingKey = (r: {
  id: unknown
  change_key: unknown
  bundle_id: unknown
  direction: unknown
}): string => String(r.change_key ?? (r.direction === 'revert' ? r.id : r.bundle_id))

export interface ChangeItem {
  id: number
  changeId: string
  path: string
  kind: string
  class: string
  before: string | null
  after: string | null
  /** The sides whose text is lost: each is an error naming the file as it is read. */
  lost?: ReadonlyArray<'before' | 'after'>
}

/** One item as it is recorded. */
export interface ChangeItemInput {
  path: string
  kind: string
  class: string
  before: string | null
  after: string | null
  /** The hash of what it was, where that text is lost: in place of `before`. */
  beforeLost?: string
}

const lostIn = (path: string) =>
  new LostTextError(
    path,
    `The text of ${path} kept with this change is lost, so the change can't be shown, reverted or moved.`,
  )

export class ChangeRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /**
   * Starts a change; its id is its key, which travels with it. A key an earlier run
   * has already, as a change applied again since reverted, gets a run of its own.
   */
  async begin(change: {
    kind: Exclude<ChangeSource, 'bundle' | 'replace'>
    name: string | null
    madeBy: string | null
    appliedBy?: string | null
    workspaceKey?: string | null
    revertsId?: string | null
    key?: string
  }): Promise<string> {
    if (change.kind === 'edit') await beforeEdits.get(this.#db.locks)?.(this.#db)
    const key = normaliseUuid(change.key ?? crypto.randomUUID())
    const taken = await this.#db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('id', '=', key)
      .execute()
    const id = taken.length > 0 ? normaliseUuid(crypto.randomUUID()) : key
    const state = await currentSchemaState(this.#db)
    const now = DbDate.toDb(new Date())
    await this.#db.q
      .insertInto('content_transfer_run')
      .values({
        id,
        bundle_id: id,
        bundle_label: change.name,
        direction: change.kind === 'revert' ? 'revert' : 'import',
        reverts_run_id: change.revertsId ?? null,
        schema_state_id: state.id,
        started_at: now,
        finished_at: now,
        applied_by: change.appliedBy ?? change.madeBy,
        node_count: 0,
        status: 'applied',
        change_kind: change.kind,
        name: change.name,
        change_key: key,
        made_by: change.madeBy,
        workspace_key: change.workspaceKey ?? null,
      })
      .execute()
    // Story 493: it names the site's files as they are, until it changes one.
    await new SiteFileRepository(this.#db).stamp(id)
    if (change.kind === 'edit' || change.kind === 'merge') await this.#level(id)
    return id
  }

  /**
   * Story 544: the first change a person makes after the upgrade carries each settings file
   * whole, so a site it reaches takes them all, or says where it differs.
   */
  async #level(id: string): Promise<void> {
    if ((await readKeyValue(this.#db, SETTINGS_LEVELLING)) === undefined) return
    await this.#db.q.deleteFrom('key_value').where('key', '=', SETTINGS_LEVELLING).execute()
    const files = new SiteFileRepository(this.#db)
    const listed = [...(await files.list())].filter(([path]) => isSettingsFile(path))
    if (listed.length === 0) return
    await namingTexts(this.#db, { hashes: listed.map(([, hash]) => hash) }, (tx) =>
      tx.q
        .insertInto('change_item')
        .values(
          listed.map(([path, hash]) => ({
            run_id: id,
            path,
            kind: LEVELLED,
            class: 'none',
            before_hash: null,
            after_hash: hash,
          })),
        )
        .execute(),
    )
  }

  /** Records a change brought from another site as applied here, in run `runId` (story 383). */
  async applied(change: { key: string; name: string | null }, runId: string): Promise<void> {
    // Applied again since reverted: the latest run is the one it stands on.
    await this.#db.q
      .deleteFrom('applied_change')
      .where('change_key', '=', normaliseUuid(change.key))
      .execute()
    await this.#db.q
      .insertInto('applied_change')
      .values({
        change_key: normaliseUuid(change.key),
        run_id: runId,
        name: change.name,
        applied_at: DbDate.toDb(new Date()),
      })
      .execute()
  }

  /**
   * Which of these changes this site holds: applied from elsewhere and not since
   * reverted, or made here.
   */
  async held(keys: readonly string[]): Promise<Set<string>> {
    const wanted = keys.map(normaliseUuid)
    if (wanted.length === 0) return new Set()
    const applied = await this.#db.q
      .selectFrom('applied_change as a')
      .leftJoin('content_transfer_run as r', 'r.id', 'a.run_id')
      .select(['a.change_key', 'r.status'])
      .where('a.change_key', 'in', wanted)
      .execute()
    const fromElsewhere = new Set(applied.map((r) => String(r.change_key)))
    // Made here, even since reverted: a change that was reverted does not come back by another route.
    // Story 685: an import is known by its bundle's id, as the site's changes name it.
    const made = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'change_key', 'bundle_id', 'direction'])
      .where((eb) =>
        eb.or([
          eb('change_key', 'in', wanted),
          eb.and([eb('change_key', 'is', null), eb('bundle_id', 'in', wanted)]),
          eb.and([
            eb('change_key', 'is', null),
            eb('direction', '=', 'revert'),
            eb('id', 'in', wanted),
          ]),
        ]),
      )
      .execute()
    return new Set([
      ...applied.filter((r) => r.status !== 'reverted').map((r) => String(r.change_key)),
      ...made.map(travellingKey).filter((k) => !fromElsewhere.has(k)),
    ])
  }

  /**
   * Story 731: every change this site holds, by key, sorted: what `held` answers for each.
   * A people run and an import still expected are no change.
   */
  async heldKeys(): Promise<string[]> {
    const applied = await this.#db.q
      .selectFrom('applied_change as a')
      .leftJoin('content_transfer_run as r', 'r.id', 'a.run_id')
      .select(['a.change_key', 'r.status'])
      .execute()
    const fromElsewhere = new Set(applied.map((r) => String(r.change_key)))
    const made = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'change_key', 'bundle_id', 'direction'])
      .where('status', '<>', EXPECTED)
      .where((eb) =>
        eb.or([eb('change_kind', 'is', null), eb('change_kind', 'not in', [...PEOPLE_RUN_KINDS])]),
      )
      .execute()
    return [
      ...new Set([
        ...applied.filter((r) => r.status !== 'reverted').map((r) => String(r.change_key)),
        ...made.map((r) => normaliseUuid(travellingKey(r))).filter((k) => !fromElsewhere.has(k)),
      ]),
    ].sort()
  }

  /**
   * Story 731: records each of these changes, held where a whole site was copied from, as
   * applied here by run `runId`, the copy's import. One this site holds already is left as it
   * is, so undoing the copy takes away only what it brought.
   */
  async heldWith(keys: readonly string[], runId: string): Promise<void> {
    // A key longer than a change's own, an import's bundle id, has no row to be held in.
    const wanted = [...new Set(keys.map(normaliseUuid))].filter((key) => key.length <= 36)
    const at = DbDate.toDb(new Date())
    for (const some of inChunks(wanted)) {
      const held = await this.held(some)
      const rows = some
        .filter((key) => !held.has(key))
        .map((key) => ({ change_key: key, run_id: runId, name: null, applied_at: at }))
      if (rows.length === 0) continue
      // Reverted where it was applied, it is held again by the copy's run.
      await this.#db.q
        .deleteFrom('applied_change')
        .where(
          'change_key',
          'in',
          rows.map((r) => r.change_key),
        )
        .execute()
      await this.#db.q.insertInto('applied_change').values(rows).execute()
    }
  }

  /**
   * Story 560: when this site took each of these changes it holds, made here or applied here,
   * by key; one it doesn't hold is absent. Ordered as `AppliedChange.appliedAt` is.
   */
  async takenAt(keys: readonly string[]): Promise<Map<string, Date>> {
    const wanted = [...new Set(keys.map(normaliseUuid))]
    const out = new Map<string, Date>()
    if (wanted.length === 0) return out
    const held = await this.held(wanted)
    const when = (r: { started_at: unknown; finished_at: unknown }) =>
      DbDate.fromDb(r.finished_at) ?? DbDate.fromDb(r.started_at) ?? new Date(0)
    const applied = await this.#db.q
      .selectFrom('applied_change as a')
      .innerJoin('content_transfer_run as r', 'r.id', 'a.run_id')
      .select(['a.change_key', 'r.started_at', 'r.finished_at'])
      .where('a.change_key', 'in', wanted)
      .execute()
    const made = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['change_key', 'started_at', 'finished_at'])
      .where('change_key', 'in', wanted)
      .execute()
    for (const r of [...made, ...applied]) {
      const key = normaliseUuid(String(r.change_key))
      if (held.has(key) && !out.has(key)) out.set(key, when(r))
    }
    return out
  }

  /** Story 458: the changes a run applied besides itself, which its bundle names as `includes`. */
  async includedIn(runId: string, self: string): Promise<string[]> {
    const rows = await this.#db.q
      .selectFrom('applied_change')
      .select('change_key')
      .where('run_id', '=', runId)
      .execute()
    const own = normaliseUuid(self)
    return rows
      .map((r) => String(r.change_key))
      .filter((k) => k !== own)
      .sort()
  }

  /** Story 1147: the run a change taken from another site was applied in; undefined for none. */
  async appliedIn(key: string): Promise<string | undefined> {
    const row = await this.#db.q
      .selectFrom('applied_change')
      .select('run_id')
      .where('change_key', '=', normaliseUuid(key))
      .executeTakeFirst()
    return row ? String(row.run_id) : undefined
  }

  /** Story 458: which of these changes this site took from another site. */
  async takenFromElsewhere(keys: readonly string[]): Promise<Set<string>> {
    const wanted = [...new Set(keys.map(normaliseUuid))]
    if (wanted.length === 0) return new Set()
    const rows = await this.#db.q
      .selectFrom('applied_change')
      .select('change_key')
      .where('change_key', 'in', wanted)
      .execute()
    return new Set(rows.map((r) => String(r.change_key)))
  }

  /** Story 458: changes sent back to where a staged change was made, in the send-back `sentIn`. */
  async sentBack(
    sentIn: { key: string; name: string | null },
    keys: readonly string[],
  ): Promise<void> {
    const at = DbDate.toDb(new Date())
    for (const key of new Set(keys.map(normaliseUuid)))
      await this.#db.q
        .insertInto('sent_back_change')
        .values({
          change_key: key,
          sent_in: normaliseUuid(sentIn.key),
          sent_in_name: sentIn.name,
          sent_at: at,
        })
        .execute()
  }

  /** Story 458: the send-back each of these changes went in, by change; those never sent are absent. */
  async sentBackIn(
    keys: readonly string[],
  ): Promise<Map<string, { key: string; name: string | null }>> {
    const wanted = [...new Set(keys.map(normaliseUuid))]
    const out = new Map<string, { key: string; name: string | null }>()
    if (wanted.length === 0) return out
    const rows = await this.#db.q
      .selectFrom('sent_back_change')
      .select(['change_key', 'sent_in', 'sent_in_name'])
      .where('change_key', 'in', wanted)
      .orderBy('sent_at', 'desc')
      .execute()
    for (const r of rows)
      if (!out.has(String(r.change_key)))
        out.set(String(r.change_key), {
          key: String(r.sent_in),
          name: (r.sent_in_name as string | null) ?? null,
        })
    return out
  }

  /**
   * Story 458: the applied changes that touched a page (by key) or a file (by path), newest
   * first, each with where it found the item: the page's event before it, or the file's text.
   */
  async touching(item: { page: string } | { file: string }): Promise<
    Array<{
      id: string
      key: string
      name: string | null
      beforeEventId: number | null
      before: string | null
    }>
  > {
    if ('page' in item) {
      const rows = await this.#db.q
        .selectFrom('content_transfer_change as c')
        .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
        .select([
          'r.id',
          'r.change_key',
          'r.name',
          'c.before_event_id',
          'c.event_id',
          'c.id as row',
        ])
        .where('c.node_key', '=', normaliseUuid(item.page))
        .where('r.status', '=', 'applied')
        .execute()
      const at = (r: (typeof rows)[number]) => Number(r.event_id ?? r.before_event_id ?? 0)
      return rows
        .sort((a, b) => at(b) - at(a) || Number(b.row) - Number(a.row))
        .map((r) => ({
          id: String(r.id),
          key: String(r.change_key ?? r.id),
          name: (r.name as string | null) ?? null,
          beforeEventId: r.before_event_id === null ? null : Number(r.before_event_id),
          before: null,
        }))
    }
    const versions = (await this.versions(item.file)).reverse()
    const runs = new Map(
      (
        await (versions.length === 0
          ? Promise.resolve([])
          : this.#db.q
              .selectFrom('content_transfer_run')
              .select(['id', 'change_key', 'name', 'status'])
              .where('id', 'in', [...new Set(versions.map((v) => v.changeId))])
              .execute())
      ).map((r) => [String(r.id), r]),
    )
    return versions.flatMap((v) => {
      const run = runs.get(v.changeId)
      if (run?.status !== 'applied') return []
      return [
        {
          id: v.changeId,
          key: String(run.change_key ?? run.id),
          name: (run.name as string | null) ?? null,
          beforeEventId: null,
          before: v.before,
        },
      ]
    })
  }

  /**
   * Story 546: the applied change that last touched each of these pages or media items, by
   * key, in one read; an item no change touched is absent. Newest as `touching` orders them.
   */
  async latestForPages(keys: readonly string[]): Promise<Map<string, AppliedChange>> {
    const out = new Map<string, AppliedChange>()
    const best = new Map<string, [number, number]>()
    const runs = new Map<string, string>()
    for (const rows of await this.#touchingRows(keys))
      for (const r of rows) {
        const key = normaliseUuid(String(r.node_key))
        const rank: [number, number] = [Number(r.event_id ?? r.before_event_id ?? 0), Number(r.row)]
        const held = best.get(key)
        if (held && (held[0] > rank[0] || (held[0] === rank[0] && held[1] > rank[1]))) continue
        best.set(key, rank)
        out.set(key, appliedChangeOf(r))
        runs.set(key, String(r.id))
      }
    const ids = [...new Set(runs.values())]
    if (ids.length === 0) return out
    const included = new Map<string, string[]>()
    for (const r of await this.#db.q
      .selectFrom('applied_change')
      .select(['run_id', 'change_key'])
      .where('run_id', 'in', ids)
      .execute())
      included.set(String(r.run_id), [
        ...(included.get(String(r.run_id)) ?? []),
        String(r.change_key),
      ])
    for (const [key, run] of runs) {
      const change = out.get(key) as AppliedChange
      const others = (included.get(run) ?? []).filter((k) => k !== change.key).sort()
      if (others.length > 0) out.set(key, { ...change, includes: others })
    }
    return out
  }

  /** Story 546: the applied change that made each of a page's versions, by its event id. */
  async byEvents(pageKey: string): Promise<Map<number, AppliedChange>> {
    const out = new Map<number, AppliedChange>()
    for (const rows of await this.#touchingRows([pageKey]))
      for (const r of rows) if (r.event_id !== null) out.set(Number(r.event_id), appliedChangeOf(r))
    return out
  }

  async #touchingRows(keys: readonly string[]) {
    const wanted = [...new Set(keys.map(normaliseUuid))]
    const chunks: string[][] = []
    for (let i = 0; i < wanted.length; i += 500) chunks.push(wanted.slice(i, i + 500))
    return Promise.all(
      chunks.map((chunk) =>
        this.#db.q
          .selectFrom('content_transfer_change as c')
          .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
          .select([
            'r.id',
            'r.change_key',
            'r.name',
            'r.started_at',
            'r.finished_at',
            'c.node_key',
            'c.event_id',
            'c.before_event_id',
            'c.id as row',
          ])
          .where('c.node_key', 'in', chunk)
          .where('r.status', '=', 'applied')
          .execute(),
      ),
    )
  }

  /** Story 458: closes a direct-edit change still gathering edits, so later ones start another. */
  async closeIfOpen(id: string, now = new Date()): Promise<void> {
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ closed_at: DbDate.toDb(now) })
      .where('id', '=', id)
      .where('change_kind', '=', 'edit')
      .where('closed_at', 'is', null)
      .execute()
  }

  /** Whether the site holds any page, media item or Library item outside a workspace. */
  async holdsPages(): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('content')
      .innerJoin('node', 'node.id', 'content.node_id')
      .select('node.id')
      .where('node.workspace_id', 'is', null)
      .limit(1)
      .execute()
    return rows.length > 0
  }

  /** Story 690: the run expected for a bundle not yet imported, if one is. */
  async expected(): Promise<{ id: string; bundleId: string; since: Date } | undefined> {
    const row = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'bundle_id', 'started_at'])
      .where('status', '=', EXPECTED)
      .orderBy('started_at', 'desc')
      .executeTakeFirst()
    return row
      ? {
          id: String(row.id),
          bundleId: String(row.bundle_id),
          since: DbDate.fromDb(row.started_at) ?? new Date(0),
        }
      : undefined
  }

  /**
   * Story 690: a run for a bundle's import to come, which a start-up files what it finds
   * into until the import fills it. One already expected for the bundle is kept.
   */
  async expect(bundleId: string, by: string | null, label?: string): Promise<string> {
    const held = await this.expected()
    if (held?.bundleId === bundleId) return held.id
    const id = normaliseUuid(crypto.randomUUID())
    const state = await currentSchemaState(this.#db)
    await this.#db.q
      .insertInto('content_transfer_run')
      .values({
        id,
        bundle_id: bundleId,
        bundle_label: label ?? null,
        direction: 'import',
        reverts_run_id: null,
        schema_state_id: state.id,
        started_at: DbDate.toDb(new Date()),
        applied_by: by,
        node_count: 0,
        status: EXPECTED,
        change_kind: 'bundle',
      })
      .execute()
    await new SiteFileRepository(this.#db).stamp(id)
    return id
  }

  /**
   * Story 690: ends the wait of a run expected but not imported. What a start-up filed
   * into it becomes a change made outside the back office, named `outside`; one holding
   * nothing is removed. Answers the run ended.
   */
  async endExpected(outside: string, by: string | null): Promise<string | undefined> {
    const held = await this.expected()
    if (!held) return undefined
    const items = await this.#db.q
      .selectFrom('change_item')
      .select('id')
      .where('run_id', '=', held.id)
      .limit(1)
      .execute()
    if (items.length === 0)
      await this.#db.q.deleteFrom('content_transfer_run').where('id', '=', held.id).execute()
    else
      await this.#db.q
        .updateTable('content_transfer_run')
        .set({
          status: 'applied',
          change_kind: 'outside',
          name: outside,
          bundle_id: held.id,
          bundle_label: outside,
          change_key: held.id,
          made_by: by,
          finished_at: DbDate.toDb(new Date()),
        })
        .where('id', '=', held.id)
        .execute()
    return held.id
  }

  /**
   * Story 1119: ends the wait of a run whose import is published nowhere else: what start-ups filed
   * into it is a finished change of the import's, called `name`; one holding nothing is removed.
   * Answers the change, by its id.
   */
  async finishExpected(name: string | null): Promise<string | undefined> {
    const held = await this.expected()
    if (!held) return undefined
    if ((await this.#itemPaths(held.id)).length === 0) {
      await this.#db.q.deleteFrom('content_transfer_run').where('id', '=', held.id).execute()
      return undefined
    }
    const now = DbDate.toDb(new Date())
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ status: 'applied', name, finished_at: now, closed_at: now })
      .where('id', '=', held.id)
      .execute()
    return held.id
  }

  /** Story 1119: puts what start-ups filed into the expected run in the change its import was published as. */
  async takeExpected(changeId: string): Promise<void> {
    const held = await this.expected()
    if (!held) return
    const already = new Set(await this.#itemPaths(changeId))
    const items = await this.#db.q
      .selectFrom('change_item')
      .select(['id', 'path', 'before_hash'])
      .where('run_id', '=', held.id)
      .execute()
    for (const { id, path, before_hash } of items)
      if (already.has(String(path))) {
        // Changed by both, it was before either what the start-up found.
        await this.#db.q
          .updateTable('change_item')
          .set({ before_hash })
          .where('run_id', '=', changeId)
          .where('path', '=', String(path))
          .execute()
        await this.#db.q.deleteFrom('change_item').where('id', '=', id).execute()
      } else
        await this.#db.q
          .updateTable('change_item')
          .set({ run_id: changeId })
          .where('id', '=', id)
          .execute()
    await this.#db.q.deleteFrom('content_transfer_run').where('id', '=', held.id).execute()
  }

  async #itemPaths(runId: string): Promise<string[]> {
    const rows = await this.#db.q
      .selectFrom('change_item')
      .select('path')
      .where('run_id', '=', runId)
      .execute()
    return rows.map((row) => String(row.path))
  }

  /** Marks an applied whole site as replacing everything the site held (story 383). */
  async markReplacing(runId: string): Promise<void> {
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ change_kind: 'replace' })
      .where('id', '=', runId)
      .execute()
  }

  /**
   * Story 895: closes the open edits, but this one, that hold a file it now changes. Each keeps
   * the file as it left it, so what its author changes next is not kept with what came before
   * this, and undoing either takes nothing of the other's.
   */
  async #closeOthersOn(changeId: string, inputs: readonly ChangeItemInput[]): Promise<void> {
    const paths = new Set(inputs.filter((i) => i.kind !== 'page').map((i) => i.path))
    for (const some of inChunks(paths)) {
      const open = await this.#db.q
        .selectFrom('content_transfer_run as r')
        .innerJoin('change_item as i', 'i.run_id', 'r.id')
        .select(['r.id', 'r.finished_at'])
        .distinct()
        .where('r.change_kind', '=', 'edit')
        .where('r.closed_at', 'is', null)
        .where('r.id', '<>', changeId)
        .where('i.path', 'in', some)
        .execute()
      for (const { id, finished_at } of open)
        await this.#closeUnfinished(String(id), DbDate.fromDb(finished_at) ?? new Date(), changeId)
    }
  }

  /**
   * Closes an edit its author didn't finish. Story 1025: one that holds files or dictionary words is
   * announced as theirs, as what follows it can't be passed on without it. One closed by its own
   * undo is not, as an undo isn't announced either.
   */
  async #closeUnfinished(id: string, at: Date, takenBy?: string): Promise<void> {
    await this.#db.transaction(async (tx) => {
      const own = new ChangeRepository(tx)
      const closed = await own.#close(id, at)
      if (takenBy && (await own.byId(takenBy))?.revertsId === id) return
      const holds = await tx.q
        .selectFrom('change_item')
        .select('id')
        .where('run_id', '=', id)
        .where('kind', 'like', 'file-%')
        .where(sql<boolean>`coalesce(before_hash, '') <> coalesce(after_hash, '')`)
        .limit(1)
        .executeTakeFirst()
      const userKey = (await own.byId(id))?.madeBy
      if (!holds || !userKey) return
      const person = await tx.q
        .selectFrom('user_account')
        .select('user_name')
        .where(sql<string>`cast(key as text)`, '=', userKey)
        .executeTakeFirst()
      await new ContentEventRepository(tx).record({
        kind: 'change-published',
        entityType: 'Document',
        entityKey: null,
        facts: {
          v: 1,
          webhook: {
            alias: 'Crombolo.ChangePublished',
            key: '',
            change: { ...closed, by: 'person' },
          },
        },
        actor: { kind: 'user', name: String(person?.user_name ?? 'The command line'), userKey },
      })
    })
  }

  /**
   * Story 956: closes every open edit but this one that holds a page a change took. Each keeps the
   * page as it left it, so what its author saves next starts another, and each can be undone.
   */
  async closeEditsHolding(changeId: string): Promise<void> {
    const open = await this.#db.q
      .selectFrom('content_transfer_run as r')
      .innerJoin('content_transfer_change as c', 'c.run_id', 'r.id')
      .innerJoin('content_transfer_change as mine', 'mine.node_key', 'c.node_key')
      .select(['r.id', 'r.finished_at'])
      .distinct()
      .where('r.change_kind', '=', 'edit')
      .where('r.closed_at', 'is', null)
      .where('r.id', '<>', changeId)
      .where('mine.run_id', '=', changeId)
      .where('mine.action', 'not in', ['skip', 'unchanged'])
      .execute()
    for (const { id, finished_at } of open)
      await this.#closeUnfinished(String(id), DbDate.fromDb(finished_at) ?? new Date(), changeId)
  }

  /** Whether another change took a page or a file since this one began. */
  async #takenSince(
    id: string,
    { page, path }: { page?: string; path?: string },
  ): Promise<boolean> {
    const since = this.#db.q
      .selectFrom('content_transfer_run as r')
      .innerJoin('content_transfer_run as own', (join) => join.on('own.id', '=', id))
      .select('r.id')
      .where('r.id', '<>', id)
      .whereRef('r.finished_at', '>=', 'own.started_at')
      .limit(1)
    const row =
      page !== undefined
        ? await since
            .innerJoin('content_transfer_change as c', 'c.run_id', 'r.id')
            .where('c.node_key', '=', normaliseUuid(page))
            .where('c.action', 'not in', ['skip', 'unchanged'])
            .executeTakeFirst()
        : path !== undefined
          ? await since
              .innerJoin('change_item as i', 'i.run_id', 'r.id')
              .where('i.path', '=', path)
              .executeTakeFirst()
          : undefined
    return row !== undefined
  }

  /** Records one item of a change. */
  item(changeId: string, input: ChangeItemInput): Promise<void> {
    return this.items(changeId, [input])
  }

  /** The same of several, in order: each text is kept with the item that names it. */
  async items(changeId: string, inputs: readonly ChangeItemInput[]): Promise<void> {
    await this.#closeOthersOn(changeId, inputs)
    const hashOf = (text: string | null) => (text === null ? null : fileHash(text))
    for (const some of inChunks(inputs))
      await namingTexts(
        this.#db,
        { texts: some.flatMap((input) => [input.before, input.after]) },
        async (tx) => {
          await tx.q
            .insertInto('change_item')
            .values(
              some.map((input) => ({
                run_id: changeId,
                path: input.path,
                kind: input.kind,
                class: input.class,
                before_hash: input.beforeLost ?? hashOf(input.before),
                after_hash: hashOf(input.after),
              })),
            )
            .execute()
          for (const input of some) await this.#listed(tx, changeId, input)
        },
      )
  }

  /** Names files of a bundle that stayed as they were changed while it was imported (story 1284). */
  async stayed(changeId: string, paths: readonly string[]): Promise<void> {
    const at = paths.map((path) => `${LEFT_OUT_PREFIX}${path}`)
    await this.withoutItems(changeId, at)
    await this.items(
      changeId,
      at.map((path) => ({ path, kind: 'page', class: 'none', before: null, after: STAYED })),
    )
  }

  /** Takes back what a change says of these, which it turned out not to hold (story 1322). */
  async withoutItems(changeId: string, paths: readonly string[]): Promise<void> {
    for (const some of inChunks(paths))
      await this.#db.q
        .deleteFrom('change_item')
        .where('run_id', '=', changeId)
        .where('path', 'in', some)
        .execute()
  }

  /** Story 493: a file a change wrote is what the site's list holds, and the change names that list. */
  async #listed(tx: Db, changeId: string, input: ChangeItemInput): Promise<void> {
    if (!isListedSiteFile(input.path, input.after)) return
    const files = new SiteFileRepository(tx)
    await files.set([[input.path, input.after]])
    await files.stamp(changeId)
  }

  /** An item already recorded, as it now is after; what it was before stays. */
  #nowAfter(
    itemId: unknown,
    after: string | null,
    more: { kind?: string; class?: string } = {},
    also: (tx: Db) => Promise<void> = async () => {},
  ): Promise<void> {
    return namingTexts(this.#db, { texts: [after] }, async (tx) => {
      await tx.q
        .updateTable('change_item')
        .set({ after_hash: after === null ? null : fileHash(after), ...more })
        .where('id', '=', Number(itemId))
        .execute()
      await also(tx)
    })
  }

  /**
   * A person's direct edit of a file (story 381): it joins their open edit, unless
   * ten minutes have passed since its last, when that one closes and another
   * opens. An item already there keeps its first "before" and takes the new "after".
   */
  async recordEdit(madeBy: string, input: ChangeItemInput, now = new Date()): Promise<string> {
    const id = await this.#openEdit(madeBy, now, { path: input.path })
    const found = await this.#db.q
      .selectFrom('change_item')
      .select(['id', 'kind'])
      .where('run_id', '=', id)
      .where('path', '=', input.path)
      .execute()
    if (found[0])
      await this.#nowAfter(
        found[0].id,
        input.after,
        { ...(found[0].kind === LEVELLED ? {} : { kind: input.kind }), class: input.class },
        (tx) => this.#listed(tx, id, input),
      )
    else await this.item(id, input)
    await this.#touch(id, now)
    return id
  }

  /**
   * Story 864: one file's edit as a change of its own, finished when made. The person's own open
   * edit is closed with the others' that hold the file.
   */
  async recordAlone(madeBy: string, input: ChangeItemInput, now = new Date()): Promise<string> {
    const id = await this.begin({ kind: 'edit', name: null, madeBy })
    await this.item(id, input)
    await this.#close(id, now)
    return id
  }

  /**
   * A page a person saved straight in Main (story 388): in their open change, as it
   * stood before their first save there and as it is now.
   */
  async pageSavedBy(
    madeBy: string,
    page: { key: string; kind: string },
    stood: PageMarkers,
    now = new Date(),
  ) {
    const id = await this.#openEdit(madeBy, now, { page: page.key })
    await this.#recordPage(id, page, stood)
    await this.#touch(id, now)
  }

  /**
   * A page a person moved, restored or unpublished straight in Main (story 411): in
   * their open change, with where it stood before their first such change and now.
   */
  async placed(
    madeBy: string,
    page: { key: string; kind: string },
    before: PagePlace,
    after: PagePlace,
    stood: PageMarkers,
    /** The languages this took it down in. */
    down: readonly string[] = [],
    now = new Date(),
  ): Promise<boolean> {
    const id = await this.#openEdit(madeBy, now, { page: page.key })
    if (!(await this.#recordPage(id, page, stood))) return false
    const path = `${PLACE_PREFIX}${normaliseUuid(page.key)}`
    const held = await this.#db.q
      .selectFrom('change_item')
      .select('after_hash')
      .where('run_id', '=', id)
      .where('path', '=', path)
      .executeTakeFirst()
    const text = held && (await textsOf(this.#db, [held.after_hash])).get(String(held.after_hash))
    const earlier = text ? (JSON.parse(text) as PagePlace).down : []
    await this.#keepItem(id, path, before, {
      ...after,
      ...(earlier ? { down: [...new Set([...earlier, ...down])] } : {}),
    })
    await this.#touch(id, now)
    return true
  }

  /** The newest version Main has of each of these items, or had at a time, by key. */
  async newestVersions(keys: Iterable<string>, at?: Date | null): Promise<Map<string, number>> {
    const out = new Map<string, number>()
    for (const some of inChunks(new Set([...keys].map(normaliseUuid)))) {
      const rows = await this.#db.q
        .selectFrom('node as n')
        .innerJoin('content_version as v', 'v.node_id', 'n.id')
        .select(['n.unique_id', (eb) => eb.fn.max('v.id').as('head')])
        .where('n.unique_id', 'in', some)
        .where('n.workspace_id', 'is', null)
        .where('v.workspace_id', 'is', null)
        .$if(at != null, (qb) => qb.where('v.version_date', '<=', DbDate.toDb(at as Date)))
        .groupBy('n.unique_id')
        .execute()
      for (const row of rows) out.set(normaliseUuid(String(row.unique_id)), Number(row.head))
    }
    return out
  }

  /**
   * Story 1015: items a person made at once straight in Main, as a copy with what is below it is,
   * or took out of the recycle bin together: in their open change, each as it is now.
   */
  async broughtBy(
    madeBy: string,
    items: ReadonlyArray<{ key: string; kind: string }>,
    action: 'create' | 'unrecycle',
    now = new Date(),
  ): Promise<void> {
    const id = await this.#openEdit(madeBy, now, { page: items[0]?.key })
    for (const some of inChunks(items)) {
      const heads = await this.newestVersions(some.map(({ key }) => key))
      await this.#keptNoMore(id, some)
      await this.#db.q
        .insertInto('content_transfer_change')
        .values(
          some.map(({ key, kind }) => {
            const head = heads.get(normaliseUuid(key)) ?? null
            return {
              run_id: id,
              node_key: normaliseUuid(key),
              kind,
              action,
              before_event_id: action === 'create' ? null : head,
              before_published_event_id: null,
              event_id: head,
            }
          }),
        )
        .execute()
    }
    await this.closeEditsHolding(id)
    await this.#touch(id, now)
  }

  /** Story 1015: that an item came out of the recycle bin, to where it is now, and with what. */
  async cameOut(
    madeBy: string,
    key: string,
    along: readonly string[],
    after: PagePlace,
    binnedFrom?: string | null,
    now = new Date(),
  ): Promise<void> {
    const id = await this.#openEdit(madeBy, now)
    const before = {
      parentKey: null,
      published: after.published,
      trashed: true,
      along: [...along],
      binnedFrom,
    }
    await this.#keepItem(id, `${PLACE_PREFIX}${normaliseUuid(key)}`, before, after)
    await this.#touch(id, now)
  }

  /**
   * Story 460: who may see a page, set, changed or removed by a person straight in Main:
   * in their open change with the page, its rule before their first such change and now.
   */
  async accessOf(
    madeBy: string,
    page: { key: string; kind: string },
    before: unknown,
    after: unknown,
    stood: PageMarkers,
    now = new Date(),
  ): Promise<boolean> {
    const id = await this.#openEdit(madeBy, now, { page: page.key })
    if (!(await this.#recordPage(id, page, stood))) return false
    await this.#keepItem(id, `${ACCESS_PREFIX}${normaliseUuid(page.key)}`, before, after)
    await this.#touch(id, now)
    return true
  }

  /**
   * Story 425: a page a person made or moved straight in Main, with its parent's children
   * in order then, so it takes the same place where the change is taken.
   */
  async amongSiblings(
    madeBy: string,
    parentKey: string | null,
    keys: readonly string[],
    now = new Date(),
  ): Promise<void> {
    const id = await this.#openEdit(madeBy, now)
    await this.#keepItem(id, siblingsPath(parentKey), null, keys)
    await this.#touch(id, now)
  }

  /** A parent's children a person reordered straight in Main (story 411), before and now. */
  async ordered(
    madeBy: string,
    parentKey: string | null,
    before: readonly string[],
    after: readonly string[],
    now = new Date(),
  ): Promise<void> {
    const id = await this.#openEdit(madeBy, now)
    await this.#keepItem(id, orderPath(parentKey), before, after)
    await this.#touch(id, now)
  }

  /**
   * A page a person deleted straight in Main, to the recycle bin or for good (story
   * 411): in their open change as a removal, keeping the page as it stood, and what was below
   * one deleted for good. One the same change made went nowhere it was: undone, it stays in the
   * bin (story 1018).
   */
  async removedBy(
    madeBy: string,
    page: { key: string; kind: string },
    was: object,
    {
      stood,
      below,
      binned,
    }: { stood?: PageMarkers; below?: KeptBelow; binned?: readonly BinnedWith[] } = {},
    now = new Date(),
  ): Promise<void> {
    const id = await this.#openEdit(madeBy, now, { page: page.key })
    const nodeKey = normaliseUuid(page.key)
    const recorded = await this.#db.q
      .selectFrom('content_transfer_change')
      .select(['id', 'action'])
      .where('run_id', '=', id)
      .where('node_key', '=', nodeKey)
      .execute()
    if (stood && !below && recorded[0]?.action === 'create') {
      const keys = [nodeKey, ...(binned ?? []).map((each) => each.key)]
      if (await this.#madeAll(id, keys)) {
        await this.#touch(id, now)
        return
      }
    }
    // Story 959: what else was below keeps it, as the only way back for that.
    if (
      below &&
      recorded[0]?.action === 'create' &&
      (await this.#madeAll(id, [nodeKey, ...below.items.map((each) => normaliseUuid(each.key))]))
    ) {
      was = { ...was, madeHere: true }
      below = {
        ...below,
        items: below.items.map((each) => ({ ...each, was: { ...each.was, madeHere: true } })),
      }
    }
    // Gone for good, it cannot be read back: one the change already holds keeps its row.
    if (recorded.length === 0 && !(stood && (await this.#recordPage(id, page, stood))))
      await this.#db.q
        .insertInto('content_transfer_change')
        .values({
          run_id: id,
          node_key: nodeKey,
          kind: page.kind,
          action: 'recycle',
          before_event_id: null,
          before_published_event_id: null,
          event_id: null,
        })
        .execute()
    await this.#db.q
      .updateTable('content_transfer_change')
      .set({ action: 'recycle', event_id: null })
      .where('run_id', '=', id)
      .where('node_key', '=', nodeKey)
      .execute()
    const path = `pages/${nodeKey}`
    const found = await this.#db.q
      .selectFrom('change_item')
      .select('id')
      .where('run_id', '=', id)
      .where('path', '=', path)
      .execute()
    if (!found[0])
      await this.item(id, {
        path,
        kind: 'page',
        class: 'none',
        before: JSON.stringify(was),
        after: null,
      })
    if (below) await this.keptWith(id, nodeKey, below)
    if (binned) await this.binnedWith(id, binned)
    await this.#touch(id, now)
  }

  /** Whether a change made each of these, which it then keeps no version of. */
  async #madeAll(id: string, keys: readonly string[]): Promise<boolean> {
    for (const step of ['ask', 'write'] as const)
      for (const some of inChunks(keys)) {
        if (step === 'write') {
          await this.#db.q
            .updateTable('content_transfer_change')
            .set({ event_id: null })
            .where('run_id', '=', id)
            .where('node_key', 'in', some)
            .execute()
          continue
        }
        const made = await this.#db.q
          .selectFrom('content_transfer_change')
          .select('id')
          .where('run_id', '=', id)
          .where('node_key', 'in', some)
          .where('action', '=', 'create')
          .execute()
        if (made.length < some.length) return false
      }
    return true
  }

  /** Story 931: the change that moved an item to the recycle bin, last, keeping it as it stood. */
  async binnedBy(key: string): Promise<string | undefined> {
    const nodeKey = normaliseUuid(key)
    const row = await this.#db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .innerJoin('change_item as i', (join) =>
        join.onRef('i.run_id', '=', 'r.id').on('i.path', '=', `pages/${nodeKey}`),
      )
      .select(['r.id', 'c.id as row'])
      .where('c.node_key', '=', nodeKey)
      .where('c.action', '=', 'recycle')
      .where('r.status', '=', 'applied')
      .orderBy('r.started_at', 'desc')
      .orderBy('c.id', 'desc')
      .limit(1)
      .executeTakeFirst()
    if (!row) return undefined
    // Taken out of the bin since, it was put back there by hand, which for media is in no change.
    const since = await this.#db.q
      .selectFrom('content_transfer_change')
      .select('id')
      .where('node_key', '=', nodeKey)
      .where('action', '=', 'unrecycle')
      .where('id', '>', Number(row.row))
      .limit(1)
      .executeTakeFirst()
    return since ? undefined : String(row.id)
  }

  /**
   * Story 931: what was below an item the change deleted, kept with it. What the change did to one
   * of them itself is kept no longer: its versions are gone.
   */
  async keptWith(
    changeId: string,
    top: string,
    below: KeptBelow,
    /** What the one at the top served, and its text where that is newer, where it goes too. */
    stood: Partial<Pick<RemovedTop, 'live' | 'values' | 'variants' | 'versions'>> = {},
  ): Promise<void> {
    await this.#keptNoMore(changeId, below.items)
    await this.items(changeId, belowItems(below))
    const path = `pages/${normaliseUuid(top)}`
    const item = (await this.#items({ runId: changeId, path }))[0]
    if (!item?.before) return
    const was = JSON.parse(item.before) as RemovedTop
    const inBin = [...new Set([...(was.inBin ?? []), ...below.inBin])]
    const before = JSON.stringify({ ...was, ...stood, ...keptAbove({ inBin }) })
    await namingTexts(this.#db, { texts: [before] }, async (tx) => {
      await tx.q
        .updateTable('change_item')
        .set({ before_hash: fileHash(before) })
        .where('id', '=', item.id)
        .execute()
    })
  }

  /** Story 934: what a change moved to the recycle bin below another, as each stood. */
  async binnedWith(changeId: string, items: readonly BinnedWith[]): Promise<void> {
    await this.#keptNoMore(changeId, items)
    await this.items(changeId, binnedItems(items))
  }

  /** Takes what a change says of these items itself away. */
  async #keptNoMore(changeId: string, items: ReadonlyArray<{ key: string }>): Promise<void> {
    for (const some of inChunks(items)) {
      const rows = await this.#db.q
        .selectFrom('content_transfer_change')
        .select('id')
        .where('run_id', '=', changeId)
        .where(
          'node_key',
          'in',
          some.map(({ key }) => key),
        )
        .execute()
      if (rows.length > 0) {
        const ids = rows.map((row) => Number(row.id))
        await this.#db.q
          .deleteFrom('change_published_before')
          .where('change_id', 'in', ids)
          .execute()
        await this.#db.q.deleteFrom('content_transfer_change').where('id', 'in', ids).execute()
      }
      const paths = some.map(({ key }) => `pages/${key}`)
      await this.#db.q
        .deleteFrom('change_item')
        .where('run_id', '=', changeId)
        .where('path', 'in', paths)
        .execute()
    }
  }

  /** Story 931: an item a change removed, as it kept it. */
  async topKept(changeId: string, key: string): Promise<RemovedTop | undefined> {
    const path = `pages/${normaliseUuid(key)}`
    const text = (await this.#items({ runId: changeId, path }))[0]?.before
    return text ? (JSON.parse(text) as RemovedTop) : undefined
  }

  /**
   * Story 413: a person's newest change that holds a page, made by their own edits or by
   * the merge of a workspace, closed if it was still open.
   */
  async closeHolding(
    madeBy: string,
    pageKey: string,
    now = new Date(),
  ): Promise<
    | { id: string; key: string; name: string | null; merged: boolean; closedNow: boolean }
    | undefined
  > {
    const row = await this.#db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .select(['r.id', 'r.change_kind', 'r.closed_at'])
      .where('c.node_key', '=', normaliseUuid(pageKey))
      .where('r.made_by', '=', normaliseUuid(madeBy))
      .where('r.change_kind', 'in', ['edit', 'merge'])
      .orderBy('r.started_at', 'desc')
      .executeTakeFirst()
    if (!row) return undefined
    const id = String(row.id)
    const merged = row.change_kind === 'merge'
    if (!merged && row.closed_at === null) {
      const closed = await this.#close(id, now)
      return { id, ...closed, merged, closedNow: true }
    }
    const run = await this.byId(id)
    return run ? { id, key: run.key, name: run.name, merged, closedNow: false } : undefined
  }

  /**
   * Story 593: what an approval did to a page, as a change of its own, made by the editor
   * and applied by the approver: the page as the approval left it, from where the editor's
   * change left it; and a take-down's place. Finished when made.
   */
  async approvalOf(
    approval: {
      editor: string
      approver: string | null
      page: { key: string; kind: string; name: string | null }
      place?: { before: PagePlace; after: PagePlace }
      stood: PageMarkers
    },
    now = new Date(),
  ): Promise<{ id: string; key: string; name: string | null } | undefined> {
    const { page } = approval
    const id = await this.begin({
      kind: 'approval',
      name: `Approved "${page.name ?? page.key}"`,
      madeBy: approval.editor,
      appliedBy: approval.approver,
    })
    if (!(await this.#recordPage(id, page, approval.stood))) return undefined
    const key = normaliseUuid(page.key)
    if (approval.place)
      await this.#keepItem(id, `${PLACE_PREFIX}${key}`, approval.place.before, approval.place.after)
    return { id, ...(await this.#close(id, now)) }
  }

  /** Names an author's open change. */
  async nameOpen(madeBy: string, name: string): Promise<void> {
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ name })
      .where('change_kind', '=', 'edit')
      .where('made_by', '=', madeBy)
      .where('closed_at', 'is', null)
      .execute()
  }

  /** Closes a person's open change (story 411): finished, to be passed on. */
  async closeOpen(
    madeBy: string,
    now = new Date(),
  ): Promise<{ key: string; name: string | null } | undefined> {
    const open = await this.#db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('change_kind', '=', 'edit')
      .where('made_by', '=', madeBy)
      .where('closed_at', 'is', null)
      .orderBy('started_at', 'desc')
      .executeTakeFirst()
    return open ? this.#close(String(open.id), now) : undefined
  }

  /**
   * Story 604: the pages whose rule a change recorded, with the rule before the first of
   * them: changes since a time, or a change and those after it.
   */
  async rulesRecorded(
    since: { at: Date } | { change: string },
  ): Promise<Map<string, string | null>> {
    const from =
      'at' in since ? since.at : ((await this.byId(since.change))?.startedAt ?? new Date(0))
    const rows = await this.#db.q
      .selectFrom('change_item as i')
      .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
      .select('i.run_id')
      .where('i.path', 'like', `${ACCESS_PREFIX}%`)
      .where((eb) =>
        eb.or([
          eb('r.started_at', '>=', DbDate.toDb(from) as never),
          eb('r.finished_at', '>=', DbDate.toDb(from) as never),
        ]),
      )
      .orderBy('r.started_at')
      .orderBy('i.id')
      .execute()
    const out = new Map<string, string | null>()
    for (const run of new Set(rows.map((row) => String(row.run_id))))
      for (const item of await this.itemsOf(run, { pages: true })) {
        if (!item.path.startsWith(ACCESS_PREFIX)) continue
        const key = normaliseUuid(item.path.slice(ACCESS_PREFIX.length))
        if (!out.has(key)) out.set(key, item.before)
      }
    return out
  }

  /**
   * A file as each change begun after `id` was done found and left it, the first of them first. One
   * made outside the back office is left out: it may have been so before `id`, and noticed after.
   */
  async fileSince(path: string, id: string): Promise<Array<Pick<ChangeItem, 'before' | 'after'>>> {
    const run = await this.byId(id)
    const from = run?.finishedAt ?? run?.startedAt
    if (!from) return []
    const rows = await this.#db.q
      .selectFrom('change_item as i')
      .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
      .select('i.run_id')
      .where('i.path', '=', path)
      .where('i.run_id', '!=', id)
      .where('r.change_kind', '!=', 'outside')
      .where('r.started_at', '>=', DbDate.toDb(from) as never)
      .orderBy('r.started_at')
      .orderBy('i.id')
      .execute()
    const out: Array<Pick<ChangeItem, 'before' | 'after'>> = []
    for (const run of new Set(rows.map((row) => String(row.run_id))))
      out.push(...(await this.itemsOf(run)).filter((item) => item.path === path))
    return out
  }

  /**
   * Story 850: every item at a path beginning `prefix`, as it was before and after, by what `to`
   * makes of it: what a change is undone to, and carries, follows a name that has since changed.
   */
  async reword(prefix: string, to: (text: string) => string): Promise<void> {
    const all = await this.#db.q
      .selectFrom('change_item')
      .select(['id', 'before_hash', 'after_hash'])
      .where('path', 'like', `${prefix}%`)
      .orderBy('id')
      .execute()
    // Some at a time: a change may keep thousands of pages.
    for (const rows of inChunks(all)) await this.#reword(rows, to)
  }

  async #reword(
    rows: ReadonlyArray<{ id: number; before_hash: string | null; after_hash: string | null }>,
    to: (text: string) => string,
  ): Promise<void> {
    const next = new Map<string, string>()
    for (const [hash, text] of await textsOf(
      this.#db,
      rows.flatMap((row) => [row.before_hash, row.after_hash]),
    )) {
      const after = to(text)
      if (after !== text) next.set(hash, after)
    }
    if (next.size === 0) return
    const now = (hash: string | null) => {
      const text = hash === null ? undefined : next.get(hash)
      return text === undefined ? hash : fileHash(text)
    }
    await namingTexts(this.#db, { texts: next.values() }, async (tx) => {
      for (const row of rows)
        if (now(row.before_hash) !== row.before_hash || now(row.after_hash) !== row.after_hash)
          await tx.q
            .updateTable('change_item')
            .set({ before_hash: now(row.before_hash), after_hash: now(row.after_hash) })
            .where('id', '=', Number(row.id))
            .execute()
    })
  }

  /** An item that keeps its first "before" and takes the latest "after". */
  async #keepItem(id: string, path: string, before: unknown, after: unknown) {
    const found = await this.#db.q
      .selectFrom('change_item')
      .select('id')
      .where('run_id', '=', id)
      .where('path', '=', path)
      .execute()
    if (found[0]) await this.#nowAfter(found[0].id, JSON.stringify(after))
    else
      await this.item(id, {
        path,
        kind: 'page',
        class: 'none',
        before: JSON.stringify(before),
        after: JSON.stringify(after),
      })
  }

  /**
   * A page a person published straight in Main (story 388): in their open change as
   * it is now, and the change closed, so it is finished and can be passed on. Their
   * next edit starts another.
   */
  async publishedBy(
    madeBy: string,
    page: { key: string; kind: string },
    stood: PageMarkers,
    now = new Date(),
  ): Promise<{ key: string; name: string | null } | undefined> {
    const id = await this.#openEdit(madeBy, now, { page: page.key })
    if (!(await this.#recordPage(id, page, stood))) return undefined
    return this.#close(id, now)
  }

  async #close(id: string, now: Date): Promise<{ key: string; name: string | null }> {
    await this.#touch(id, now)
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ closed_at: DbDate.toDb(now) })
      .where('id', '=', id)
      .execute()
    const run = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['change_key', 'name'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
    return { key: String(run.change_key ?? id), name: (run.name as string | null) ?? null }
  }

  /**
   * A page in a change: its event now, and, the first time, the event it stood at
   * before, read before the write, and what each language served then (story 594).
   */
  async #recordPage(
    id: string,
    page: { key: string; kind: string },
    stood: PageMarkers,
  ): Promise<boolean> {
    const nodeKey = normaliseUuid(page.key)
    const node = await this.#db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', nodeKey)
      .where('workspace_id', 'is', null)
      .executeTakeFirst()
    if (!node) return false
    const versions = await this.#db.q
      .selectFrom('content_version')
      .select('id')
      .where('node_id', '=', Number(node.id))
      .where('workspace_id', 'is', null)
      .orderBy('id', 'desc')
      .limit(1)
      .execute()
    const head = versions[0] ? Number(versions[0].id) : null
    const recorded = await this.#db.q
      .selectFrom('content_transfer_change')
      .select('id')
      .where('run_id', '=', id)
      .where('node_key', '=', nodeKey)
      .execute()
    if (recorded[0]) {
      await this.#db.q
        .updateTable('content_transfer_change')
        .set({ event_id: head })
        .where('id', '=', Number(recorded[0].id))
        .execute()
      return true
    }
    const before = stood.head ?? null
    const row = await this.#db.q
      .insertInto('content_transfer_change')
      .values({
        run_id: id,
        node_key: nodeKey,
        kind: page.kind,
        action: before === null ? 'create' : 'update',
        before_event_id: before,
        before_published_event_id: stood.published ?? null,
        event_id: head,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    await keepServed(
      this.#db,
      stood.served.map((served) => ({ changeId: Number(row.id), served })),
    )
    await this.closeEditsHolding(id)
    return true
  }

  async #touch(id: string, now: Date) {
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ finished_at: DbDate.toDb(now) })
      .where('id', '=', id)
      .execute()
  }

  /**
   * A person's open direct-edit change, closing it and opening another past the window or, for a
   * page or a file another change took since, at once (stories 956 and 1018).
   */
  async #openEdit(
    madeBy: string,
    now: Date,
    takes: { page?: string; path?: string } = {},
  ): Promise<string> {
    const open = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'finished_at'])
      .where('change_kind', '=', 'edit')
      .where('made_by', '=', madeBy)
      .where('closed_at', 'is', null)
      .orderBy('started_at', 'desc')
      .execute()
    let id = open[0] ? String(open[0].id) : undefined
    const last = open[0] ? DbDate.fromDb(open[0].finished_at) : null
    const over =
      last &&
      (now.getTime() - last.getTime() > EDIT_WINDOW_MS ||
        (id !== undefined && (await this.#takenSince(id, takes))))
    if (id && last && over) {
      await this.#closeUnfinished(id, last)
      id = undefined
    }
    return id ?? (await this.begin({ kind: 'edit', name: null, madeBy }))
  }

  #view(row: Record<string, unknown>, items: number, pages: number): Change {
    return {
      id: String(row.id),
      kind: (row.change_kind as ChangeSource | null) ?? 'bundle',
      name: (row.name as string | null) ?? (row.bundle_label as string | null) ?? null,
      key: travellingKey({
        id: row.id,
        change_key: row.change_key,
        bundle_id: row.bundle_id,
        direction: row.direction,
      }),
      madeBy: (row.made_by as string | null) ?? null,
      appliedBy: (row.applied_by as string | null) ?? null,
      workspaceKey: (row.workspace_key as string | null) ?? null,
      revertsId: (row.reverts_run_id as string | null) ?? null,
      status: String(row.status),
      startedAt: DbDate.fromDb(row.started_at) ?? new Date(0),
      finishedAt: DbDate.fromDb(row.finished_at) ?? null,
      closedAt: DbDate.fromDb(row.closed_at) ?? null,
      items,
      pages,
      ...(row.approvals
        ? { approvals: JSON.parse(String(row.approvals)) as ChangeApproval[] }
        : {}),
    }
  }

  /** Story 664: records the workflows that approved a change, and who approved it in each. */
  async setApprovals(id: string, approvals: readonly ChangeApproval[]): Promise<void> {
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ approvals: JSON.stringify(approvals) })
      .where('id', '=', id)
      .execute()
  }

  /**
   * Story 671: the workflows a person skipped writing a page in Main, on their newest change
   * holding it, beside any it records already.
   */
  async skippedOn(
    madeBy: string,
    pageKey: string,
    skipped: readonly ChangeApproval[],
  ): Promise<void> {
    const row = await this.#db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .select(['r.id', 'r.approvals'])
      .where('c.node_key', '=', normaliseUuid(pageKey))
      .where('r.made_by', '=', normaliseUuid(madeBy))
      .where('r.change_kind', '=', 'edit')
      .orderBy('r.started_at', 'desc')
      .executeTakeFirst()
    if (!row) return
    const held = row.approvals ? (JSON.parse(String(row.approvals)) as ChangeApproval[]) : []
    const fresh = skipped.filter((s) => !held.some((h) => h.workflow === s.workflow))
    if (fresh.length > 0) await this.setApprovals(String(row.id), [...held, ...fresh])
  }

  async #counts(ids: readonly string[]) {
    const items = new Map<string, number>()
    const pages = new Map<string, number>()
    if (ids.length === 0) return { items, pages }
    for (const row of await this.#db.q
      .selectFrom('change_item')
      .select(['run_id', (eb) => eb.fn.countAll<number>().as('n')])
      .where('run_id', 'in', ids)
      // Story 425: where a page stood among its siblings is not something a change lists.
      .where('path', 'not like', `${SIBLINGS_PREFIX}%`)
      .where('class', 'not in', WENT_BELOW)
      .groupBy('run_id')
      .execute())
      items.set(String(row.run_id), Number(row.n))
    for (const row of await this.#db.q
      .selectFrom('content_transfer_change')
      .select(['run_id', (eb) => eb.fn.countAll<number>().as('n')])
      .where('run_id', 'in', ids)
      .groupBy('run_id')
      .execute())
      pages.set(String(row.run_id), Number(row.n))
    for (const row of await this.#db.q
      .selectFrom('change_item')
      .select(['run_id', (eb) => eb.fn.countAll<number>().as('n')])
      .where('run_id', 'in', ids)
      .where('class', 'in', WENT_BELOW)
      .groupBy('run_id')
      .execute())
      pages.set(String(row.run_id), (pages.get(String(row.run_id)) ?? 0) + Number(row.n))
    return { items, pages }
  }

  /**
   * Story 791: the change each published workspace or release made, by the workspace's key or the
   * change's, and how many pages, items and files it holds.
   */
  async published(asked: {
    workspaces?: readonly string[]
    changes?: readonly string[]
  }): Promise<Map<string, { id: string; changes: number }>> {
    const out = new Map<string, { id: string; changes: number }>()
    const find = async (by: 'workspace_key' | 'change_key', keys: readonly string[]) => {
      if (keys.length === 0) return
      const rows = await this.#db.q
        .selectFrom('content_transfer_run')
        .select(['id', 'workspace_key', 'change_key'])
        .where(by, 'in', [...keys])
        .where('change_kind', '=', 'merge')
        .orderBy('started_at')
        .execute()
      for (const row of rows)
        out.set(normaliseUuid(String(row[by])), { id: String(row.id), changes: 0 })
    }
    await find('workspace_key', asked.workspaces ?? [])
    await find('change_key', asked.changes ?? [])
    const ids = [...out.values()].map((one) => one.id)
    if (ids.length === 0) return out
    const counted = [
      await this.#db.q
        .selectFrom('content_transfer_change')
        .select(['run_id', (eb) => eb.fn.countAll<number>().as('n')])
        .where('run_id', 'in', ids)
        .groupBy('run_id')
        .execute(),
      await this.#db.q
        .selectFrom('change_item')
        .select(['run_id', (eb) => eb.fn.countAll<number>().as('n')])
        .where('run_id', 'in', ids)
        .where('kind', '!=', 'page')
        .groupBy('run_id')
        .execute(),
    ]
    for (const row of counted.flat())
      for (const one of out.values())
        if (one.id === String(row.run_id)) one.changes += Number(row.n)
    return out
  }

  /** The site's changes, newest first. */
  async list(skip = 0, take = 50): Promise<{ total: number; items: Change[] }> {
    const total = Number(
      (
        await this.#db.q
          .selectFrom('content_transfer_run')
          .select((eb) => eb.fn.countAll<number>().as('n'))
          .where((eb) =>
            eb.or([
              eb('change_kind', 'is', null),
              eb('change_kind', 'not in', [...PEOPLE_RUN_KINDS]),
            ]),
          )
          .execute()
      )[0]?.n ?? 0,
    )
    const rows = await this.#db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where((eb) =>
        eb.or([eb('change_kind', 'is', null), eb('change_kind', 'not in', [...PEOPLE_RUN_KINDS])]),
      )
      .orderBy('started_at', 'desc')
      .orderBy('id')
      .limit(take)
      .offset(skip)
      .execute()
    const counts = await this.#counts(rows.map((r) => String(r.id)))
    return {
      total,
      items: rows.map((r) =>
        this.#view(r, counts.items.get(String(r.id)) ?? 0, counts.pages.get(String(r.id)) ?? 0),
      ),
    }
  }

  async byId(id: string): Promise<Change | undefined> {
    const rows = await this.#db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where('id', '=', id)
      .where((eb) =>
        eb.or([eb('change_kind', 'is', null), eb('change_kind', 'not in', [...PEOPLE_RUN_KINDS])]),
      )
      .execute()
    if (!rows[0]) return undefined
    const counts = await this.#counts([id])
    return this.#view(rows[0], counts.items.get(id) ?? 0, counts.pages.get(id) ?? 0)
  }

  /**
   * The changes added to since this one was last added to, oldest first (story 406);
   * undefined where the site holds no such change. One applied from another site is
   * known by the key it travelled with too.
   */
  async addedToSince(id: string): Promise<Change[] | undefined> {
    const wanted = normaliseUuid(id)
    const applied = await this.#db.q
      .selectFrom('applied_change')
      .select('run_id')
      .where('change_key', '=', wanted)
      .execute()
    const base = (
      await this.#db.q
        .selectFrom('content_transfer_run')
        .select(['id', 'started_at', 'finished_at'])
        .where('id', 'in', [wanted, ...applied.map((a) => String(a.run_id))])
        .execute()
    )[0]
    if (!base) return undefined
    const rows = await this.#db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where('id', '<>', String(base.id))
      .where((eb) =>
        eb.or([eb('change_kind', 'is', null), eb('change_kind', 'not in', [...PEOPLE_RUN_KINDS])]),
      )
      .where(
        (eb) => eb.fn.coalesce('finished_at', 'started_at'),
        '>=',
        base.finished_at ?? base.started_at,
      )
      .orderBy((eb) => eb.fn.coalesce('finished_at', 'started_at'))
      .orderBy('id')
      .execute()
    const counts = await this.#counts(rows.map((r) => String(r.id)))
    return rows.map((r) =>
      this.#view(r, counts.items.get(String(r.id)) ?? 0, counts.pages.get(String(r.id)) ?? 0),
    )
  }

  /**
   * Story 955: what a change, and then each that ended since it did, says at paths beginning so,
   * in the order they were made.
   */
  async itemsSince(changeId: string, prefixes: readonly string[]): Promise<ChangeItem[]> {
    const run = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['started_at', 'finished_at'])
      .where('id', '=', changeId)
      .executeTakeFirst()
    if (!run) return []
    const from = (run.finished_at ?? run.started_at) as never
    const rows = await this.#rows()
      .where((eb) => eb.or(prefixes.map((prefix) => eb('i.path', 'like', `${prefix}%`))))
      .where((eb) => eb.or([eb('r.id', '=', changeId), eb('r.finished_at', '>=', from)]))
      .orderBy((eb) => eb.case().when('r.id', '=', changeId).then(0).else(1).end())
      .orderBy('r.finished_at')
      .orderBy('i.id')
      .execute()
    return this.#withTexts(rows)
  }

  async #items(where: { runId?: string; path?: string }): Promise<ChangeItem[]> {
    let query = this.#rows().orderBy('r.started_at').orderBy('i.id')
    if (where.runId) query = query.where('i.run_id', '=', where.runId)
    if (where.path) query = query.where('i.path', '=', where.path)
    return this.#withTexts(await query.execute())
  }

  #rows() {
    return this.#db.q
      .selectFrom('change_item as i')
      .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
      .select(['i.id', 'i.run_id', 'i.path', 'i.kind', 'i.class', 'i.before_hash', 'i.after_hash'])
  }

  async #withTexts(
    rows: ReadonlyArray<
      Record<'id' | 'run_id' | 'path' | 'kind' | 'class', unknown> &
        Record<'before_hash' | 'after_hash', string | null>
    >,
  ): Promise<ChangeItem[]> {
    const texts = await textsOf(
      this.#db,
      rows.flatMap((r) => [r.before_hash, r.after_hash]),
    )
    return rows.map((r) =>
      withTexts(
        {
          id: Number(r.id),
          changeId: String(r.run_id),
          path: String(r.path),
          kind: String(r.kind),
          class: String(r.class),
        },
        { before: r.before_hash, after: r.after_hash },
        texts,
        () => lostIn(String(r.path)),
      ),
    )
  }

  /** The files a change touched, with each text before and after. */
  /**
   * A change's files. A page it deleted is kept among its items as it stood
   * (story 383), for taking the change to another site: only with `pages`.
   */
  async itemsOf(changeId: string, options: { pages?: boolean } = {}): Promise<ChangeItem[]> {
    const items = await this.#items({ runId: changeId })
    return options.pages ? items : items.filter((i) => i.kind !== 'page')
  }

  /** A file's versions: each change that touched it, oldest first. Nobody numbers anything. */
  versions(path: string): Promise<ChangeItem[]> {
    return this.#items({ path })
  }

  /**
   * Story 1082: the changes another needs, as another site may have them: one that imports a
   * bundle again needs only that the bundle was imported, which a site may have done by itself.
   */
  async asNeeded(keys: readonly string[]): Promise<string[]> {
    const bundles = new Map<string, string>()
    for (const some of inChunks(new Set(keys.map(normaliseUuid))))
      for (const row of await this.#db.q
        .selectFrom('content_transfer_run')
        .select(['change_key', 'bundle_id'])
        .where('change_key', 'in', some)
        .where('direction', '=', 'import')
        .where('change_kind', 'in', ['bundle', 'replace'])
        .execute())
        bundles.set(String(row.change_key), String(row.bundle_id))
    return keys.map((key) => bundles.get(normaliseUuid(key)) ?? key)
  }

  /** Each file's change before the one named, by its key, read for all the files at once. */
  async changeBefore(paths: readonly string[], changeId: string): Promise<Map<string, string>> {
    const earlier = new Map<string, string>()
    for (const some of inChunks(new Set(paths))) {
      const rows = await this.#db.q
        .selectFrom('change_item as i')
        .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
        .select(['i.run_id', 'i.path'])
        .where('i.path', 'in', some)
        .orderBy('r.started_at')
        .orderBy('i.id')
        .execute()
      for (const [path, versions] of grouped(rows, (row) => String(row.path))) {
        const at = versions.findIndex((v) => String(v.run_id) === changeId)
        if (at > 0) earlier.set(path, String(versions[at - 1]?.run_id))
      }
    }
    const keys = new Map<string, string>()
    for (const some of inChunks(new Set(earlier.values())))
      for (const row of await this.#db.q
        .selectFrom('content_transfer_run')
        .select(['id', 'change_key', 'bundle_id', 'direction'])
        .where('id', 'in', some)
        .where((eb) =>
          eb.or([
            eb('change_kind', 'is', null),
            eb('change_kind', 'not in', [...PEOPLE_RUN_KINDS]),
          ]),
        )
        .execute())
        keys.set(String(row.id), travellingKey(row))
    return new Map(
      [...earlier].flatMap(([path, run]) => {
        const key = keys.get(run)
        return key ? [[path, key] as const] : []
      }),
    )
  }

  /**
   * Story 895: the newest other change, still applied, that left a file as `text`; for one an
   * earlier release kept open while others changed the same file.
   */
  async lastLeaving(path: string, text: string | null, changeId: string): Promise<string | null> {
    const row = await this.#db.q
      .selectFrom('change_item as i')
      .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
      .select('i.run_id')
      .where('i.path', '=', path)
      .where('i.after_hash', text === null ? 'is' : '=', text === null ? null : fileHash(text))
      .where('r.id', '<>', changeId)
      .where('r.status', '=', 'applied')
      .orderBy('r.finished_at', 'desc')
      .limit(1)
      .executeTakeFirst()
    return row ? String(row.run_id) : null
  }

  /**
   * The paths a change touched that a later change, still applied, touched again.
   * A later change since undone no longer stands in the way, and neither does
   * what undid it, where that put the path back as the later change found it.
   */
  async laterTouching(
    changeId: string,
    same: (path: string, one: string | null, other: string | null) => boolean = (_, a, b) =>
      a === b,
  ): Promise<Array<{ path: string; changeId: string }>> {
    const change = await this.byId(changeId)
    if (!change) return []
    const own = (await this.itemsOf(changeId)).map((i) => i.path)
    if (own.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('change_item as i')
      .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
      .leftJoin('content_transfer_run as t', 't.id', 'r.reverts_run_id')
      .select(['i.path', 'i.run_id', 'r.change_kind', 't.started_at as reverted_started_at'])
      .where('i.path', 'in', own)
      .where('r.id', '<>', changeId)
      .where('r.status', '=', 'applied')
      .where('r.started_at', '>', DbDate.toDb(change.startedAt))
      .execute()
    const later = new Set(rows.map((r) => normaliseUuid(String(r.run_id))))
    const settled = new Set<string>()
    for (const [undone, by] of await new ChangeSourceRepository(this.#db).tookBack(later)) {
      const back = new Map((await this.itemsOf(by)).map((i) => [i.path, i.after]))
      for (const { path, before } of await this.itemsOf(undone)) {
        const now = back.get(path)
        if (now === undefined || !same(path, now, before)) continue
        for (const id of [undone, by]) settled.add(`${id} ${path}`)
      }
    }
    return rows
      .filter((r) => {
        if (settled.has(`${normaliseUuid(String(r.run_id))} ${r.path}`)) return false
        if (r.change_kind !== 'revert') return true
        const reverted = DbDate.fromDb(r.reverted_started_at)
        return !reverted || reverted.getTime() <= change.startedAt.getTime()
      })
      .map((r) => ({ path: String(r.path), changeId: String(r.run_id) }))
  }

  /** How many page saves a person made directly between two moments: an edit's pages, counted. */
  async pageEditsBy(userKey: string, from: Date, to: Date): Promise<number> {
    const rows = await this.#db.q
      .selectFrom('content_version as v')
      .innerJoin('user_account as u', 'u.id', 'v.user_id')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('u.key', '=', normaliseUuid(userKey))
      .where('v.workspace_id', 'is', null)
      .where('v.version_date', '>=', DbDate.toDb(from))
      .where('v.version_date', '<=', DbDate.toDb(to))
      .execute()
    return Number(rows[0]?.n ?? 0)
  }

  /** Story 833: who undid a change, and when; null where nothing standing says. */
  async revertOf(id: string): Promise<{ id: string; by: string | null; at: Date } | null> {
    const run = await undoneLastBy(this.#db, id)
    return run ? { id: run.id, by: run.madeBy, at: run.startedAt } : null
  }
}
