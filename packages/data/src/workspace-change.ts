/**
 * Story 1147: a workspace's change, which is there from when the workspace is opened: its id, and
 * how it stands. docs/changes.md.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from './database.ts'
import { inChunks } from './read-ahead.ts'
import type { Change } from './repositories/changes.ts'
import { WORKSPACE_MERGED_KIND } from './repositories/workspace-events.ts'
import type { Workspace } from './repositories/workspaces.ts'

/** `not-published` is one whose time went by without it. */
export type ChangeState = 'open' | 'scheduled' | 'not-published' | 'published' | 'undone'

/**
 * The key a workspace's change has, published alone: the workspace's own, or the one a change
 * staged as it came had where it was made. Pure.
 */
export function changeKeyOf(
  workspace: Pick<Workspace, 'key' | 'stagedChanges' | 'stagedAsCame'>,
): string {
  const [came, ...others] = workspace.stagedAsCame ? (workspace.stagedChanges ?? []) : []
  return came && others.length === 0 && !came.linked ? normaliseUuid(came.key) : workspace.key
}

/** How a recorded change stands; undefined for an import still expected. Pure. */
export const recordedState = ({ status }: Pick<Change, 'status'>): ChangeState | undefined =>
  status === 'reverted' ? 'undone' : status === 'applied' ? 'published' : undefined

/** How a workspace's change stands; `made` is what its publish recorded. Pure. */
export function changeStateOf(
  workspace: Pick<Workspace, 'state' | 'goLive' | 'release'>,
  made?: Pick<Change, 'status'>,
): ChangeState {
  if (workspace.state === 'merged') return (made && recordedState(made)) ?? 'published'
  const time = workspace.release?.goLive ?? workspace.goLive
  return time ? (time.state === 'failed' ? 'not-published' : 'scheduled') : 'open'
}

/** A workspace's change as it is answered. */
export interface WorkspaceChangeSaid {
  /** What `changes/<id>` answers it by: `key`, but where that names one undone before. */
  id: string
  key: string
  state: ChangeState
}

type Made = { id: string; key: string; status: string }

/**
 * The change of each workspace, by the workspace's id. One published with others has the change
 * that holds them all, and is left out where nothing says any more which that was.
 */
export async function changesOfWorkspaces(
  db: Db,
  workspaces: readonly Workspace[],
): Promise<Map<number, WorkspaceChangeSaid>> {
  const out = new Map<number, WorkspaceChangeSaid>()
  const waiting = workspaces.filter((w) => w.state === 'open')
  const taken = await runsWithIds(
    db,
    waiting.map(changeKeyOf).filter((key, at) => key !== waiting[at]?.key),
  )
  for (const w of waiting) {
    const key = changeKeyOf(w)
    out.set(w.id, { id: taken.has(key) ? w.key : key, key, state: changeStateOf(w) })
  }
  const published = workspaces.filter((w) => w.state === 'merged')
  const made = await publishedAs(db, published)
  for (const w of published) {
    const run = made.get(w.key)
    if (run) out.set(w.id, { id: run.id, key: run.key, state: changeStateOf(w, run) })
  }
  return out
}

async function runsWithIds(db: Db, ids: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const some of inChunks(new Set(ids)))
    for (const row of await db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('id', 'in', some)
      .execute())
      out.add(String(row.id))
  return out
}

/** The recorded change each published workspace is in, by the workspace's key. */
async function publishedAs(db: Db, workspaces: readonly Workspace[]): Promise<Map<string, Made>> {
  const runs = async (by: 'workspace_key' | 'change_key', keys: Iterable<string>) => {
    const found = new Map<string, Made>()
    for (const some of inChunks(new Set(keys)))
      for (const row of await db.q
        .selectFrom('content_transfer_run')
        .select(['id', 'change_key', 'workspace_key', 'status'])
        .where(by, 'in', some)
        .where('change_kind', '=', 'merge')
        .orderBy('started_at')
        .execute())
        found.set(normaliseUuid(String(row[by])), {
          id: String(row.id),
          key: String(row.change_key ?? row.id),
          status: String(row.status),
        })
    return found
  }
  const out = await runs(
    'workspace_key',
    workspaces.map((w) => w.key),
  )
  const left = workspaces.filter((w) => !out.has(w.key))
  if (left.length === 0) return out

  const within = new Map<string, string>()
  const releases = left.flatMap((w) => (w.release ? [w.release.id] : []))
  const keyOfRelease = new Map<number, string>()
  for (const some of inChunks(new Set(releases)))
    for (const row of await db.q
      .selectFrom('workspace_release')
      .select(['id', 'change_key'])
      .where('id', 'in', some)
      .execute())
      if (row.change_key) keyOfRelease.set(Number(row.id), normaliseUuid(String(row.change_key)))
  for (const w of left) {
    const key = w.release && keyOfRelease.get(w.release.id)
    if (key) within.set(w.key, key)
  }
  // Published together in no release, only what was told of each says which change holds it.
  for (const some of inChunks(new Set(left.map((w) => w.key).filter((key) => !within.has(key)))))
    for (const row of await db.q
      .selectFrom('content_event')
      .select(['entity_key', 'facts'])
      .where('entity_type', '=', 'Workspace')
      .where('kind', '=', WORKSPACE_MERGED_KIND)
      .where('entity_key', 'in', some)
      .execute()) {
      const facts = typeof row.facts === 'string' ? JSON.parse(row.facts) : row.facts
      const key = (facts as { webhook?: { change?: { key?: string } } } | null)?.webhook?.change
        ?.key
      if (key) within.set(normaliseUuid(String(row.entity_key)), normaliseUuid(key))
    }
  const holding = await runs('change_key', within.values())
  for (const [workspace, key] of within) {
    const run = holding.get(key)
    if (run) out.set(workspace, run)
  }
  return out
}
