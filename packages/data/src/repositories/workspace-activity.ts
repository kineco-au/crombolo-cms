/** Story 968: when anyone last worked in a workspace. docs/changes.md, "Pending workspaces". */
import { afterCommit } from '../after-commit.ts'
import { ambient } from '../ambient.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { ensureKeyValue, readKeyValue } from '../migrations.ts'

/** Work is dated to the minute, so a run of saves is one more write. */
const DATED_WITHIN_MS = 60_000

/** The workspaces each open transaction dates once it commits. */
const dated = new WeakMap<object, Set<number>>()

/** Dates the work done in an open workspace, once what does it has committed. */
export async function workedIn(db: Db, id: number): Promise<void> {
  const store = ambient.getStore()
  if (store?.tx) {
    const held = dated.get(store) ?? new Set<number>()
    dated.set(store, held)
    if (held.has(id)) return
    held.add(id)
  }
  await afterCommit(db, async (own) => {
    const now = new Date()
    await own.q
      .updateTable('workspace')
      .set({ updated_at: DbDate.toDb(now) })
      .where('id', '=', id)
      .where('state', '=', 'open')
      .where('updated_at', '<', DbDate.toDb(new Date(now.getTime() - DATED_WITHIN_MS)))
      .execute()
  })
}

/** When this database began to date all work: a workspace's from before it may have no date. */
export const WORK_DATED_SINCE = 'Crombolo.WorkspaceWorkDatedSince'

/** Kept as a server starts, once. */
export const datingWork = async (db: Db): Promise<void> => {
  await ensureKeyValue(db, WORK_DATED_SINCE, () => new Date().toISOString())
}

/**
 * When anyone last worked in each of these open workspaces, by id. One that holds something from
 * before work was dated, which nothing says the time of, counts as worked in until then.
 */
export async function lastWorkedIn(
  db: Db,
  workspaces: ReadonlyArray<{ id: number; createdAt: Date; updatedAt: Date }>,
): Promise<Map<number, Date>> {
  if (workspaces.length === 0) return new Map()
  const ids = workspaces.map((w) => w.id)
  const written = new Map<number, number>()
  const note = (id: unknown, at: unknown) => {
    const time = DbDate.fromDb(at)?.getTime() ?? 0
    if (time > (written.get(Number(id)) ?? 0)) written.set(Number(id), time)
  }
  for (const row of await db.q
    .selectFrom('content_version')
    .select(['workspace_id', (eb) => eb.fn.max('version_date').as('at')])
    .where('workspace_id', 'in', ids)
    .groupBy('workspace_id')
    .execute())
    note(row.workspace_id, row.at)
  for (const row of await db.q
    .selectFrom('workspace_pending')
    .select(['workspace_id', (eb) => eb.fn.max('recorded_at').as('at')])
    .where('workspace_id', 'in', ids)
    // What Main did to what it changed: nobody was in it.
    .where('kind', 'not in', ['gone', 'orphaned'])
    .groupBy('workspace_id')
    .execute())
    note(row.workspace_id, row.at)
  const since = new Date((await readKeyValue(db, WORK_DATED_SINCE)) ?? 0)
  const undated = new Set(
    workspaces.some((w) => w.createdAt < since)
      ? [
          ...(await db.q
            .selectFrom('workspace_file')
            .select('workspace_id')
            .distinct()
            .where('workspace_id', 'in', ids)
            .where((eb) =>
              eb.or([
                eb('base_hash', 'is', null),
                eb('hash', 'is', null),
                eb('base_hash', '!=', eb.ref('hash')),
              ]),
            )
            .execute()),
          ...(await db.q
            .selectFrom('workspace_document as d')
            .select('d.workspace_id')
            .distinct()
            .where('d.workspace_id', 'in', ids)
            .where((eb) =>
              eb.or([
                eb('d.access', 'is not', null),
                // Taken down with nothing written.
                eb.not(
                  eb.exists(
                    eb
                      .selectFrom('content_version as v')
                      .select('v.id')
                      .whereRef('v.workspace_id', '=', 'd.workspace_id')
                      .whereRef('v.node_id', '=', 'd.node_id'),
                  ),
                ),
              ]),
            )
            .execute()),
        ].map((row) => Number(row.workspace_id))
      : [],
  )
  return new Map(
    workspaces.map((w) => [
      w.id,
      new Date(
        Math.max(
          w.updatedAt.getTime(),
          written.get(w.id) ?? 0,
          w.createdAt < since && undated.has(w.id) ? since.getTime() : 0,
        ),
      ),
    ]),
  )
}
