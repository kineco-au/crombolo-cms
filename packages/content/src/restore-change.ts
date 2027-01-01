/**
 * Restoring from the recycle bin as a change of its own (story 1151): what one is, and who may
 * make and publish it. docs/changes.md, "Restoring is a change".
 */
import { BINS, type NameTaken, type RestoredKind, type WorkspacePending } from '@crombolo/data'
import type { ContentPrincipal, MediaActor } from './actor.ts'
import type { Result } from './operations.ts'
import {
  mayAt,
  mayChangeMedia,
  mayInLibrary,
  WRITE_VERBS,
  type WriteKind,
  withinLibrary,
} from './policy.ts'
import type { MergePlan } from './workspace-merge.ts'

export interface ToRestore {
  kind: RestoredKind
  key: string
  /** Where to, null for the top level; where it was, by default. */
  target?: string | null | undefined
  /** To the top level where what it was in is gone, as the back office offers. */
  orTop?: boolean
}

/** The change a restore made: its id once it is published, as `crombolo revert` takes it. */
export interface MadeChange {
  id?: string
  key: string
  name: string
}

export interface Restored {
  change: MadeChange
  named?: NameTaken[]
  warnings?: string[]
}

/** Makes the change and, unless it is to wait, publishes it. */
export type RestoreAsChange = (
  actor: MediaActor,
  asked: ToRestore,
  run?: { wait?: boolean },
) => Promise<Result<Restored>>

/**
 * Story 1273: deletes a Library folder with the items in it by a change of its own, published
 * unless it `waits` for a workflow's approval. `check`: says only whether it is in use.
 */
export type DeleteFolderAsChange = (
  actor: MediaActor,
  key: string,
  run?: { check?: boolean },
) => Promise<Result<{ change?: MadeChange; waits?: true; warnings?: string[] }>>

/**
 * What putting a page back asks of where it goes, besides the right to restore: asked by every
 * way of restoring, and as its change is published. `_back`: to where it was.
 */
export const restoringAsks = (_back: boolean): WriteKind => 'intoTarget'

export const NO_PLACE = 'The restore target does not exist or is in the recycle bin.'

/** Whether a person may restore something to `to`, the keys down to it. Pure. */
export function mayRestore(
  principal: ContentPrincipal,
  kind: RestoredKind,
  to: readonly string[] | 'root',
  back: boolean,
): boolean {
  if (kind === 'media') return mayChangeMedia(principal, 'bin')
  if (kind !== 'document')
    return mayInLibrary(principal, 'restore') && withinLibrary(principal, 'bin')
  return (
    mayAt(principal, WRITE_VERBS.restore, 'bin') &&
    mayAt(principal, WRITE_VERBS[restoringAsks(back)], to)
  )
}

/** Whether a pending change takes something out of the recycle bin. Pure. */
export const outOfTheBin = (pending: Pick<WorkspacePending, 'kind' | 'baseParentId'>): boolean =>
  pending.kind === 'move' && pending.baseParentId !== null && BINS.includes(pending.baseParentId)

/** What a change restores, where its plan holds that and nothing else. Pure. */
export function restoreHeld(
  change: { changeOnly?: boolean; takesDown?: unknown; stagedChanges?: readonly unknown[] | null },
  plan: Pick<MergePlan, 'pages' | 'pending'>,
): WorkspacePending | undefined {
  if (!change.changeOnly || change.takesDown || change.stagedChanges?.length) return undefined
  const [only, ...more] = plan.pending
  if (!only || more.length + plan.pages.length > 0) return undefined
  return outOfTheBin(only.pending) ? only.pending : undefined
}
