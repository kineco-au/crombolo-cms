/**
 * `schema/user-groups/*.ts` — user groups a site declares (story 228): what a
 * group is (its name, sections, permission verbs, languages and owners), never
 * where it starts or who is in it, which each environment's Users section keeps. Strict
 * as the type reader is. `docs/schema-as-code.md`.
 */
import {
  ADMIN_GROUP_ALIAS,
  areaBefore,
  beforeTables,
  currentArea,
  currentVerb,
  type DroppedArea,
  droppedArea,
  isExtensionSectionAlias,
  isRemotePermission,
  KNOWN_PERMISSIONS,
  placesRefusal,
  RETIRED_SECTIONS,
  reviewsAlone,
  SECTION_ALIASES,
  verbBefore,
  withoutLoneReview,
  withoutPrunedPermissions,
} from '@crombolo/core'
import type { ParseResult, Reader, Table } from './reader.ts'

export interface SchemaUserGroup {
  alias: string
  name: string
  description?: string
  icon?: string
  /** Application aliases (`content`), or an extension section's manifest alias. */
  sections: string[]
  permissions: string[]
  /** ISO codes, or every language. */
  languages: string[] | 'all'
  /** The aliases of the groups whose members choose who is in it (story 302). */
  owners?: string[]
  /** Whether it changes what every language of a page shares; unset leaves it to each environment. */
  sharedFields?: boolean
  /** The folder its blueprints start in, `A/B`, or `all` or `none`; unset as above. */
  blueprints?: string
}

const KEYS = [
  'alias',
  'name',
  'description',
  'icon',
  'sections',
  'permissions',
  'languages',
  'owners',
  'shared-fields',
  'blueprints',
]

/** A group from its file's tables, as `userGroup({ … })` is read into. */
export function userGroupFromTable(r: Reader, root: Table): ParseResult<SchemaUserGroup> {
  r.unknown(root, ['user-group'], '')
  const t = r.table(root['user-group'], 'user-group')
  if (!t) {
    r.problem('user-group', 'a [user-group] table is required')
    return { value: undefined, problems: r.problems }
  }
  const path = 'user-group'
  r.unknown(t, KEYS, path)
  const alias = r.str(t, 'alias', path, true) ?? ''
  if (alias.toLowerCase() === ADMIN_GROUP_ALIAS)
    r.problem(
      `${path}.alias`,
      'the administrators group is built in, and a file cannot redefine it',
    )
  // A section that no longer exists is read and dropped, so a file written before
  // still loads.
  const sectionsWritten = r
    .strs(t, 'sections', path)
    .filter((section) => droppedArea(section) || !RETIRED_SECTIONS.has(section))
  // A name from before story 663 is read as the one that replaced it, and one of story 854's as none.
  const sectionsNamed = [...new Set(sectionsWritten.map(currentArea))]
  const sections = sectionsNamed.filter((section) => !droppedArea(section))
  for (const section of sections)
    if (!(section in SECTION_ALIASES) && !isExtensionSectionAlias(section))
      r.problem(
        `${path}.sections`,
        `"${section}" is not a section: one of ${Object.keys(SECTION_ALIASES).join(', ')}, or an extension's section alias`,
      )
  // Story 385: every place under Content needs Content too.
  const withoutContent = placesRefusal(sections)
  if (withoutContent) r.problem(`${path}.sections`, withoutContent)
  // A verb story 338 took out or 663 renamed is read as what replaced it, so a file written before still loads.
  const permissionsWritten = withoutPrunedPermissions(r.strs(t, 'permissions', path), 'as-written')
  const permissionsNamed = withoutPrunedPermissions(permissionsWritten)
  // Reviewing entries needs their sensitive answers (story 854): alone, it is read as reading only.
  const permissions = withoutLoneReview(permissionsNamed, [{ alias }])
  for (const permission of permissions)
    if (!KNOWN_PERMISSIONS.has(permission))
      r.problem(
        `${path}.permissions`,
        `"${permission}" is not a permission verb; \`crombolo users groups permissions --verbs\` lists them`,
      )
  let languages: string[] | 'all' = []
  if (t.languages === 'all') languages = 'all'
  else if (t.languages !== undefined) languages = r.strs(t, 'languages', path)
  const owners = t.owners === undefined ? undefined : r.strs(t, 'owners', path)
  if (owners?.length && permissions.some(isRemotePermission))
    r.problem(
      `${path}.owners`,
      "a group that can move sites or install code is only an administrator's to fill, so it cannot have owners",
    )
  const sharedFields =
    t['shared-fields'] === undefined ? undefined : r.bool(t, 'shared-fields', path, false)
  const blueprints = r.str(t, 'blueprints', path)
  if (blueprints !== undefined && !blueprints.split('/').some((name) => name.trim()))
    r.problem(
      `${path}.blueprints`,
      'is a folder of blueprints, such as "Campaigns", or all or none',
    )
  const description = r.str(t, 'description', path)
  const icon = r.str(t, 'icon', path)
  const value: SchemaUserGroup = {
    alias,
    name: r.str(t, 'name', path, true) ?? '',
    ...(description !== undefined ? { description } : {}),
    ...(icon !== undefined ? { icon } : {}),
    sections,
    permissions,
    languages,
    ...(owners !== undefined ? { owners } : {}),
    ...(sharedFields !== undefined ? { sharedFields } : {}),
    ...(blueprints !== undefined ? { blueprints } : {}),
  }
  if (!same(sections, sectionsWritten) || !same(permissions, permissionsWritten))
    WRITTEN.set(value, { ...value, sections: sectionsWritten, permissions: permissionsWritten })
  if (!same(sections, sectionsNamed) || !same(permissions, permissionsNamed))
    HELD_BEFORE.set(value, { ...value, sections: sectionsNamed, permissions: permissionsNamed })
  return { value: r.problems.length === 0 ? value : undefined, problems: r.problems }
}

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, i) => value === b[i])

