/** Story 984: where an item here goes, by one rule for an import to Main and one staged. */
import { normaliseUuid, threeWay } from '@crombolo/core'
import { type AppliedState, type Db, DbDate, inChunks, PLACE_PREFIX } from '@crombolo/data'

/** `unsaid` where no import has recorded one to compare with. */
export type PlaceSide = 'same' | 'take' | 'keep' | 'ask' | 'unsaid'

/** The place an item has here and in the file, against the one the last import gave it. Pure. */
export function placeSide(
  here: string | null,
  file: string | null,
  base: Pick<AppliedState, 'parent'> | undefined,
  /** An earlier release put it at the top level in place of there. */
  misplaced = false,
): PlaceSide {
  if (here === file) return 'same'
  if (misplaced) return 'take'
  return base ? threeWay(here, file, { value: base.parent }) : 'unsaid'
}

/** The same of its order among its siblings, by the numbers each side gives it. Pure. */
export function orderSide(
  here: number,
  file: number,
  base: Pick<AppliedState, 'sortOrder' | 'bundleSortOrder'> | undefined,
): Exclude<PlaceSide, 'ask'> {
  if (!base) return 'unsaid'
  if (here !== base.sortOrder) return 'keep'
  return file !== base.bundleSortOrder ? 'take' : 'same'
}

/** Whether an item may be one an earlier release put at the top level, though its parent was here. Pure. */
export const maybeMisplaced = (
  here: string | null,
  file: string | null,
  base: Pick<AppliedState, 'parent'> | undefined,
): boolean => here === null && file !== null && base?.parent === file

/**
 * Of those, the ones an import made and nobody has moved since. Before 0.117.0 an import made a new
 * item at the top level where its parent was here and not in the file. One is left out where
 * the log no longer goes back to then.
 */
export async function misplacedByImport(db: Db, keys: readonly string[]): Promise<Set<string>> {
  const made = new Map<string, Date>()
  for (const some of inChunks(keys.map(normaliseUuid)))
    for (const row of await db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .select(['c.node_key', 'r.started_at'])
      .where('c.node_key', 'in', some)
      .where('c.action', '=', 'create')
      .where('r.direction', '=', 'import')
      .execute()) {
      const key = normaliseUuid(String(row.node_key))
      const at = DbDate.fromDb(row.started_at) as Date
      if (!made.has(key) || (made.get(key) as Date) < at) made.set(key, at)
    }
  const out = new Set<string>()
  if (made.size === 0) return out
  const first = await db.q
    .selectFrom('audit_entry')
    .select('occurred_at')
    .orderBy('occurred_at')
    .limit(1)
    .executeTakeFirst()
  const reaches = DbDate.fromDb(first?.occurred_at)
  for (const [key, at] of made) {
    if (!reaches || reaches > at) continue
    const since = DbDate.toDb(at)
    const logged = await db.q
      .selectFrom('audit_entry')
      .select('id')
      .where('entity_key', '=', key)
      .where('action', 'in', ['Move', 'Restore'])
      .where('occurred_at', '>=', since)
      .limit(1)
      .executeTakeFirst()
    const recorded = await db.q
      .selectFrom('change_item as i')
      .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
      .select('i.id')
      .where('i.path', '=', `${PLACE_PREFIX}${key}`)
      .where((eb) => eb.or([eb('r.started_at', '>=', since), eb('r.finished_at', '>=', since)]))
      .limit(1)
      .executeTakeFirst()
    if (!logged && !recorded) out.add(key)
  }
  return out
}

/** Story 1022: of some items, those an import made that was undone since. */
export async function madeAndUndone(db: Db, keys: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const some of inChunks(keys.map(normaliseUuid)))
    for (const row of await db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .select('c.node_key')
      .distinct()
      .where('c.node_key', 'in', some)
      .where('c.action', '=', 'create')
      .where('r.direction', '=', 'import')
      .where('r.status', '=', 'reverted')
      .execute())
      out.add(normaliseUuid(String(row.node_key)))
  return out
}

/** Of some items, those somebody has moved in Main since a time, by the audit log. */
export async function movedSince(
  db: Db,
  keys: readonly string[],
  at: Date,
  actions: ReadonlyArray<'Move' | 'Restore'> = ['Move', 'Restore'],
): Promise<Set<string>> {
  const out = new Set<string>()
  for (const some of inChunks(keys.map(normaliseUuid)))
    for (const row of await db.q
      .selectFrom('audit_entry')
      .select('entity_key')
      .distinct()
      .where('entity_key', 'in', some)
      .where('action', 'in', [...actions])
      .where('occurred_at', '>', DbDate.toDb(at))
      .where((eb) =>
        eb.or([eb('detail', 'is', null), eb('detail', 'not like', 'In the workspace "%')]),
      )
      .execute())
      out.add(normaliseUuid(String(row.entity_key)))
  return out
}

const said = (name: string | null) => (name === null ? 'at the top level' : `under "${name}"`)

/** An item whose parent is neither here nor brought, as it is named to a person. Pure. */
export const topLevelWords = (name: string): string =>
  `"${name}" goes to the top level, as what it belongs under is not here and not brought.`
/** One left where it is, though the file has it elsewhere. Pure. */
export const placeLeftWords = (
  name: string,
  here: string | null,
  file: string | null,
  /** Whether what the file has it under is there to go to. */
  there: boolean,
): string =>
  `"${name}" is ${said(here)} here, and ${said(file)} in the bundle. ${there ? 'No import put it here, so it stays.' : 'That is not here and not brought, so it stays.'}`
/** One moved here since the last import, and not in the file. Pure. */
export const movedHereWords = (name: string): string =>
  `"${name}" was moved here since it was last imported, and stays where it is.`
/** An order somebody gave since the last import, and not in the file. Pure. */
export const orderHereWords = (above: string | null): string =>
  `What is ${above === null ? 'at the top level' : `under "${above}"`} was put in order here since it was last imported, and stays in that order.`
/** One a staged import passes over. Pure. */
export const inBinWords = (name: string, under?: string): string =>
  under === undefined
    ? `"${name}" is in the recycle bin here, so it was left out. Restore it first to bring it.`
    : `"${name}" was left out, as "${under}" above it is in the recycle bin here.`
