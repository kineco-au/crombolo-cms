/**
 * Story 684: a write to Main of a media or Library item that a workflow's kind covers is made
 * in a workspace. The operations ask one gate before each write; the server answers it by the
 * workflows naming the kind (`kinds-in-main.ts`).
 */
import type { MediaActor } from './actor.ts'
import type { Refusal } from './operations.ts'

/** What a write does to an item of a kind, as the gate reads it. */
export type KindDoing = 'make' | 'change' | 'move' | 'delete'

/** A write to Main of one item of a kind. */
export interface KindWrite {
  key: string | null
  /** Its name, where the write knows it; the gate reads it otherwise. */
  name?: string
  does: KindDoing
  /** Story 716: a save that keeps a draft, which an administrator's plain Save may keep in Main. */
  draft?: boolean
  /** Story 845: asked whether it would be taken, writing nothing, so there is nothing to record. */
  checkOnly?: boolean
}

/** The gate's answer: refused, or allowed with what follows a write it let past its workflows. */
export type KindGateAnswer = { refusal: Refusal } | { after(): Promise<void> } | undefined

/** The gate a kind's operations ask before writing to Main. */
export type KindGate = (actor: MediaActor, write: KindWrite) => Promise<KindGateAnswer>

/** How each write method's arguments read as a write, or undefined where it is not asked. */
export type KindWriteTable = Record<string, (...args: never[]) => KindWrite | undefined>

/**
 * The operations with each write in the table asked of the gate first; a refused write does
 * nothing, and one let past its workflows is recorded once it is done.
 */
export function guardedByKind<T extends object>(
  operations: T,
  table: KindWriteTable,
  gate: KindGate | undefined,
): T {
  if (!gate) return operations
  const guarded = { ...operations } as Record<string, unknown>
  for (const [name, read] of Object.entries(table)) {
    const run = guarded[name] as
      | ((actor: MediaActor, ...rest: unknown[]) => Promise<unknown>)
      | undefined
    if (typeof run !== 'function') continue
    guarded[name] = async (actor: MediaActor, ...rest: unknown[]) => {
      const write = (read as (...args: unknown[]) => KindWrite | undefined)(...rest)
      const answer = write ? await gate(actor, write) : undefined
      if (answer && 'refusal' in answer) return answer.refusal
      const result = (await run(actor, ...rest)) as { ok?: boolean }
      if (answer && result?.ok && !write?.checkOnly) await answer.after()
      return result
    }
  }
  return guarded as T
}
