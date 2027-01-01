/**
 * What only looks at the site, answered while a long write has SQLite's one connection (story
 * 1257): it reads on a read-only connection of its own, so it sees what is committed and can write
 * nothing. What its request would write is written apart from it. docs/data-model.md, "Looking on".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Db } from './database.ts'
import { tellingHeld } from './giving-way.ts'

export interface Look {
  /** The connection whose statements go to `reader` instead. */
  owner: object
  reader: Db
  over: boolean
  /** What is written once it is answered. */
  later: Array<() => void>
  /** What its connection still has to write, each by its name. */
  pending: Map<string, Promise<void>>
  failed(error: unknown): void
}

const looks = new AsyncLocalStorage<Look | undefined>()

export const asLook = <T>(look: Look, run: () => T): T => looks.run(look, run)

/** The look this chain is part of, until it is answered. */
export const lookNow = (): Look | undefined => {
  const look = looks.getStore()
  return look?.over ? undefined : look
}

/**
 * Writes what a look's request would: on the site's own connection, once the look is answered, or
 * with `now` at once. It waits as any write does and never fails the look, and one of the same name
 * still to be written is enough. Outside a look it is just the work.
 */
export function besideLook(
  name: string,
  work: () => Promise<void>,
  { now = false }: { now?: boolean } = {},
): Promise<void> {
  const look = lookNow()
  if (!look) return work()
  const there = look.pending.get(name)
  if (there) return there
  const { promise, resolve } = Promise.withResolvers<void>()
  const run = () =>
    looks.run(undefined, () =>
      tellingHeld(
        () => {},
        () => {
          void work()
            .catch(look.failed)
            .finally(() => {
              look.pending.delete(name)
              resolve()
            })
        },
      ),
    )
  look.pending.set(name, promise)
  if (now) run()
  else look.later.push(run)
  return promise
}
