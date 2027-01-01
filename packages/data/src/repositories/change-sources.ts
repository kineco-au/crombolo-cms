/**
 * Where site bundles staged as changes come from (story 399). A source's base is the
 * bundle's items as its last merged staging carried them; a workspace staged from a
 * source holds what it staged until it merges, when that becomes the source's base, or
 * is discarded, when the base stays as it was. docs/changes.md.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import type { BroughtItems } from './content-applied.ts'
import type { KeptVersion } from './documents.ts'
import type { KeptDomain } from './domains.ts'
import type { PageAccess } from './public-access.ts'

/** Story 980: what the source of a workspace an undo is held in begins with; the rest is the change's id. */
export const UNDO_SOURCE = 'undo:'

/** What the source of a workspace an import opened begins with; the rest is the bundle's id. */
export const IMPORT_SOURCE = 'import:'

/** The hostnames a page an undo makes again had. */
export interface HostsBack {
  key: string
  domains: KeptDomain[]
}

/** The versions a media item an undo makes again had before its newest, the oldest first. */
export interface VersionsBack {
  key: string
  versions: KeptVersion[]
}

/** Who may see a page as it was before it was deleted, which puts it back so for whoever may publish. */
export interface RuleKept {
  key: string
  access: PageAccess
}

/** Something an undo puts back in the recycle bin, and what that asks of whoever publishes it. */
export interface BinBack {
  key: string
  kind: string
  name: string
  /** What it counts as standing in, by key. */
  chain: string[]
  cultures: string[]
  files: string[]
}

/** What publishing an undo gives back that no workspace holds. */
export interface GivenBack {
  hosts: HostsBack[]
  versions: VersionsBack[]
  rules: RuleKept[]
  binned: BinBack[]
  /** The items here with a draft beside what was live: its publish leaves it among their versions. */
  drafts: string[]
}

/** A change another one names. */
export interface ChangeNamed {
  id: string
  name: string | null
}

/** A change that is here, and the published undo that took it back. */
export interface ChangeUndone {
  key: string
  name: string | null
  undoneBy: ChangeNamed
}

