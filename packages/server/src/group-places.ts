/** Where a group starts and who owns it, as a change to them leaves them (story 356). Pure. */
import { ADMIN_GROUP_ALIAS, isRemotePermission, normaliseUuid } from '@crombolo/core'
import type { GroupStartNode, StartNodeTree, UserGroupRecord } from '@crombolo/data'
import type { PlaceField } from './user-admin.ts'

/** A place change with its pages, folders and groups found, as keys. */
export interface FoundPlaces {
  starts: Partial<Record<StartNodeTree, GroupStartNode>>
  sharedFields?: boolean
  addOwners: readonly string[]
  removeOwners: readonly string[]
}

export const PLACE_OF: Record<StartNodeTree, PlaceField> = {
  document: 'content',
  media: 'media',
  element: 'library',
  blueprint: 'blueprints',
}

type Placeable = Pick<UserGroupRecord, 'startNodes' | 'sharedFields' | 'owners'>

/** A group's places as a change leaves them, and which of them differ. */
export function placedAs(
  group: Placeable,
  found: FoundPlaces,
): { places: Placeable; changed: PlaceField[] } {
  const changed: PlaceField[] = []
  const startNodes = { ...group.startNodes }
  for (const tree of Object.keys(PLACE_OF) as StartNodeTree[]) {
    const next = found.starts[tree]
    if (!next) continue
    const was = group.startNodes[tree]
    if (next.root !== was.root || (next.key ?? null) !== (was.key ?? null))
      changed.push(PLACE_OF[tree])
    startNodes[tree] = next
  }
  const sharedFields = found.sharedFields ?? group.sharedFields
  if (sharedFields !== group.sharedFields) changed.push('sharedFields')
  const removing = new Set(found.removeOwners)
  const had = group.owners.map(normaliseUuid)
  const owners = [
    ...had.filter((k) => !removing.has(k)),
    ...[...new Set(found.addOwners)].filter((k) => !had.includes(k) && !removing.has(k)),
  ]
  if (owners.length !== had.length || owners.some((k) => !had.includes(k))) changed.push('owners')
  return { places: { startNodes, sharedFields, owners }, changed }
}

/** Only the administrators group and a group holding a remote permission may not have owners. */
export const mayBeOwned = (alias: string, permissions: readonly string[]): boolean =>
  alias.toLowerCase() !== ADMIN_GROUP_ALIAS.toLowerCase() && !permissions.some(isRemotePermission)
