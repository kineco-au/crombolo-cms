/** Story 947: whose children a change's order is of, for each tree that has an order of its own. */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from './database.ts'
import type { ContentKind } from './repositories/documents.ts'
import { NodeRepository, type NodeRow } from './repositories/nodes.ts'

/** The kinds whose siblings stand in an order somebody gave. Folders and blueprints are listed by name. */
export type OrderedKind = Extract<ContentKind, 'document' | 'media' | 'element'>

export const isOrdered = (kind: string): kind is OrderedKind =>
  kind === 'document' || kind === 'media' || kind === 'element'

/**
 * What names a parent's children in a change: its key, and at the top level the tree's own object
 * type. Pages' top level is null, as it was before the others had one, so an earlier release
 * finds no such parent and leaves the order alone.
 */
export function orderedUnder(kind: string, parentKey: string | null): string | null {
  if (parentKey) return normaliseUuid(parentKey)
  return kind === 'media' ? ObjectTypes.Media : kind === 'element' ? ObjectTypes.Element : null
}

const HOLDS: Record<string, OrderedKind> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.ElementContainer]: 'element',
}

/** The tree an item is ordered in; none for a folder, which is listed by name. */
export const orderedKindOf = (node: Pick<NodeRow, 'objectType'>): OrderedKind | undefined =>
  node.objectType === ObjectTypes.Element || node.objectType === ObjectTypes.WorkspaceElement
    ? 'element'
    : node.objectType === ObjectTypes.ElementContainer
      ? undefined
      : HOLDS[node.objectType ?? '']

/** The tree and parent `orderedUnder` named; none where the parent is not there. */
export async function orderPlace(
  db: Db,
  under: string | null,
): Promise<{ kind: OrderedKind; parentKey: string | null } | undefined> {
  if (under === null) return { kind: 'document', parentKey: null }
  const key = normaliseUuid(under)
  for (const kind of ['media', 'element'] as const)
    if (key === orderedUnder(kind, null)) return { kind, parentKey: null }
  const parent = await new NodeRepository(db).byKey(key)
  const kind = parent && HOLDS[parent.objectType ?? '']
  return kind && { kind, parentKey: key }
}