export class ChangeSourceRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /** The source's base, as text, when a staging from it has merged. */
  async base(name: string): Promise<string | undefined> {
    const row = await this.#db.q
      .selectFrom('change_source')
      .select('snapshot')
      .where('name', '=', name)
      .executeTakeFirst()
    return row ? String(row.snapshot) : undefined
  }

  /** Every open workspace a source was staged into, oldest first (story 658). */
  async stagedAllFrom(name: string): Promise<number[]> {
    const rows = await this.#db.q
      .selectFrom('change_source_staged as s')
      .innerJoin('workspace as w', 'w.id', 's.workspace_id')
      .select('s.workspace_id')
      .where('s.source', '=', name)
      .where('w.state', '=', 'open')
      .orderBy('s.workspace_id')
      .execute()
    return rows.map((row) => Number(row.workspace_id))
  }

  /** Story 834: what a workspace was last staged from, and what that staging carried. */
  async stagedIn(workspaceId: number): Promise<{ source: string; snapshot: string } | undefined> {
    const row = await this.#db.q
      .selectFrom('change_source_staged')
      .select(['source', 'snapshot'])
      .where('workspace_id', '=', workspaceId)
      .executeTakeFirst()
    return row ? { source: String(row.source), snapshot: String(row.snapshot) } : undefined
  }

  /** The bundle a workspace was last staged from, by its id; undefined where it was no import. */
  async bundleOf(workspaceId: number): Promise<string | undefined> {
    const source = (await this.stagedIn(workspaceId))?.source
    return source?.startsWith(IMPORT_SOURCE) ? source.slice(IMPORT_SOURCE.length) : undefined
  }

  /** Story 980: what publishing a workspace has the next import remember. */
  async broughtIn(workspaceId: number): Promise<BroughtItems> {
    const held = await this.stagedIn(workspaceId)
    if (!held) return {}
    const { undone, brought } = JSON.parse(held.snapshot) as {
      undone?: BroughtItems
      brought?: BroughtItems
    }
    return { ...undone, ...brought }
  }

  /** Story 1119: what publishing the undo a workspace is gives back. */
  async givenBackBy(workspaceId: number): Promise<GivenBack> {
    const held = await this.stagedIn(workspaceId)
    const {
      hosts = [],
      versions = [],
      rules = [],
      binned = [],
      drafts = [],
    }: Partial<GivenBack> = held?.source.startsWith(UNDO_SOURCE) ? JSON.parse(held.snapshot) : {}
    return { hosts, versions, rules, binned, drafts }
  }

  /** Whether publishing a workspace undoes a change. */
  async isUndo(workspaceId: number): Promise<boolean> {
    return (await this.stagedIn(workspaceId))?.source.startsWith(UNDO_SOURCE) === true
  }

  /** What the undo a workspace is puts back in the recycle bin, of the change it undoes; nothing for any other. */
  async binnedBy(workspaceId: number): Promise<{ undoes: string; binned: BinBack[] } | undefined> {
    const { binned } = await this.givenBackBy(workspaceId)
    const held = binned.length > 0 ? await this.stagedIn(workspaceId) : undefined
    return held && { undoes: held.source.slice(UNDO_SOURCE.length), binned }
  }

  /** What a workspace holds, staged from the source: its base once the workspace merges. */
  async staged(workspaceId: number, name: string, snapshot: string): Promise<void> {
    await this.#db.q
      .deleteFrom('change_source_staged')
      .where('workspace_id', '=', workspaceId)
      .execute()
    await this.#db.q
      .insertInto('change_source_staged')
      .values({ workspace_id: workspaceId, source: name, snapshot })
      .execute()
  }

  /** A workspace merged: what it staged from a source becomes that source's base. */
  async merged(workspaceId: number): Promise<void> {
    const row = await this.#db.q
      .selectFrom('change_source_staged')
      .select(['source', 'snapshot'])
      .where('workspace_id', '=', workspaceId)
      .executeTakeFirst()
    if (!row) return
    const name = String(row.source)
    // Undone twice over, a change is undone by the first of the two that stands.
    if (
      name.startsWith(UNDO_SOURCE) &&
      (await this.#standing([name.slice(UNDO_SOURCE.length)])).size > 0
    )
      return this.#let(workspaceId)
    // Story 877: of an import only that it was published is asked, by its file.
    const snapshot = String(row.snapshot)
    const kept = name.startsWith('import:') && 'staged' in JSON.parse(snapshot) ? '{}' : snapshot
    // Story 1119: of an undo, the change it is, so that each of the two can name the other.
    const base = name.startsWith(UNDO_SOURCE) ? await this.#keyOf(workspaceId) : kept
    const now = DbDate.toDb(new Date())
    await this.#db.q.deleteFrom('change_source').where('name', '=', name).execute()
    await this.#db.q
      .insertInto('change_source')
      .values({ name, snapshot: base, updated_at: now })
      .execute()
    await this.#let(workspaceId)
  }

  async #keyOf(workspaceId: number): Promise<string> {
    const { key } = await this.#db.q
      .selectFrom('workspace')
      .select('key')
      .where('id', '=', workspaceId)
      .executeTakeFirstOrThrow()
    return normaliseUuid(String(key))
  }

  /**
   * Story 1119: the change each undoes, published or not, and the published change that undid it,
   * for as long as that one stands. docs/changes.md, "A revert is a change to publish".
   */
  async undos(
    list: ReadonlyArray<{ id: string; workspaceKey?: string | null }>,
  ): Promise<Map<string, { undoes?: ChangeNamed; undoneBy?: ChangeNamed }>> {
    const out = new Map<string, { undoes?: ChangeNamed; undoneBy?: ChangeNamed }>()
    const undoes = await this.#undoneFrom(list.flatMap(({ workspaceKey }) => workspaceKey ?? []))
    const undoneBy = await this.#standing(list.map(({ id }) => id))
    for (const { id, workspaceKey } of list) {
      const of = workspaceKey ? undoes.get(normaliseUuid(workspaceKey)) : undefined
      const by = undoneBy.get(normaliseUuid(id))
      if (of || by) out.set(id, { ...(of ? { undoes: of } : {}), ...(by ? { undoneBy: by } : {}) })
    }
    return out
  }

  /**
   * Of these changes, by the key each travels with, those that are here and that a published undo
   * took back: such a change counts as held, so it is not applied again.
   */
  async undoneHere(keys: readonly string[]): Promise<ChangeUndone[]> {
    if (keys.length === 0) return []
    const wanted = keys.map((key) => normaliseUuid(key))
    const runs = await this.#db.q
      .selectFrom('content_transfer_run as r')
      .leftJoin('applied_change as a', 'a.run_id', 'r.id')
      .select([
        'r.id',
        'r.name',
        'r.change_key',
        'a.change_key as applied_key',
        'a.name as applied_name',
      ])
      .where('r.status', '!=', 'reverted')
      .where((eb) => eb.or([eb('r.change_key', 'in', wanted), eb('a.change_key', 'in', wanted)]))
      .execute()
    const standing = await this.#standing(runs.map(({ id }) => id))
    const out = new Map<string, ChangeUndone>()
    for (const run of runs) {
      const undoneBy = standing.get(normaliseUuid(run.id))
      if (!undoneBy) continue
      for (const [key, name] of [
        [run.applied_key, run.applied_name],
        [run.change_key, run.name],
      ])
        if (key && wanted.includes(normaliseUuid(key)))
          out.set(normaliseUuid(key), { key: normaliseUuid(key), name: name ?? null, undoneBy })
    }
    return [...out.values()]
  }

  /** Of these changes, by id, those a published undo that stands took back: that undo's id. */
  async tookBack(changes: Iterable<string>): Promise<Map<string, string>> {
    const standing = await this.#standing([...new Set(changes)])
    return new Map([...standing].map(([id, by]) => [id, by.id]))
  }

  /** By the key of a workspace that is an undo, the change it undoes. */
  async #undoneFrom(workspaces: string[]): Promise<Map<string, ChangeNamed>> {
    if (workspaces.length === 0) return new Map()
    const keys = workspaces.map((key) => normaliseUuid(key))
    const published = await this.#db.q
      .selectFrom('change_source')
      .select(['name as source', 'snapshot as key'])
      .where('name', 'like', `${UNDO_SOURCE}%`)
      .where('snapshot', 'in', keys)
      .execute()
    const waiting = await this.#db.q
      .selectFrom('change_source_staged as s')
      .innerJoin('workspace as w', 'w.id', 's.workspace_id')
      .select(['s.source', 'w.key'])
      .where('s.source', 'like', `${UNDO_SOURCE}%`)
      .where('w.key', 'in', keys)
      .execute()
    const made = [...published, ...waiting].map(({ source, key }) => ({
      key: normaliseUuid(String(key)),
      id: String(source).slice(UNDO_SOURCE.length),
    }))
    if (made.length === 0) return new Map()
    const runs = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'name'])
      .where(
        'id',
        'in',
        made.map(({ id }) => id),
      )
      .execute()
    const names = new Map(runs.map(({ id, name }) => [normaliseUuid(id), name]))
    return new Map(
      made.flatMap(({ key, id }) => {
        const name = names.get(id)
        return name === undefined ? [] : [[key, { id, name }]]
      }),
    )
  }

  /** By a change's id, the undo of it that was published and has not itself been undone. */
  async #standing(changes: string[]): Promise<Map<string, ChangeNamed>> {
    if (changes.length === 0) return new Map()
    const rows = await this.#db.q
      .selectFrom('change_source')
      .select(['name', 'snapshot'])
      .where(
        'name',
        'in',
        changes.map((id) => `${UNDO_SOURCE}${normaliseUuid(id)}`),
      )
      .execute()
    if (rows.length === 0) return new Map()
    const runs = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'name', 'status', 'workspace_key'])
      .where(
        'workspace_key',
        'in',
        rows.map(({ snapshot }) => snapshot),
      )
      .execute()
    const undone = await this.#standing(runs.map(({ id }) => id))
    const byWorkspace = new Map(
      runs
        .filter(({ id, status }) => status !== 'reverted' && !undone.has(normaliseUuid(id)))
        .map((run) => [normaliseUuid(String(run.workspace_key)), run]),
    )
    return new Map(
      rows.flatMap(({ name, snapshot }) => {
        const run = byWorkspace.get(snapshot)
        return run
          ? [[name.slice(UNDO_SOURCE.length), { id: normaliseUuid(run.id), name: run.name }]]
          : []
      }),
    )
  }

  async #let(workspaceId: number): Promise<void> {
    await this.#db.q
      .deleteFrom('change_source_staged')
      .where('workspace_id', '=', workspaceId)
      .execute()
  }
}
