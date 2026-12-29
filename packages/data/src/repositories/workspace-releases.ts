/**
 * Releases (story 790): the workspaces that go live together, and when. The rules are the server's
 * (`packages/server/src/releases.ts`); a workspace's own row says the one it is in.
 * docs/workspaces.md, "Releases".
 */
import { normaliseUuid } from '@crombolo/core'
import { currentAuditContext } from '../audit.ts'
import { releasesChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { rowLock, sql } from '../query.ts'
import { ApprovalRepository } from './approvals.ts'
import { ContentEventRepository } from './content-events.ts'
import { standIn } from './workspace-go-live.ts'
import { WorkspaceRequestRepository } from './workspace-requests.ts'

export interface ReleaseGoLive {
  at: Date
  /** `failed` is one not published at its time, which waits for a person. */
  state: 'scheduled' | 'failed'
  /** The key of whoever set the time, whose rights it is published on. */
  by: string
  setAt: Date
  /** Of this time: a new time has another. */
  token: string
  /** Why it can't be published, or was not; it names no workspace. */
  reason: string | null
  /** The workspaces `reason` is about, each with what someone who may open it reads. */
  about: ReleaseReason | null
  told: string | null
  trial: 'passed' | 'failed' | null
}

/** A reason about one workspace in a release: `reason` is what follows its name. */
export interface ReleaseReason {
  workspace: string
  reason: string
  /** Another workspace the reason names, to someone who may open that one. */
  other?: { workspace: string; reason: string }
}

export interface WorkspaceRelease {
  id: number
  key: string
  name: string
  state: 'open' | 'published'
  createdBy: string
  createdAt: Date
  publishedBy: string | null
  publishedAt: Date | null
  /** The change its publish made. */
  changeKey: string | null
  goLive?: ReleaseGoLive
  /** Published at a time: the one it was scheduled for, and who set it. */
  wentLive?: { at: Date; by: string }
  /** The workspaces in it, by id, in the order they were added. */
  workspaceIds: number[]
}

export const RELEASE_MADE = 'Crombolo.ReleaseMade'
export const RELEASE_CHANGED = 'Crombolo.ReleaseChanged'
export const RELEASE_SCHEDULED = 'Crombolo.ReleaseScheduled'
export const RELEASE_UNSCHEDULED = 'Crombolo.ReleaseUnscheduled'
export const RELEASE_CANNOT_PUBLISH = 'Crombolo.ReleaseCannotPublish'
export const RELEASE_PUBLISHED = 'Crombolo.ReleasePublished'
export const RELEASE_NOT_PUBLISHED = 'Crombolo.ReleaseNotPublished'

const EVENT_KINDS = {
  [RELEASE_MADE]: 'release-made',
  [RELEASE_CHANGED]: 'release-changed',
  [RELEASE_SCHEDULED]: 'release-scheduled',
  [RELEASE_UNSCHEDULED]: 'release-unscheduled',
  [RELEASE_CANNOT_PUBLISH]: 'release-cannot-publish',
  [RELEASE_PUBLISHED]: 'release-published',
  [RELEASE_NOT_PUBLISHED]: 'release-not-published',
} as const

export type ReleaseEvent = keyof typeof EVENT_KINDS

/** What two open releases may not share: a name, however it is typed. Pure. */
export const releaseNameKey = (name: string): string => name.trim().toLowerCase()

const NONE = {
  go_live_at: null,
  go_live_state: null,
  go_live_by: null,
  go_live_set_at: null,
  go_live_token: null,
  go_live_reason: null,
  go_live_about: null,
  go_live_told: null,
  go_live_trial: null,
  go_live_checked_at: null,
  go_live_claim: null,
  go_live_claimed_at: null,
} as const

type Row = Record<string, unknown>

function releaseFrom(row: Row, workspaceIds: number[]): WorkspaceRelease {
  const at = DbDate.fromDb(row.go_live_at)
  const state = row.go_live_state
  const by = normaliseUuid(String(row.go_live_by ?? ''))
  return {
    id: Number(row.id),
    key: normaliseUuid(String(row.key)),
    name: String(row.name),
    state: row.state === 'published' ? 'published' : 'open',
    createdBy: normaliseUuid(String(row.created_by)),
    createdAt: DbDate.fromDb(row.created_at) ?? new Date(0),
    publishedBy: row.published_by ? normaliseUuid(String(row.published_by)) : null,
    publishedAt: DbDate.fromDb(row.published_at) ?? null,
    changeKey: row.change_key ? String(row.change_key) : null,
    ...(at && (state === 'scheduled' || state === 'failed')
      ? {
          goLive: {
            at,
            state,
            by,
            setAt: DbDate.fromDb(row.go_live_set_at) ?? at,
            token: String(row.go_live_token),
            reason: row.go_live_reason ? String(row.go_live_reason) : null,
            about: row.go_live_about
              ? (JSON.parse(String(row.go_live_about)) as ReleaseReason)
              : null,
            told: row.go_live_told ? String(row.go_live_told) : null,
            trial:
              row.go_live_trial === 'passed' || row.go_live_trial === 'failed'
                ? row.go_live_trial
                : null,
          },
        }
      : {}),
    ...(at && state === 'published' ? { wentLive: { at, by } } : {}),
    workspaceIds,
  }
}

export class WorkspaceReleaseRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  async #read(rows: Row[]): Promise<WorkspaceRelease[]> {
    if (rows.length === 0) return []
    const held = await this.#db.q
      .selectFrom('workspace')
      .select(['id', 'release_id'])
      .where(
        'release_id',
        'in',
        rows.map((row) => Number(row.id)),
      )
      .orderBy('release_added_at')
      .orderBy('id')
      .execute()
    return rows.map((row) =>
      releaseFrom(
        row,
        held.filter((w) => Number(w.release_id) === Number(row.id)).map((w) => Number(w.id)),
      ),
    )
  }

  async byKey(key: string): Promise<WorkspaceRelease | undefined> {
    const rows = await this.#db.q
      .selectFrom('workspace_release')
      .selectAll()
      .where('key', '=', normaliseUuid(key))
      .execute()
    return (await this.#read(rows))[0]
  }

  async byId(id: number): Promise<WorkspaceRelease | undefined> {
    const rows = await this.#db.q
      .selectFrom('workspace_release')
      .selectAll()
      .where('id', '=', id)
      .execute()
    return (await this.#read(rows))[0]
  }

  /** The open release of this name, however it is typed. */
  async openNamed(name: string): Promise<WorkspaceRelease | undefined> {
    const rows = await this.#db.q
      .selectFrom('workspace_release')
      .selectAll()
      .where('open_name', '=', releaseNameKey(name))
      .execute()
    return (await this.#read(rows))[0]
  }

  /** The published releases of this name, newest first. */
  async publishedNamed(name: string): Promise<WorkspaceRelease | undefined> {
    const rows = await this.#db.q
      .selectFrom('workspace_release')
      .selectAll()
      .where('state', '=', 'published')
      .where((eb) => eb(eb.fn<string>('lower', ['name']), '=', releaseNameKey(name)))
      .orderBy('id', 'desc')
      .limit(1)
      .execute()
    return (await this.#read(rows))[0]
  }

  /** Whether any release is open. */
  async anyOpen(): Promise<boolean> {
    const one = await this.#db.q
      .selectFrom('workspace_release')
      .select('id')
      .where('state', '=', 'open')
      .limit(1)
      .executeTakeFirst()
    return one !== undefined
  }

  /** Those open, by name; or those published, newest first, the latest `limit`. */
  async list(state: 'open' | 'published', limit = 100): Promise<WorkspaceRelease[]> {
    const from = this.#db.q.selectFrom('workspace_release').selectAll().where('state', '=', state)
    return this.#read(
      state === 'open'
        ? await from.orderBy('open_name').execute()
        : await from.orderBy('published_at', 'desc').orderBy('id', 'desc').limit(limit).execute(),
    )
  }

  /**
   * Story 791: what was published, newest first: the releases, and the workspaces in none that
   * went live at their time.
   */
  async publishedPage(
    skip: number,
    take: number,
  ): Promise<{ total: number; items: Array<{ kind: 'release' | 'workspace'; id: number }> }> {
    const both = this.#db.q
      .selectFrom('workspace_release')
      .select([sql<string>`'release'`.as('kind'), 'id', 'published_at as at'])
      .where('state', '=', 'published')
      .unionAll(
        this.#db.q
          .selectFrom('workspace')
          .select([sql<string>`'workspace'`.as('kind'), 'id', 'merged_at as at'])
          .where('state', '=', 'merged')
          .where('go_live_state', '=', 'published')
          .where('release_id', 'is', null),
      )
      .as('both')
    const total = await this.#db.q
      .selectFrom(both)
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirst()
    const rows = await this.#db.q
      .selectFrom(both)
      .select(['kind', 'id'])
      .orderBy('at', 'desc')
      .orderBy('kind')
      .orderBy('id', 'desc')
      .limit(take)
      .offset(skip)
      .execute()
    return {
      total: Number(total?.n ?? 0),
      items: rows.map((row) => ({
        kind: row.kind === 'release' ? 'release' : 'workspace',
        id: Number(row.id),
      })),
    }
  }

  async byIds(ids: readonly number[]): Promise<WorkspaceRelease[]> {
    if (ids.length === 0) return []
    return this.#read(
      await this.#db.q
        .selectFrom('workspace_release')
        .selectAll()
        .where('id', 'in', [...ids])
        .execute(),
    )
  }

  /**
   * A release read under its row's lock: taken before the row of any workspace in it, or of a
   * workspace's request.
   */
  async locked(id: number): Promise<WorkspaceRelease | undefined> {
    const rows = await this.#db.q
      .selectFrom('workspace_release')
      .selectAll()
      .where('id', '=', id)
      .$call(rowLock(this.#db, 'update'))
      .execute()
    return (await this.#read(rows))[0]
  }

  /** The open release each of these workspaces is in, by the workspace's id. */
  async openFor(
    workspaceIds: readonly number[],
  ): Promise<Map<number, { id: number; key: string; name: string }>> {
    if (workspaceIds.length === 0) return new Map()
    const rows = await this.#db.q
      .selectFrom('workspace as w')
      .innerJoin('workspace_release as r', 'r.id', 'w.release_id')
      .select(['w.id as workspace_id', 'r.id', 'r.key', 'r.name'])
      .where('w.id', 'in', [...new Set(workspaceIds)])
      .where('r.state', '=', 'open')
      .execute()
    return new Map(
      rows.map((row) => [
        Number(row.workspace_id),
        { id: Number(row.id), key: normaliseUuid(String(row.key)), name: String(row.name) },
      ]),
    )
  }

  /** Makes one; undefined where an open release has the name. */
  async create(name: string, by: string): Promise<WorkspaceRelease | undefined> {
    const key = crypto.randomUUID()
    const made = await this.#db.q
      .insertInto('workspace_release')
      .values({
        key,
        name: name.trim(),
        open_name: releaseNameKey(name),
        state: 'open',
        created_by: normaliseUuid(by),
        created_at: DbDate.toDb(new Date()),
      })
      .onConflict((oc) => oc.column('open_name').doNothing())
      .executeTakeFirst()
    return Number(made.numInsertedOrUpdatedRows ?? 0) > 0 ? this.byKey(key) : undefined
  }

  /** False where another open release has the name. Called under the release's lock. */
  async rename(id: number, name: string): Promise<boolean> {
    const other = await this.openNamed(name)
    if (other && other.id !== id) return false
    await this.#db.q
      .updateTable('workspace_release')
      .set({ name: name.trim(), open_name: releaseNameKey(name) })
      .where('id', '=', id)
      .execute()
    return true
  }

  /** Its workspaces are left as they are. */
  async delete(id: number): Promise<void> {
    const held = (await this.byId(id))?.workspaceIds ?? []
    await this.#db.q
      .updateTable('workspace')
      .set({ release_id: null, release_added_at: null })
      .where('release_id', '=', id)
      .execute()
    await this.#db.q.deleteFrom('workspace_release').where('id', '=', id).execute()
    for (const workspaceId of held) await this.#left(workspaceId)
  }

  /** Puts an open workspace in it; false where the workspace is in a release already, or is not open. */
  async add(id: number, workspaceId: number): Promise<boolean> {
    const added = await this.#db.q
      .updateTable('workspace')
      .set({ release_id: id, release_added_at: DbDate.toDb(new Date()) })
      .where('id', '=', workspaceId)
      .where('state', '=', 'open')
      .where('release_id', 'is', null)
      .executeTakeFirst()
    if (Number(added.numUpdatedRows ?? 0) === 0) return false
    await this.#held(workspaceId)
    return true
  }

  /** Takes a workspace out; false where it is not in it. */
  async remove(id: number, workspaceId: number): Promise<boolean> {
    const gone = await this.#db.q
      .updateTable('workspace')
      .set({ release_id: null, release_added_at: null })
      .where('id', '=', workspaceId)
      .where('release_id', '=', id)
      .executeTakeFirst()
    if (Number(gone.numUpdatedRows ?? 0) === 0) return false
    await this.#left(workspaceId)
    return true
  }

  /**
   * A server on 0.110.0 beside this one knows no release, and would publish one of its workspaces
   * alone, by hand or on its last approval: kept from it as a scheduled one is.
   */
  async #held(workspaceId: number): Promise<void> {
    const waiting = await new WorkspaceRequestRepository(this.#db).waitingFor(workspaceId)
    if (waiting) {
      const approvals = new ApprovalRepository(this.#db)
      await approvals.noLongerHeldForItsTime(waiting.id)
      await approvals.holdForItsTime(waiting)
    }
    await standIn(this.#db, workspaceId)
  }

  async #left(workspaceId: number): Promise<void> {
    const waiting = await new WorkspaceRequestRepository(this.#db).waitingFor(workspaceId)
    if (waiting && !waiting.publishAt)
      await new ApprovalRepository(this.#db).noLongerHeldForItsTime(waiting.id)
    await standIn(this.#db, workspaceId)
  }

  /** Published, on the transaction that did it. Its claim stays until what follows the commit is done. */
  async published(id: number, by: string, changeKey: string, scheduled: boolean): Promise<void> {
    await this.#db.q
      .updateTable('workspace_release')
      .set({
        ...(scheduled ? { go_live_reason: null, go_live_about: null, go_live_told: null } : NONE),
        go_live_state: scheduled ? 'published' : null,
        state: 'published',
        open_name: null,
        published_by: normaliseUuid(by),
        published_at: DbDate.toDb(new Date()),
        change_key: changeKey,
      })
      .where('id', '=', id)
      .execute()
  }

  /** Gives it a time, in place of any it had. */
  async setTime(
    id: number,
    time: { at: Date; by: string; tried: boolean; setAt: Date },
  ): Promise<void> {
    const now = DbDate.toDb(time.setAt)
    await this.#db.q
      .updateTable('workspace_release')
      .set({
        ...NONE,
        go_live_at: DbDate.toDb(time.at),
        go_live_state: 'scheduled',
        go_live_by: normaliseUuid(time.by),
        go_live_set_at: now,
        go_live_token: crypto.randomUUID(),
        go_live_trial: time.tried ? 'passed' : null,
        go_live_checked_at: now,
      })
      .where('id', '=', id)
      .execute()
  }

  async clearTime(id: number): Promise<void> {
    await this.#db.q.updateTable('workspace_release').set(NONE).where('id', '=', id).execute()
  }

  /** Tried out again whole, and looked at on the next run: its workspaces changed. */
  async checkSoon(id: number): Promise<void> {
    await this.#db.q
      .updateTable('workspace_release')
      .set({ go_live_trial: null, go_live_checked_at: null })
      .where('id', '=', id)
      .where('go_live_state', '=', 'scheduled')
      .execute()
  }

  /** The open releases scheduled, by their time and then in the order they were scheduled. */
  async scheduled(before?: Date): Promise<number[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_release')
      .select('id')
      .where('go_live_state', '=', 'scheduled')
      .where('state', '=', 'open')
      .$if(before !== undefined, (q) => q.where('go_live_at', '<=', DbDate.toDb(before as Date)))
      .orderBy('go_live_at')
      .orderBy('go_live_set_at')
      .orderBy('id')
      .execute()
    return rows.map((row) => Number(row.id))
  }

  /** Takes a scheduled release to publish, for one server, as a workspace's `claim` does. */
  async claim(id: number, token: string, staleBefore: Date): Promise<string | undefined> {
    const claim = crypto.randomUUID()
    const taken = await this.#db.q
      .updateTable('workspace_release')
      .set({ go_live_claim: claim, go_live_claimed_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .where('state', '=', 'open')
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_token', '=', token)
      .where((eb) =>
        eb.or([
          eb('go_live_claimed_at', 'is', null),
          eb('go_live_claimed_at', '<', DbDate.toDb(staleBefore)),
        ]),
      )
      .executeTakeFirst()
    return Number(taken.numUpdatedRows ?? 0) > 0 ? claim : undefined
  }

  /** Says the server that has it is still at it, so it is no other's (story 962). */
  async renew(id: number, claim: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace_release')
      .set({ go_live_claimed_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .where('go_live_claim', '=', claim)
      .execute()
  }

  /** Gives a claim back, for the next run to take. */
  async release(id: number, claim: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace_release')
      .set({ go_live_claim: null, go_live_claimed_at: null })
      .where('id', '=', id)
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_claim', '=', claim)
      .execute()
  }

  /** Whether `claim` still holds it, on the transaction that publishes it. */
  async claimed(id: number, claim: string): Promise<boolean> {
    const row = await this.#db.q
      .selectFrom('workspace_release')
      .select(['go_live_claim', 'go_live_state', 'state'])
      .where('id', '=', id)
      .$call(rowLock(this.#db, 'update'))
      .executeTakeFirst()
    return row?.state === 'open' && row.go_live_state === 'scheduled' && row.go_live_claim === claim
  }

  /** Takes a check of one last checked before `before`, for one server. */
  async takeCheck(id: number, token: string, before: Date): Promise<boolean> {
    const taken = await this.#db.q
      .updateTable('workspace_release')
      .set({ go_live_checked_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_token', '=', token)
      .where((eb) =>
        eb.or([
          eb('go_live_checked_at', 'is', null),
          eb('go_live_checked_at', '<', DbDate.toDb(before)),
        ]),
      )
      .executeTakeFirst()
    return Number(taken.numUpdatedRows ?? 0) > 0
  }

  /** What a check found: why it can't be published, or null; true when that is new to its scheduler. */
  async found(
    id: number,
    token: string,
    reason: string | null,
    trial?: 'passed' | 'failed',
    about: ReleaseReason | null = null,
  ): Promise<boolean> {
    const of = this.#db.q
      .updateTable('workspace_release')
      .where('id', '=', id)
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_token', '=', token)
    // `reason` alone says only whose workspace it is, so what is new is told by the whole of it.
    const whole = about ? `${about.workspace}: ${about.reason}` : (reason ?? '')
    const news =
      reason !== null &&
      Number(
        (
          await of
            .set({ go_live_told: whole })
            .where((eb) => eb.or([eb('go_live_told', 'is', null), eb('go_live_told', '!=', whole)]))
            .executeTakeFirst()
        ).numUpdatedRows ?? 0,
      ) > 0
    const cleared = reason === null && !!(await this.byId(id))?.goLive?.reason
    await of
      .set({
        go_live_reason: reason,
        go_live_about: about ? JSON.stringify(about) : null,
        ...(reason === null ? { go_live_told: null } : {}),
        ...(trial ? { go_live_trial: trial } : {}),
      })
      .execute()
    // After the row: whoever schedules takes the two in that order.
    if (cleared) await releasesChanged(this.#db)
    return news
  }

  /** Not published at its time, and why. False when the claim is another's. */
  async failed(
    id: number,
    claim: string,
    reason: string,
    about: ReleaseReason | null = null,
  ): Promise<boolean> {
    const done = await this.#db.q
      .updateTable('workspace_release')
      .set({
        go_live_state: 'failed',
        go_live_reason: reason,
        go_live_about: about ? JSON.stringify(about) : null,
        go_live_claim: null,
        go_live_claimed_at: null,
      })
      .where('id', '=', id)
      .where('state', '=', 'open')
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_claim', '=', claim)
      .executeTakeFirst()
    return Number(done.numUpdatedRows ?? 0) > 0
  }

  /** Those published whose follow-up a server took before `staleBefore` and never finished. */
  async unsettled(staleBefore: Date): Promise<number[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_release')
      .select('id')
      .where('state', '=', 'published')
      .where('go_live_claimed_at', '<', DbDate.toDb(staleBefore))
      .execute()
    return rows.map((row) => Number(row.id))
  }

  async settled(id: number): Promise<void> {
    await this.#db.q
      .updateTable('workspace_release')
      .set({ go_live_claim: null, go_live_claimed_at: null })
      .where('id', '=', id)
      .where('state', '=', 'published')
      .execute()
  }

  /** Writes one of its events to the outbox, on this transaction: its workspaces by key alone. */
  async announce(
    alias: ReleaseEvent,
    id: number,
    by: string | null,
    more: {
      did?: 'renamed' | 'added' | 'removed' | 'settled' | 'deleted'
      goLive?: { at: string; reason?: string }
      change?: { key: string; name: string | null }
    } = {},
  ): Promise<void> {
    const release = await this.byId(id)
    if (!release) return
    await releasesChanged(this.#db)
    const keys =
      release.workspaceIds.length === 0
        ? []
        : await this.#db.q
            .selectFrom('workspace')
            .select(['id', 'key'])
            .where('id', 'in', release.workspaceIds)
            .execute()
    const actor = currentAuditContext()?.exchange?.actor
    await new ContentEventRepository(this.#db).record({
      kind: EVENT_KINDS[alias],
      entityType: 'Release',
      entityKey: release.key,
      facts: {
        v: 1,
        webhook: {
          alias,
          key: release.key,
          release: {
            key: release.key,
            name: release.name,
            state: release.state,
            workspaces: release.workspaceIds.flatMap((held) => {
              const found = keys.find((k) => Number(k.id) === held)
              return found ? [normaliseUuid(String(found.key))] : []
            }),
          },
          ...(actor
            ? { by: 'tool', tool: { id: actor.id, name: actor.name ?? actor.id } }
            : { by: 'person' }),
          ...(more.did ? { did: more.did } : {}),
          ...(more.goLive ? { goLive: more.goLive } : {}),
          ...(more.change ? { change: more.change } : {}),
        },
      },
      actor: { kind: 'user', name: '', userKey: by ? normaliseUuid(by) : null },
    })
  }
}
