/**
 * What a user group is, and what a change to one makes of it, decided from the groups the site's
 * files declare and those its database has (stories 251 and 1255). The command line in a site's
 * folder and a hosted site's routes ask the same questions here. Pure.
 */
import { ADMIN_GROUP_ALIAS, reviewsAlone } from '@crombolo/core'
import type { UserGroupRecord } from '@crombolo/data'
import { type SchemaUserGroup, type UserGroupChanges, updateUserGroup } from '@crombolo/schema'
import { type GroupPlace, type GroupPlaceChange, UserAdminError } from './user-admin.ts'

/** The groups the site's files declare, and the database's with how many people are in each. */
export interface GroupsHere {
  own: readonly SchemaUserGroup[]
  database: ReadonlyArray<{ group: UserGroupRecord; users: number }>
}

export interface GroupListed {
  alias: string
  name: string
  source: 'site' | 'back office'
  users: number | null
}

export interface GroupShown extends Omit<SchemaUserGroup, 'sharedFields'> {
  source: 'site' | 'back office'
  users: number | null
  startsAt: Pick<GroupPlace, 'content' | 'media' | 'library' | 'blueprints'> | null
  sharedFields: boolean | null
  owners: string[]
  ownersKeptIn: 'file' | 'database'
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const isAdmins = (alias: string) => same(alias, ADMIN_GROUP_ALIAS)
const ownOf = (here: GroupsHere, alias: string) => here.own.find((g) => same(g.alias, alias))
const recordOf = (here: GroupsHere, alias: string) =>
  here.database.find((d) => same(d.group.alias, alias))

const noGroup = (alias: string) =>
  new UserAdminError(
    'not_found',
    `There is no user group "${alias}".`,
    '`crombolo users groups list` lists them.',
  )

/** Old verbs the starter groups are seeded with: they allow nothing, and no file may name them. */
const EMPTY_VERBS: ReadonlySet<string> = new Set([':', '5', '7', 'T'])

/** A group as the site's files would declare it, from the database's record of it. */
export const asDeclared = (record: UserGroupRecord): SchemaUserGroup => ({
  alias: record.alias,
  name: record.name,
  ...(record.description ? { description: record.description } : {}),
  ...(record.icon ? { icon: record.icon } : {}),
  sections: [...record.sections],
  permissions: record.permissions.filter((verb) => !EMPTY_VERBS.has(verb)),
  languages: record.hasAccessToAllLanguages ? 'all' : [...record.languages],
})

export function groupsListed(here: GroupsHere): GroupListed[] {
  return [
    ...here.own.map((g) => ({
      alias: g.alias,
      name: g.name,
      source: 'site' as const,
      users: recordOf(here, g.alias)?.users ?? null,
    })),
    ...here.database
      .filter((d) => !ownOf(here, d.group.alias))
      .map((d) => ({
        alias: d.group.alias,
        name: d.group.name,
        source: 'back office' as const,
        users: d.users,
      })),
  ].sort((a, b) => a.alias.localeCompare(b.alias))
}

/** One group; `place` is where the database has it start. */
export function groupShown(
  here: GroupsHere,
  alias: string,
  place: GroupPlace | undefined,
): GroupShown {
  const own = ownOf(here, alias)
  const record = recordOf(here, alias)
  const group = own ?? (record ? asDeclared(record.group) : undefined)
  if (!group) throw noGroup(alias)
  return {
    ...group,
    source: own ? 'site' : 'back office',
    users: record?.users ?? null,
    startsAt: place
      ? {
          content: place.content,
          media: place.media,
          library: place.library,
          blueprints: place.blueprints,
        }
      : null,
    sharedFields: own?.sharedFields ?? place?.sharedFields ?? null,
    owners: own?.owners ?? place?.owners ?? [],
    // Owners are the file's when it names them, as the group screen keeps them (story 302).
    ownersKeptIn: own?.owners !== undefined ? 'file' : 'database',
  }
}

/** One of the site's own groups; one made in the back office is refused, saying how to make it the site's. */
export function ownGroupOf(here: GroupsHere, alias: string): SchemaUserGroup {
  if (isAdmins(alias))
    throw new UserAdminError('refused', 'The administrators group is not changed here.')
  const own = ownOf(here, alias)
  if (own) return own
  if (recordOf(here, alias))
    throw new UserAdminError(
      'refused',
      `"${alias}" was made in the back office, so it is not changed here.`,
      `\`crombolo users groups export ${alias}\` makes it one of the site's, and then the CLI changes it.`,
    )
  throw noGroup(alias)
}

/** Refuses a group that would review form entries without seeing their sensitive answers (story 854). */
export function refuseLoneReviewer(group: SchemaUserGroup): void {
  if (reviewsAlone(group.permissions, [group]))
    throw new UserAdminError(
      'refused',
      'Nothing was changed: form-entries:manage needs form-entries:sensitive too.',
    )
}

/** Refuses a new group whose alias is taken. */
export function groupToMake(here: GroupsHere, group: SchemaUserGroup): SchemaUserGroup {
  if (isAdmins(group.alias))
    throw new UserAdminError('refused', 'The administrators group stays with each environment.')
  if (ownOf(here, group.alias))
    throw new UserAdminError('conflict', `The site already has a user group "${group.alias}".`)
  if (recordOf(here, group.alias))
    throw new UserAdminError(
      'conflict',
      `"${group.alias}" was made in the back office.`,
      `\`crombolo users groups export ${group.alias}\` makes it one of the site's.`,
    )
  refuseLoneReviewer(group)
  return group
}

/** The database's group as the file that makes it one of the site's own. */
export function groupToExport(here: GroupsHere, alias: string): SchemaUserGroup {
  if (isAdmins(alias))
    throw new UserAdminError('refused', 'The administrators group stays with each environment.')
  if (ownOf(here, alias))
    throw new UserAdminError('conflict', `"${alias}" is already one of the site's own groups.`)
  const found = recordOf(here, alias)
  if (!found)
    throw new UserAdminError(
      'not_found',
      `There is no user group "${alias}" on this site's database.`,
      '`crombolo users groups list` lists them.',
    )
  return asDeclared(found.group)
}

/** A blueprint start as a group's file names it: `all`, `none`, or a folder's path. */
export const blueprintsInFile = (ref: string): string => {
  const plain = ref.trim()
  if (plain.toLowerCase() === 'root') return 'all'
  return plain.toLowerCase() === 'none' ? 'none' : plain.replace(/^\/+|\/+$/g, '')
}

/**
 * What of a place change is the group's file's, and what the database's: owners, shared fields
 * and blueprints are the file's where it names them (stories 277 and 302), the rest never.
 */
export function placesKept(
  declared: SchemaUserGroup | undefined,
  place: GroupPlaceChange,
): { inFile: GroupPlaceChange; database: GroupPlaceChange } {
  const inFile: GroupPlaceChange = {}
  const database: GroupPlaceChange = { ...place }
  const take = <K extends keyof GroupPlaceChange>(field: K) => {
    if (place[field] === undefined) return
    inFile[field] = place[field]
    delete database[field]
  }
  if (declared?.owners !== undefined) {
    take('addOwners')
    take('removeOwners')
  }
  if (declared?.sharedFields !== undefined) take('sharedFields')
  if (declared?.blueprints !== undefined) take('blueprints')
  return { inFile, database }
}

export interface GroupChanged {
  was: SchemaUserGroup
  next: SchemaUserGroup
  /** What of the place asked for is the file's, and the database's. */
  inFile: GroupPlaceChange
  database: GroupPlaceChange
  /** The fields of the file that differ. */
  changed: string[]
}

const FIELDS = [
  'name',
  'description',
  'icon',
  'sections',
  'permissions',
  'languages',
  'owners',
  'sharedFields',
  'blueprints',
] as const satisfies ReadonlyArray<keyof SchemaUserGroup>

/** One of the site's own groups as a change leaves it. */
export function groupToChange(
  here: GroupsHere,
  alias: string,
  changes: UserGroupChanges,
  place: GroupPlaceChange = {},
): GroupChanged {
  const was = ownGroupOf(here, alias)
  const { inFile, database } = placesKept(was, place)
  const result = updateUserGroup(was, {
    ...changes,
    addOwners: inFile.addOwners,
    removeOwners: inFile.removeOwners,
    sharedFields: inFile.sharedFields,
    ...(inFile.blueprints !== undefined ? { blueprints: blueprintsInFile(inFile.blueprints) } : {}),
  })
  if (!result.ok) throw new UserAdminError('refused', `Nothing was changed: ${result.reason}.`)
  const next = result.group
  refuseLoneReviewer(next)
  return {
    was,
    next,
    inFile,
    database,
    changed: FIELDS.filter((f) => JSON.stringify(was[f]) !== JSON.stringify(next[f])),
  }
}

/** The group to remove, and the one its people go to; refused while people are in it and none is named. */
export function groupToRemove(
  here: GroupsHere,
  alias: string,
  moveTo: string | undefined,
): { group: SchemaUserGroup; users: number; to: string | undefined } {
  const group = ownGroupOf(here, alias)
  const users = recordOf(here, group.alias)?.users ?? 0
  if (users > 0 && !moveTo)
    throw new UserAdminError(
      'refused',
      `"${group.alias}" has ${users} user(s), so it was not removed.`,
      'Name the group they go to with --move-users-to <group>.',
    )
  const target = moveTo === undefined ? undefined : recordOf(here, moveTo)
  if (moveTo !== undefined && !target)
    throw new UserAdminError('not_found', `There is no group "${moveTo}" to move its users to.`)
  if (target && same(target.group.alias, group.alias))
    throw new UserAdminError(
      'refused',
      'Its users go to another group: name one with --move-users-to.',
    )
  const owned = here.own.filter(
    (g) => g !== group && (g.owners ?? []).some((owner) => same(owner, group.alias)),
  )
  if (owned.length > 0)
    throw new UserAdminError(
      'refused',
      `"${group.alias}" owns ${owned.map((g) => `"${g.alias}"`).join(', ')}, so it was not removed.`,
      `\`crombolo users groups update ${owned[0]?.alias} --remove-owner ${group.alias}\` first.`,
    )
  return { group, users, to: target?.group.alias }
}

/** Refuses languages the site does not have. */
export function refuseUnknownLanguages(group: SchemaUserGroup, languages: readonly string[]): void {
  const unknown =
    group.languages === 'all' ? [] : group.languages.filter((l) => !languages.includes(l))
  if (unknown.length > 0)
    throw new UserAdminError(
      'refused',
      `Nothing was changed: the site has no language ${unknown.join(', ')}.`,
      '`crombolo languages list` lists them.',
    )
}
