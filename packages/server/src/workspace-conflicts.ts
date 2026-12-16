/**
 * A workspace coming into conflict with Shared, found as Shared is written (story
 * 400). Each write of a page, media or Library item, or a file, asks the open
 * workspaces holding it how their merge would go for it now, and each with a conflict
 * there it was not already told of raises `Crombolo.WorkspaceConflicted`, in the
 * write's transaction. docs/workspaces.md.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { workspaceConflicts } from '@crombolo/content'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type ConflictedItem,
  type Db,
  grouped,
  inChunks,
  WorkspaceRepository,
} from '@crombolo/data'
import { WORKSPACE_SCHEMA_PREFIX } from './adapters/schema-files.ts'
import { logger } from './logging.ts'

const log = logger('Workspaces')

type Repository = Parameters<typeof workspaceConflicts>[1]

export interface ConflictWatch {
  /** A page, media item, Library item or blueprint written in Shared, by its key. */
  itemWritten(db: Db, key: string, by?: string | null): Promise<void>
  /** The same of several at once; `merging` are workspaces being merged, whose pages are settled by it. */
  itemsWritten(
    db: Db,
    keys: readonly string[],
    by?: string | null,
    merging?: readonly number[],
  ): Promise<void>
  /** A definition or another of the site's files written in Shared, by its path. */
  fileWritten(db: Db, path: string, by?: string | null): Promise<void>
}

/** What a workspace's files would do merged now: only the conflicts are read. */
export interface FileConflicts {
  plan(workspaceId: number, db: Db): Promise<{ conflicts: ReadonlyArray<{ path: string }> }>
}

const KIND_OF: Record<string, string> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.DocumentBlueprint]: 'blueprint',
}

const shown = (path: string) =>
  path.startsWith(WORKSPACE_SCHEMA_PREFIX) ? path.slice(WORKSPACE_SCHEMA_PREFIX.length) : path

export function createConflictWatch(options: {
  repository?: Repository
  files?: () => FileConflicts | undefined
}): ConflictWatch {
  /** The Shared nodes of these that each open workspace holds: a version of its own, or a move waiting. */
  async function holding(db: Db, nodeIds: readonly number[]): Promise<Map<number, number[]>> {
    const open = db.q.selectFrom('workspace as w').where('w.state', '=', 'open')
    const rows = [
      ...(await open
        .innerJoin('workspace_document as d', 'd.workspace_id', 'w.id')
        .select(['w.id', 'd.node_id'])
        .where('d.node_id', 'in', [...nodeIds])
        .execute()),
      ...(await open
        .innerJoin('workspace_pending as p', 'p.workspace_id', 'w.id')
        .select(['w.id', 'p.node_id'])
        .where('p.node_id', 'in', [...nodeIds])
        .execute()),
    ]
    const out = new Map<number, number[]>()
    for (const [id, own] of grouped(rows, (row) => Number(row.id)))
      out.set(id, [...new Set(own.map((row) => Number(row.node_id)))])
    return out
  }

  return {
    itemWritten(db, key, by = null) {
      return this.itemsWritten(db, [key], by)
    },

    async itemsWritten(db, keys, by = null, merging = []) {
      const workspaces = new WorkspaceRepository(db)
      for (const some of inChunks(new Set(keys.map(normaliseUuid)))) {
        const nodes = new Map(
          (
            await db.q
              .selectFrom('node')
              .select(['id', 'unique_id', 'node_object_type'])
              .where('unique_id', 'in', some)
              .where('workspace_id', 'is', null)
              .execute()
          ).map((row) => [Number(row.id), row]),
        )
        if (nodes.size === 0) continue
        for (const [id, nodeIds] of await holding(db, [...nodes.keys()])) {
          const workspace = await workspaces.byId(id)
          if (!workspace) continue
          const conflicts = merging.includes(id)
            ? []
            : await workspaceConflicts(db, options.repository, workspace, nodeIds)
          const settled: ConflictedItem[] = []
          for (const nodeId of nodeIds) {
            const node = nodes.get(nodeId)
            const key = normaliseUuid(String(node?.unique_id))
            const kind = KIND_OF[String(node?.node_object_type ?? '')] ?? 'document'
            const found = conflicts.find((c) => normaliseUuid(c.key) === key)
            const item: ConflictedItem = { kind, key, name: found?.name ?? key }
            if (found) await workspaces.conflicted(id, [item], by)
            else settled.push(item)
          }
          await workspaces.settle(id, settled)
        }
      }
    },

    async fileWritten(db, path, by = null) {
      const files = options.files?.()
      if (!files) return
      const rows = await db.q
        .selectFrom('workspace_file as f')
        .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
        .select(['w.id', 'f.base_hash', 'f.hash'])
        .where('f.path', '=', path)
        .where('w.state', '=', 'open')
        .execute()
      const ids = rows
        .filter((r) => (r.base_hash ?? null) !== (r.hash ?? null))
        .map((r) => Number(r.id))
      const workspaces = new WorkspaceRepository(db)
      const item: ConflictedItem = { kind: 'file', path: shown(path), name: shown(path) }
      for (const id of ids) {
        const plan = await files.plan(id, db)
        if (plan.conflicts.some((c) => c.path === item.path))
          await workspaces.conflicted(id, [item], by)
        else await workspaces.settle(id, [item])
      }
    },
  }
}

const scope = new AsyncLocalStorage<{ watch: ConflictWatch; files: Map<string, string | null> }>()

/**
 * Runs a request's `work` with `watch`, then, once it has answered and what it wrote is
 * in place, tells the open workspaces of each Shared file it wrote.
 */
export async function withConflictWatch<T>(
  watch: ConflictWatch | undefined,
  db: Db,
  work: () => Promise<T>,
): Promise<T> {
  if (!watch) return work()
  const files = new Map<string, string | null>()
  const answer = await scope.run({ watch, files }, work)
  for (const [path, by] of files)
    await watch
      .fileWritten(db, path, by)
      .catch((error: unknown) =>
        log.warning('Could not tell the workspaces of {path}: {error}', { path, error }),
      )
  return answer
}

/** A Shared file written in this request, checked against the open workspaces once it ends. */
export function noteFileWritten(path: string, by: string | null): void {
  scope.getStore()?.files.set(path, by)
}