const WRITTEN = new WeakMap<SchemaUserGroup, SchemaUserGroup>()
const HELD_BEFORE = new WeakMap<SchemaUserGroup, SchemaUserGroup>()

/** A group with what story 854 drops from its file, as every release before it read it; the group itself when nothing is. */
const withDropped = (group: SchemaUserGroup): SchemaUserGroup => HELD_BEFORE.get(group) ?? group

/** What a group's file names that story 854 took away: areas, and reviewing entries without seeing sensitive answers. */
export function droppedInUserGroup(group: SchemaUserGroup): {
  areas: Array<{ was: string; area: DroppedArea }>
  review: boolean
} {
  const held = withDropped(group)
  return {
    areas: (WRITTEN.get(group) ?? held).sections.flatMap((was) => {
      const area = droppedArea(was)
      return area ? [{ was, area }] : []
    }),
    review: reviewsAlone(held.permissions, [group]),
  }
}

/**
 * A group by the names it had before story 663, which a release before it took the schema's
 * hash over; the group itself when none of its names changed.
 */
export function userGroupAsBefore(now: SchemaUserGroup): SchemaUserGroup {
  const group = withDropped(now)
  const sections = group.sections.map(areaBefore)
  const permissions = group.permissions.map(verbBefore)
  return same(sections, group.sections) && same(permissions, group.permissions)
    ? group
    : { ...group, sections, permissions }
}

/** A group as 0.111 to 0.113 read it, before stories 854 and 855; the group itself when neither changed it. */
export function userGroupBeforeTables(now: SchemaUserGroup): SchemaUserGroup {
  const group = withDropped(now)
  const sections = group.sections.map(beforeTables)
  const permissions = group.permissions.map(beforeTables)
  return same(sections, group.sections) && same(permissions, group.permissions)
    ? group
    : { ...group, sections, permissions }
}

/** The names from before stories 663 and 855 a group's file gives, each with the one that replaced it. */
export function renamedInUserGroup(group: SchemaUserGroup): Array<{ was: string; now: string }> {
  const written = WRITTEN.get(group)
  if (!written) return []
  const out: Array<{ was: string; now: string }> = []
  for (const was of written.sections) {
    const now = currentArea(was)
    if (now !== was && !droppedArea(was)) out.push({ was, now })
  }
  for (const was of written.permissions) {
    const now = currentVerb(was)
    if (now !== was) out.push({ was, now })
  }
  return out
}

const str = (value: string) => JSON.stringify(value)
const list = (values: readonly string[]) => `[${values.map(str).join(', ')}]`

/** A group's canonical text, which the schema's hash is taken over: it must not change. */
export function canonicalUserGroup(group: SchemaUserGroup): string {
  const out = ['[user-group]', `alias = ${str(group.alias)}`, `name = ${str(group.name)}`]
  if (group.description !== undefined) out.push(`description = ${str(group.description)}`)
  if (group.icon !== undefined) out.push(`icon = ${str(group.icon)}`)
  out.push(
    `sections = ${list(group.sections)}`,
    `permissions = ${list(group.permissions)}`,
    `languages = ${group.languages === 'all' ? '"all"' : list(group.languages)}`,
  )
  if (group.owners !== undefined) out.push(`owners = ${list(group.owners)}`)
  if (group.sharedFields !== undefined) out.push(`shared-fields = ${group.sharedFields}`)
  if (group.blueprints !== undefined) out.push(`blueprints = ${str(group.blueprints)}`)
  return `${out.join('\n')}\n`
}
