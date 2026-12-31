/**
 * Story 1216: what an item had live at a time, where something since took it down: by the first
 * change recorded to it since, and by the audit log for what no change says. docs/changes.md,
 * "Done since a time".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { keptServed, type ServedLanguage } from './served-before.ts'

/** `null` is an item in no language. */
export type LiveLanguage = string | null

export interface LiveEvidence {
  /** What the first change begun since then found live. */
  found?: { at: Date; live: readonly LiveLanguage[] } | undefined
  /** When the log says it was unpublished since then, and no change does. */
  taken: readonly Date[]
  /** When the log says it was unpublished in Main at all. */
  unpublished: readonly Date[]
  /** When each language was published, or found live by a change that was open then. */
  known: ReadonlyArray<{ culture: LiveLanguage; at: Date }>
  /** The languages live now. */
  live: readonly LiveLanguage[]
  /** The oldest the log goes back to. */
  logFrom: Date | undefined
}

/**
 * The languages live at `at`, `unsure` where some of them can't be told, and undefined where
 * nothing says that it was other than now. Pure.
 *
 * The log says that an item was unpublished and not in which language. A language that is down
 * and was live before then was live then too where the log has no unpublish in between; with one,
 * it may have been down already. With nothing live now it was taken down whole, whichever they were.
 */
export function liveAt(at: Date, evidence: LiveEvidence): LiveLanguage[] | 'unsure' | undefined {
  const { found, taken, unpublished, known, logFrom } = evidence
  const live = found?.live ?? evidence.live
  if (!taken.some((when) => when > at && (!found || when < found.at)))
    return found ? [...live] : undefined
  const last = new Map<LiveLanguage, Date>()
  for (const { culture, at: when } of known)
    if (when <= at && !live.includes(culture) && when > (last.get(culture) ?? new Date(0)))
      last.set(culture, when)
  const mayBeDown = (when: Date) =>
    !logFrom || logFrom > when || unpublished.some((down) => down >= when && down <= at)
  if (evidence.live.length > 0 && [...last.values()].some(mayBeDown)) return 'unsure'
  return [...live, ...last.keys()]
}

const isLive = (served: readonly ServedLanguage[]) =>
  served.flatMap((each) => (each.eventId === null ? [] : [each.culture]))

const dateOf = (value: unknown) => DbDate.fromDb(value) ?? new Date(0)

/** What each item's changes found live: the first begun since, and one open then. */
async function foundSince(db: Db, at: Date) {
  const from = DbDate.toDb(at)
  const rows = await db.q
    .selectFrom('content_transfer_change as c')
    .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
    .select(['c.id', 'c.node_key', 'r.started_at'])
    .where((eb) => eb.or([eb('r.started_at', '>', from), eb('r.finished_at', '>', from)]))
    .where('c.kind', 'in', ['document', 'element'])
    .where('c.action', '<>', 'create')
    .orderBy('r.started_at')
    .orderBy('c.id')
    .execute()
  const kept = await keptServed(
    db,
    rows.map((row) => Number(row.id)),
  )
  const found = new Map<string, { at: Date; live: LiveLanguage[] }>()
  const open = new Map<string, { at: Date; live: LiveLanguage[] }>()
  for (const row of rows) {
    const key = normaliseUuid(String(row.node_key))
    const served = kept.get(Number(row.id))
    if (!served) continue
    const started = dateOf(row.started_at)
    if (started <= at) open.set(key, { at: started, live: isLive(served) })
    else if (!found.has(key)) found.set(key, { at: started, live: isLive(served) })
  }
  return { found, open }
}

const IN_WORKSPACE = 'In the workspace "'
/** How the log says who took down what a workspace or a release published, which is a change. */
const BY_PUBLISHING = 'Through publishing '

/** What says so of each item that anything took down since, by key. */
export async function liveEvidenceSince(
  db: Db,
  at: Date,
): Promise<Map<string, Omit<LiveEvidence, 'live'>>> {
  const { found, open } = await foundSince(db, at)
  const unpublishing = () =>
    db.q
      .selectFrom('audit_entry')
      .select(['entity_key', 'entity_type', 'occurred_at', 'detail'])
      .where('action', '=', 'Unpublish')
      .where('entity_type', 'in', ['Document', 'Element'])
      .where((eb) =>
        eb.or([eb('detail', 'is', null), eb('detail', 'not like', `${IN_WORKSPACE}%`)]),
      )
  const add = <T>(to: Map<string, T[]>, key: string, each: T) => {
    const held = to.get(key)
    if (held) held.push(each)
    else to.set(key, [each])
  }
  const taken = new Map<string, Date[]>()
  for (const row of await unpublishing().where('occurred_at', '>', DbDate.toDb(at)).execute()) {
    if (!row.entity_key || row.detail?.startsWith(BY_PUBLISHING)) continue
    const key = normaliseUuid(String(row.entity_key))
    // A page a person takes down by hand is a change of theirs, which says what it found.
    const said = row.entity_type === 'Document' && !row.detail && found.has(key) && !open.has(key)
    if (!said) add(taken, key, dateOf(row.occurred_at))
  }
  const unpublished = new Map<string, Date[]>()
  const known = new Map<string, Array<{ culture: LiveLanguage; at: Date }>>()
  for (const some of inChunks(taken.keys())) {
    for (const row of await unpublishing().where('entity_key', 'in', some).execute())
      add(unpublished, normaliseUuid(String(row.entity_key)), dateOf(row.occurred_at))
    const versions = await db.q
      .selectFrom('content_version as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .leftJoin('content_version_language as vl', 'vl.version_id', 'v.id')
      .leftJoin('language as l', 'l.id', 'vl.language_id')
      .select(['n.unique_id', 'v.version_date', 'l.iso_code'])
      .where('n.unique_id', 'in', some)
      .where('v.workspace_id', 'is', null)
      .where('v.kind', '=', 'publish')
      .execute()
    for (const row of versions)
      add(known, normaliseUuid(String(row.unique_id)), {
        culture: row.iso_code === null ? null : String(row.iso_code),
        at: dateOf(row.version_date),
      })
  }
  for (const [key, was] of open)
    for (const culture of was.live) add(known, key, { culture, at: was.at })
  const oldest = await db.q
    .selectFrom('audit_entry')
    .select((eb) => eb.fn.min('occurred_at').as('at'))
    .executeTakeFirst()
  const logFrom = DbDate.fromDb(oldest?.at)
  return new Map(
    [...new Set([...found.keys(), ...taken.keys()])].map((key) => [
      key,
      {
        found: found.get(key),
        taken: taken.get(key) ?? [],
        unpublished: unpublished.get(key) ?? [],
        known: known.get(key) ?? [],
        logFrom,
      },
    ]),
  )
}
