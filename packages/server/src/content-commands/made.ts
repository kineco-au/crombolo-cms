/**
 * A key whoever asks chose for what they make, so that a request sent again after its answer was
 * lost makes one thing. Only what they made themselves, where and as they ask for it now, is
 * answered as made; anything else with the key is refused in the same words, whatever it is.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, SystemNodes } from '@crombolo/core'
import { type Db, isOfType, looksLikeKey, NodeRepository } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import type { Place } from './asked.ts'
import { reachOf } from './reach.ts'

export interface Making {
  objectType: string
  contentTypeKey: string
  /** Null at the top. */
  parentKey: string | null
  /** Where, as `madeIn` says it. */
  workspace?: number
}

/** The place something is made in: a workspace still to be opened holds nothing, so 0. */
export const madeIn = (place: Place): number | undefined =>
  place.workspace?.id ?? (place.name === null ? undefined : 0)

const taken = () => new CommandRefusal('refused', 'Nothing was made: that key is taken.')

/** Random, as a request makes one; any other is a place's, which only that place is made with. */
const RANDOM = /^.{14}4.{4}[89ab]/i

/** The key asked for, checked; `derived` is the one its place gives. */
export function chosenKey(key: string, derived?: string): string {
  if (!looksLikeKey(key)) throw new CommandRefusal('usage', 'The key is not a uuid.')
  const chosen = normaliseUuid(key)
  if (!RANDOM.test(chosen) && (derived === undefined || chosen !== normaliseUuid(derived)))
    throw taken()
  return chosen
}

/** Whether whoever asks made this already with the key; refused where anything else has it. */
export async function madeBefore(
  db: Db,
  person: Principal | undefined,
  key: string,
  making: Making,
): Promise<boolean> {
  const rows = await db.q
    .selectFrom('node')
    .leftJoin('content', 'content.node_id', 'node.id')
    .leftJoin('node as type', 'type.id', 'content.content_type_id')
    .leftJoin('user_account as maker', 'maker.id', 'node.node_user')
    .select(['node.id', 'type.unique_id as type_key', 'maker.key as maker_key'])
    .where('node.unique_id', '=', normaliseUuid(key))
    .execute()
  const [row] = rows
  if (!row) return false
  const { workspace, parentKey } = making
  const nodes = new NodeRepository(db, { workspace })
  const node = rows.length === 1 ? await nodes.byId(Number(row.id)) : undefined
  const parentId = parentKey ? (await nodes.byKey(parentKey))?.id : SystemNodes.Root
  const same = (a: unknown, b: string | undefined) =>
    typeof a === 'string' && b !== undefined && normaliseUuid(a) === normaliseUuid(b)
  if (
    !node ||
    !person ||
    node.trashed ||
    (node.workspaceId ?? undefined) !== workspace ||
    !isOfType(node, making.objectType, workspace) ||
    node.parentId !== parentId ||
    !same(row.type_key, making.contentTypeKey) ||
    !same(row.maker_key, person.id) ||
    !(await reachOf(db, person, workspace).holds(node))
  )
    throw taken()
  return true
}

/**
 * Made once: not again where `before` says it was, and one that fails is asked about again, as the
 * first request may have made it meanwhile.
 */
export async function makeOnce<T>(before: () => Promise<T | undefined>, make: () => Promise<T>) {
  const made = await before()
  if (made) return made
  try {
    return await make()
  } catch (error) {
    const meanwhile = await before()
    if (meanwhile) return meanwhile
    throw error
  }
}
