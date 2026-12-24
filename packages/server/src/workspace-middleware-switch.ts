/**
 * Story 771: which of a workspace's middleware is off: what is off live, unless the workspace has
 * turned it on for itself. Kept in `key_value` beside what is off live, and removed as the
 * workspace is merged or discarded. docs/workspaces.md, "Its middleware".
 */
import { type Db, deleteKeyValue, Locks, readKeyValue, writeKeyValue } from '@crombolo/data'
import type { LoadedMiddleware } from '@crombolo/render'
import { MIDDLEWARE_OFF_KEY, readTurnedOff, type TurnedOff, turnedOff } from './site-middleware.ts'

export interface WorkspaceTurned {
  /** Those off live which the workspace runs. */
  on: TurnedOff[]
  /** Those off live which the workspace has renamed, moved or removed: `of` is their name live. */
  moved: Array<TurnedOff & { of: string }>
}

const NONE: WorkspaceTurned = { on: [], moved: [] }

const keyOf = (workspace: string) => `Crombolo.ComponentMiddleware.Workspace.${workspace}`

/** What a workspace has turned on for itself, and where it has what is off live. */
export async function readWorkspaceTurned(db: Db, workspace: string): Promise<WorkspaceTurned> {
  const raw = await readKeyValue(db, keyOf(workspace))
  if (!raw) return NONE
  const { on, moved } = JSON.parse(raw) as WorkspaceTurned
  return { on: on ?? [], moved: moved ?? [] }
}

/** What is off live, as the workspace has it. */
export const offFor = (live: readonly TurnedOff[], { moved }: WorkspaceTurned): TurnedOff[] =>
  live.map((record) => {
    const here = moved.find(({ of }) => of === record.name)
    return here ? { name: here.name, file: here.file, exported: here.exported } : record
  })

/** Of a workspace's middleware, what is off live, and what of that it does not run itself. */
export function workspaceOff(
  live: readonly TurnedOff[],
  own: WorkspaceTurned,
  loaded: readonly LoadedMiddleware[],
): { live: Set<LoadedMiddleware>; off: Set<LoadedMiddleware> } {
  const offLive = new Set(turnedOff(offFor(live, own), loaded).values())
  const on = new Set(turnedOff(own.on, loaded).values())
  return { live: offLive, off: new Set([...offLive].filter((one) => !on.has(one))) }
}

const recordOf = ({ middleware: { name }, file, exported }: LoadedMiddleware): TurnedOff => ({
  name,
  file,
  exported,
})

/** The records as the workspace's files have them now: a rename followed. */
export function followedIn(
  live: readonly TurnedOff[],
  own: WorkspaceTurned,
  loaded: readonly LoadedMiddleware[],
): WorkspaceTurned {
  const now = (records: readonly TurnedOff[]) => {
    const found = turnedOff(records, loaded)
    return records.map((record) => {
      const one = found.get(record)
      return one ? recordOf(one) : { name: record.name, file: null, exported: null }
    })
  }
  const tracked = now(offFor(live, own))
  return {
    on: now(own.on),
    moved: live.flatMap((record, n) => {
      const here = tracked[n] as TurnedOff
      return here.name === record.name &&
        here.file === record.file &&
        here.exported === record.exported
        ? []
        : [{ ...here, of: record.name }]
    }),
  }
}

/** Changes a workspace's records, one server at a time; false where nothing changed. */
export const changeWorkspaceTurned = (
  db: Db,
  workspace: string,
  next: (live: readonly TurnedOff[], own: WorkspaceTurned) => WorkspaceTurned,
): Promise<boolean> =>
  db.locks.withLock(Locks.KeyValues, async () => {
    const before = await readWorkspaceTurned(db, workspace)
    const after = next(await readTurnedOff(db), before)
    if (JSON.stringify(before) === JSON.stringify(after)) return false
    if (after.on.length === 0 && after.moved.length === 0)
      await deleteKeyValue(db, keyOf(workspace))
    else await writeKeyValue(db, keyOf(workspace), JSON.stringify(after))
    return true
  })

/** Turns one that is off live on for the workspace, or has it follow the live site again. */
export const turnInWorkspace = (
  db: Db,
  workspace: string,
  one: LoadedMiddleware,
  loaded: readonly LoadedMiddleware[],
  to: 'on' | 'off',
): Promise<boolean> =>
  changeWorkspaceTurned(db, workspace, (live, own) => {
    const now = followedIn(live, own, loaded)
    const others = now.on.filter(({ name }) => name !== one.middleware.name)
    if (to === 'off') return { ...now, on: others }
    return others.length < now.on.length ? now : { ...now, on: [...now.on, recordOf(one)] }
  })

/**
 * Has what is off live stay off under the name and in the file a merge gives it: written in the
 * merge's own transaction, before Main's files change. What the workspace ran itself is not carried.
 */
export async function mergeTurnedOff(db: Db, workspace: string): Promise<void> {
  const live = await readTurnedOff(db)
  const own = await readWorkspaceTurned(db, workspace)
  if (live.length === 0 || own.moved.length === 0) return
  const names = new Set<string>()
  const after = live
    .flatMap((record, n): TurnedOff[] => {
      const here = offFor(live, own)[n] as TurnedOff
      return here.name === record.name
        ? [here]
        : [here, { name: record.name, file: null, exported: null }]
    })
    .filter(({ name }) => !names.has(name) && names.add(name))
  await writeKeyValue(db, MIDDLEWARE_OFF_KEY, JSON.stringify(after))
}

/** Forgets what a workspace turned on: it was merged or discarded. */
export const forgetWorkspaceTurned = (db: Db, workspace: string): Promise<void> =>
  deleteKeyValue(db, keyOf(workspace))
