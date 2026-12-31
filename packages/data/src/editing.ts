/**
 * An editor's request (story 1028): each lock it takes on content or on the site's files asks,
 * once it is had, whether this server may write now. docs/operations.md, "Pausing editing".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { LockId } from './locks.ts'

interface Edit {
  /** Throws where this server may not write. */
  mayWrite(): Promise<void>
  /** Answered: what it left running is the server's own work. */
  over?: true
}

const edits = new AsyncLocalStorage<Edit>()

export async function asEdit<T>(mayWrite: Edit['mayWrite'], work: () => Promise<T>): Promise<T> {
  const edit: Edit = { mayWrite }
  try {
    return await edits.run(edit, work)
  } finally {
    edit.over = true
  }
}

/** The request under way is no edit, so nothing it does is asked about. */
export function noEdit(): void {
  const edit = edits.getStore()
  if (edit) edit.over = true
}

/** Asked before something is begun that would have to be taken away again. */
export async function askedFirst(): Promise<void> {
  const edit = edits.getStore()
  if (edit && !edit.over) await edit.mayWrite()
}

/** The server's own work within a request, as clearing up what a refused one had begun. */
export const asServer = <T>(work: () => Promise<T>): Promise<T> => edits.exit(work)

/** Asked with `lock` had, unless one of `gated` was held before it. */
export async function askedOfEdit(
  lock: LockId,
  before: ReadonlySet<LockId> | undefined,
  gated: readonly LockId[],
): Promise<void> {
  const edit = edits.getStore()
  if (!edit || edit.over || !gated.includes(lock) || gated.some((id) => before?.has(id))) return
  await edit.mayWrite()
}
