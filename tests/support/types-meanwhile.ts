/** Stories 1046 and 1069: a type saved by someone else in the middle of what a test runs. */
import { appendSchemaState, type Db, Locks, type NodeSchemaState } from '@crombolo/data'

type Held = Record<string, (...given: never[]) => unknown>

/**
 * Runs `work`, and as it first calls `method` has another take its types in, as a sync does: under
 * the schema's lock, in a transaction of its own. Answers whether they were in before `work` went on.
 */
export async function typesSavedAt<T>(
  db: Db,
  server: NodeSchemaState,
  [on, method]: readonly [object, string],
  work: () => Promise<T>,
): Promise<{ answer: T; meanwhile: boolean }> {
  const held = on as Held
  const was = held[method] as Held[string]
  // Waits here, so that it is no part of the work's own transaction and holds none of its locks.
  const begun = Promise.withResolvers<boolean>()
  let meanwhile: boolean | undefined
  const saved = begun.promise.then(async (go) => {
    if (!go) return
    server.version = `${Number(server.version.split('.')[0]) + 1}.0.0`
    await db.locks.withLock(Locks.Schema, () =>
      db.transaction((tx) =>
        appendSchemaState(tx, {
          version: server.version,
          revision: server.revision,
          status: 'current',
        }),
      ),
    )
  })
  held[method] = async function (this: unknown, ...given: never[]) {
    begun.resolve(true)
    meanwhile ??= await Promise.race([saved.then(() => true), Bun.sleep(1_000).then(() => false)])
    return was.apply(this, given)
  }
  try {
    const answer = await work()
    if (meanwhile === undefined) throw new Error(`${method} was never called`)
    await saved
    return { answer, meanwhile }
  } finally {
    held[method] = was
    begun.resolve(false)
  }
}
