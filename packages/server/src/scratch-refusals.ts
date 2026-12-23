/**
 * A real record is never made to refer to a temporary one (story 733, decision 5): a write
 * through Crombolo's own services, or a job, given the key of something only the visit's scratch
 * store has. A developer's own SQL cannot be read. docs/actions.md, "Following a journey".
 */
import { type Db, type ScratchKind, type ScratchPlace, scratchRecords } from '@crombolo/data'
import { listedRecord } from './scratch-listed.ts'

export const temporaryRefusal = (name: string): string =>
  `${name} is a temporary record and can't be saved outside this preview.`

/** What a refusal calls a record whose name in the list does not say which one it is. */
const CALLED: Partial<Record<ScratchKind, string>> = { entry: 'The entry', order: 'The order' }

const KEY = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi
const plain = (key: string) => key.replaceAll('-', '').toLowerCase()

/** The keys a value holds anywhere in it, a `umb://` link's included. Pure. */
export function keysIn(value: unknown): Set<string> {
  let text: string
  try {
    text = JSON.stringify(value) ?? ''
  } catch {
    return new Set()
  }
  return new Set((text.match(KEY) ?? []).map(plain))
}

/**
 * The name of the record in a value that only this visit's store has: a page, member or order
 * it made, or a developer's own whose key is a UUID, since any other key could be ordinary text.
 */
export async function temporaryIn(
  db: Db,
  place: ScratchPlace | undefined,
  value: unknown,
): Promise<string | undefined> {
  if (!place) return undefined
  const keys = keysIn(value)
  if (keys.size === 0) return undefined
  for (const record of await scratchRecords(db, place)) {
    if (record.kind !== 'own' && !(record.data as { made?: boolean }).made) continue
    const listed = listedRecord(record)
    if (keys.has(plain(listed.key))) return CALLED[record.kind] ?? listed.name
  }
  return undefined
}
