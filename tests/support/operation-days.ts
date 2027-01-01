/**
 * Story 1152: the days of the recycle bin pass on a site, as a step of a sequence: what is in the
 * bin then goes, and nothing else is as it was not.
 */
import { normaliseUuid } from '@crombolo/core'
import type { State } from './operation-rules.ts'
import type { OperationsSite } from './workspace-operations.ts'

const DAY = 86_400_000

/** The step, as it is printed and kept: `published: the days pass`. */
export const DAYS_PASS = 'the days pass'

/** What is in the bin with something an open workspace has edited, all of it (story 1329), by key. */
export async function keptByWork({ db }: Pick<OperationsSite, 'db'>): Promise<Set<string>> {
  const open = new Set(
    (await db.q.selectFrom('workspace').select('id').where('state', '=', 'open').execute()).map(
      ({ id }) => Number(id),
    ),
  )
  const among = <T extends { workspace_id: unknown }>(rows: readonly T[]) =>
    rows.filter((row) => open.has(Number(row.workspace_id)))
  const edited = among(
    await db.q.selectFrom('workspace_document').select(['workspace_id', 'node_id']).execute(),
  )
  const pending = among(
    await db.q
      .selectFrom('workspace_pending')
      .select(['workspace_id', 'node_id', 'kind'])
      .execute(),
  )
  const at = (row: { workspace_id: unknown; node_id: unknown }) =>
    `${row.workspace_id}:${row.node_id}`
  const going = new Set(
    pending.filter(({ kind }) => kind === 'trash' || kind === 'delete').map((row) => at(row)),
  )
  const moved = pending.filter((row) => row.kind === 'move' && !going.has(at(row)))
  const works = new Set([...edited, ...moved].map((row) => Number(row.node_id)))
  const binned = await db.q
    .selectFrom('node')
    .select(['id', 'unique_id', 'path'])
    .where('path', 'like', '-1,-2%')
    .where('workspace_id', 'is', null)
    .execute()
  const topOf = ({ path }: { path: unknown }) => String(path).split(',')[2]
  const tops = new Set(binned.filter(({ id }) => works.has(Number(id))).map(topOf))
  return new Set(
    binned
      .filter((node) => topOf(node) !== undefined && tops.has(topOf(node)))
      .map((node) => normaliseUuid(String(node.unique_id))),
  )
}

/** Has them pass; what is said is what was due and stayed, but what is to stay. */
export async function daysPass(
  s: OperationsSite,
  stays: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const { passed } = await s.h.server.jobs.runBinExpiry(new Date(Date.now() + 31 * DAY))
  return passed
    .filter((key) => !stays.has(normaliseUuid(key)))
    .map((key) => `${key} stayed in the bin past its days`)
}

/** Main as it is to be after it. Pure. */
export const emptied = (state: State, stays: ReadonlySet<string> = new Set()): State =>
  new Map([...state].filter(([key, item]) => !item.binned || stays.has(key)))
