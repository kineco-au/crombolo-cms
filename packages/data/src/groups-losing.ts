/**
 * What each user group no longer gives since story 854: *Types and forms* and *Approvals* are
 * no areas, and form entries are reviewed only with their sensitive answers. Nothing is given
 * in their place, so an upgrade names each group and what it loses. docs/permissions.md.
 */
import {
  ADMIN_GROUP_ALIAS,
  currentArea,
  currentVerb,
  droppedArea,
  normaliseUuid,
  reviewsAlone,
} from '@crombolo/core'
import type { Db } from './database.ts'
import { tableNamesMigration } from './schema/table-names.ts'

export interface GroupLosing {
  group: string
  loses: string[]
}

/** Whether an upgrade running these steps comes from a release before story 854. */
export const losesAreas = (pending: readonly string[]): boolean =>
  pending.includes(tableNamesMigration.name)

export async function groupsLosing(db: Db): Promise<GroupLosing[]> {
  const groups = await db.q
    .selectFrom('user_group')
    .select(['id', 'key', 'alias', 'name'])
    .orderBy('id')
    .execute()
  const sections = await db.q
    .selectFrom('user_group_section')
    .select(['user_group_id', 'app_alias'])
    .execute()
  const verbs = await db.q
    .selectFrom('user_group_permission')
    .select(['user_group_key', 'permission'])
    .execute()
  return groups.flatMap((group) => {
    const alias = String(group.alias)
    if (alias === ADMIN_GROUP_ALIAS) return []
    const areas = new Set(
      sections
        .filter((s) => Number(s.user_group_id) === Number(group.id))
        .map((s) => droppedArea(String(s.app_alias)) ?? currentArea(String(s.app_alias))),
    )
    const held = verbs
      .filter((v) => normaliseUuid(String(v.user_group_key)) === normaliseUuid(String(group.key)))
      .map((v) => currentVerb(String(v.permission)))
    const loses = [
      areas.has('types') && !areas.has('code') ? 'types and forms, which need Code' : '',
      areas.has('types') && !areas.has('members') ? 'member types, which need Members' : '',
      areas.has('approvals') ? "approval requests that don't involve its people" : '',
      reviewsAlone(held, [{ alias }])
        ? 'approving, rejecting and deleting form entries, which need seeing sensitive answers'
        : '',
    ].filter(Boolean)
    return loses.length > 0 ? [{ group: String(group.name ?? alias), loses }] : []
  })
}

export const groupLosingSays = ({ group, loses }: GroupLosing): string =>
  `the group "${group}" loses ${loses.join('; ')}`
