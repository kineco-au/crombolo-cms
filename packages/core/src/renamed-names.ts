/**
 * The areas, section aliases, verbs and permission names stories 663, 794 and 855 renamed, each beside the one
 * that replaced it: the one place an old name is written. An old name is read with its old
 * meaning wherever a name arrives, and nothing writes one; story 619 refuses them at 1.0.
 */

/** Areas, by the name a group stores and the command line takes. */
export const RENAMED_AREAS = {
  content: 'site',
  structure: 'types',
  components: 'code',
  workflow: 'approvals',
  data: 'tables',
} as const

/** An area by a name from before, which an extension written then may still give. */
export type RenamedArea = keyof typeof RENAMED_AREAS

/**
 * Areas story 854 took away, by what each was called. Read wherever a name arrives, whichever
 * way it is spelt, then dropped and said: never read as another area.
 */
export const DROPPED_AREAS = {
  types: 'Types and forms',
  approvals: 'Approvals',
} as const
export type DroppedArea = keyof typeof DROPPED_AREAS

const DROPPED_SECTION_ALIASES: Readonly<Record<string, DroppedArea>> = {
  'crombolo.section.types': 'types',
  'crombolo.section.approvals': 'approvals',
}

/** Crombolo's own section aliases, as the back office matches them. */
export const RENAMED_SECTION_ALIASES: Readonly<Record<string, string>> = {
  'Crombolo.Section.Structure': 'Crombolo.Section.Types',
  'Crombolo.Section.Components': 'Crombolo.Section.Code',
  'Crombolo.Section.Workflow': 'Crombolo.Section.Approvals',
  'Crombolo.Section.Data': 'Crombolo.Section.Tables',
}

/** Crombolo's own verbs, as a group stores them. */
export const RENAMED_VERBS: Readonly<Record<string, string>> = {
  'Crombolo.Remote.ApplyStructure': 'Crombolo.Remote.ApplyTypes',
  'Crombolo.CliTokens.Create': 'Crombolo.Tokens.Create',
  'Crombolo.Workspace.Merge': 'Crombolo.Workspace.Publish',
  'Crombolo.Data.Sensitive': 'Crombolo.Tables.Personal',
}

/** The area before a permission's colon: `content:publish` is `pages:publish`. */
export const RENAMED_PERMISSION_AREAS: Readonly<Record<string, string>> = {
  content: 'pages',
}

/** Permissions by plain name, where more than the area changed. */
export const RENAMED_PERMISSION_NAMES: Readonly<Record<string, string>> = {
  'form-entries:view': 'form-entries:read',
  'remote:apply-structure': 'remote:apply-types',
  'workspaces:merge': 'workspaces:publish',
  'data:sensitive': 'tables:personal',
}

/** What a trust rule may do, as `crombolo remote trust add --may` takes it. */
export const RENAMED_TRUST_WORDS: Readonly<Record<string, string>> = {
  'apply-structure': 'apply-types',
}

/** The release that stops reading the old names. */
export const RENAMED_NAMES_GO_IN = '1.0'

const own = (table: Readonly<Record<string, string>>, key: string): string | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined

const SECTION_ALIASES_BY_CASE = new Map(
  Object.entries(RENAMED_SECTION_ALIASES).map(([before, after]) => [before.toLowerCase(), after]),
)
const VERBS_BY_CASE = new Map(
  Object.entries(RENAMED_VERBS).map(([before, after]) => [before.toLowerCase(), after]),
)

/** An area's name or section alias as it is today; anything else unchanged. */
export function currentArea(given: string): string {
  return own(RENAMED_AREAS, given) ?? SECTION_ALIASES_BY_CASE.get(given.toLowerCase()) ?? given
}

/** The area story 854 took away that a name or section alias names; undefined for any other. */
export function droppedArea(given: string): DroppedArea | undefined {
  const now = currentArea(given.trim())
  if (Object.hasOwn(DROPPED_SECTION_ALIASES, now.toLowerCase()))
    return DROPPED_SECTION_ALIASES[now.toLowerCase()]
  const bare = currentArea(now.toLowerCase())
  return Object.hasOwn(DROPPED_AREAS, bare) ? (bare as DroppedArea) : undefined
}

/** A verb as it is today; anything else unchanged. */
export function currentVerb(given: string): string {
  return VERBS_BY_CASE.get(given.toLowerCase()) ?? given
}

/** A permission's plain name as it is today; anything else unchanged. */
export function currentPermissionName(given: string): string {
  const renamed = own(RENAMED_PERMISSION_NAMES, given)
  if (renamed) return renamed
  const colon = given.indexOf(':')
  if (colon < 0) return given
  const area = own(RENAMED_PERMISSION_AREAS, given.slice(0, colon))
  return area ? `${area}${given.slice(colon)}` : given
}

const AREAS_BEFORE = new Map<string, string>(
  Object.entries(RENAMED_AREAS).map(([before, after]) => [after, before]),
)
const VERBS_BEFORE = new Map<string, string>(
  Object.entries(RENAMED_VERBS).map(([before, after]) => [after, before]),
)

/** An area's name as a group stored it before; anything else unchanged. */
export const areaBefore = (name: string): string => AREAS_BEFORE.get(name) ?? name

/** A verb as a group stored it before; anything else unchanged. */
export const verbBefore = (verb: string): string => VERBS_BEFORE.get(verb) ?? verb

/** What story 855 renamed, as the releases from 0.111 to 0.113 stored it; anything else unchanged. */
export const beforeTables = (name: string): string =>
  name === 'tables' || name === 'Crombolo.Tables.Personal' ? verbBefore(areaBefore(name)) : name

/** What an old name is now, or undefined for a name that did not change. */
export function renamedTo(given: string): string | undefined {
  for (const now of [currentArea(given), currentVerb(given), currentPermissionName(given)])
    if (now !== given) return now
  return undefined
}
