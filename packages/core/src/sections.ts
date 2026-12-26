import { currentArea, DROPPED_AREAS, droppedArea } from './renamed-names.ts'

/**
 * Sections, and the two different alias vocabularies for them.
 *
 * The database stores Umbraco's application aliases (`content`, `users`), while
 * the backoffice matches section *manifest* aliases (`Umb.Section.Content`)
 * against `allowedSections`. The Management API translates between them, so a
 * value from one vocabulary must never leak into the other.
 *
 * A section an extension declares has no application alias: the backoffice
 * sends its manifest alias when a group is granted it, and that is what is
 * stored. The two vocabularies are told apart by shape — an application alias is
 * a bare word, a manifest alias is dotted — so an extension's section round-trips
 * unchanged and is never mistaken for a stored alias nothing renders.
 *
 * Each area has one name (story 663): the one the group editor shows is the one stored and
 * the one the command line takes. The names from before are read through `currentArea`.
 */
export const SECTION_ALIASES = {
  site: 'Umb.Section.Content',
  // The places under Site, each a grant of its own (story 385): Pages and Code here; Media
  // below. Code opens types and forms too (story 854).
  pages: 'Crombolo.Section.Pages',
  code: 'Crombolo.Section.Code',
  media: 'Umb.Section.Media',
  settings: 'Umb.Section.Settings',
  users: 'Umb.Section.Users',
  members: 'Umb.Section.Members',
  translation: 'Umb.Section.Translation',
  library: 'Umb.Section.Library',
  // No `packages`: Bundles is a Settings tool, for whoever has Settings (story 238). No
  // `approvals` (story 854): the Inbox is `INBOX_SECTION`, for whoever has something to find there.
  // What visitors search for (story 603); a page's own figures need no grant.
  insights: 'Crombolo.Section.Insights',
  // Workspaces that go live together (story 790).
  releases: 'Crombolo.Section.Releases',
  // Custom tables: the site's own and its extensions' (stories 549, 855), read only.
  tables: 'Crombolo.Section.Tables',
} as const

/** The Inbox's section, which no group is granted: a person has it by what is in it for them (story 854). */
export const INBOX_SECTION = 'Crombolo.Section.Approvals'

/** The Components menu's section, which no group is granted: whoever has Code has it (story 854). */
export const COMPONENTS_SECTION = 'Crombolo.Section.Types'

/** *Your profile*, which no group is granted: everyone signed in has theirs (story 870). */
export const PROFILE_SECTION = 'Crombolo.Section.Profile'

/**
 * Stored aliases that no longer name a section, read and dropped so a group made
 * or written before still loads: `packages` (story 238), workflow set-up,
 * which a group could hold alone between stories 296 and 322, and `forms` (story 542).
 * Story 854's are dropped by `droppedArea`, whichever way they are spelt, and said.
 */
export const RETIRED_SECTIONS: ReadonlySet<string> = new Set([
  'packages',
  'workflowSetup',
  'forms',
  ...Object.keys(DROPPED_AREAS),
])

/**
 * The places under Site (stories 385, 419): each a grant, and each needing Site too.
 * They are what a workspace holds.
 */
export const CONTENT_PLACES = ['pages', 'media', 'library', 'translation', 'code'] as const

/** The places a group holds without holding Content, which no group may (story 385). Pure. */
export function placesWithoutContent(sections: readonly string[]): ContentPlace[] {
  const held = new Set(sections.map((section) => sectionAppAlias(section)))
  if (held.has('site')) return []
  return CONTENT_PLACES.filter((place) => held.has(place))
}

export type ContentPlace = (typeof CONTENT_PLACES)[number]

/** Why a group's places are refused, in an administrator's words; undefined when they are not. */
export function placesRefusal(sections: readonly string[]): string | undefined {
  const without = placesWithoutContent(sections)
  if (without.length === 0) return usersWithoutSettings(sections)
  const named = without.map((place) => PLACE_NAMES[place]).join(', ')
  return `${named} ${without.length === 1 ? 'is a place' : 'are places'} under Content, so the group needs Content too.`
}

/** Users are in Settings (story 429), so no group holds them without it. */
function usersWithoutSettings(sections: readonly string[]): string | undefined {
  const held = new Set(sections.map((section) => sectionAppAlias(section)))
  return held.has('users') && !held.has('settings')
    ? 'Users is in Settings, so the group needs Settings too.'
    : undefined
}

/** Each place as an administrator knows it. */
export const PLACE_NAMES: Record<(typeof CONTENT_PLACES)[number], string> = {
  pages: 'Pages',
  media: 'Media',
  library: 'Library',
  translation: 'Translation',
  code: 'Code',
}

export type AppAlias = keyof typeof SECTION_ALIASES
export type SectionAlias = (typeof SECTION_ALIASES)[AppAlias]

/**
 * The manifest alias of a section an extension registers, `Vendor.Section.Name`
 * by convention. Dotted, which is what distinguishes it from a stored
 * application alias.
 */
export type ExtensionSectionAlias = `${string}.${string}`

/** Every section the shipped backoffice knows how to render. */
export const CORE_SECTION_ALIASES: readonly SectionAlias[] = Object.values(SECTION_ALIASES)

const EXTENSION_SECTION_ALIAS = /^[A-Za-z][\w-]*(?:\.[A-Za-z][\w-]*)+$/

/** Whether a value is shaped like a section manifest alias rather than a stored application alias. */
export function isExtensionSectionAlias(value: string): value is ExtensionSectionAlias {
  return EXTENSION_SECTION_ALIAS.test(value)
}

/**
 * Translates stored application aliases into section manifest aliases, dropping
 * any bare alias with no section to render. A stored manifest alias is an
 * extension's section and passes through, so a group granted one keeps it.
 */
export function toSectionAliases(
  appAliases: readonly string[],
): Array<SectionAlias | ExtensionSectionAlias> {
  const seen = new Set<SectionAlias | ExtensionSectionAlias>()
  for (const stored of appAliases) {
    if (droppedArea(stored)) continue
    const appAlias = currentArea(stored)
    const sectionAlias = STORED_ALIASES[appAlias] as SectionAlias | undefined
    if (sectionAlias) seen.add(sectionAlias)
    else if (isExtensionSectionAlias(appAlias)) seen.add(appAlias)
  }
  return [...seen]
}

const STORED_ALIASES: Record<string, string> = Object.assign(Object.create(null), SECTION_ALIASES)

/** An area as the group editor, the command line and a group's file name it, or an extension's section alias. */
export type AreaName = AppAlias | SectionAlias | ExtensionSectionAlias

/** Umbraco's `SectionMapper.GetName`: a stored alias as its section alias, or unchanged when unknown. */
export function sectionName(appAlias: string): string {
  const current = currentArea(appAlias)
  return STORED_ALIASES[current] ?? current
}

/** Umbraco's `SectionMapper.GetAlias`: a section alias as the alias stored for it, or unchanged. */
export function sectionAppAlias(name: string): string {
  const current = currentArea(name)
  return Object.entries(STORED_ALIASES).find(([, value]) => value === current)?.[0] ?? current
}

/**
 * One spelling for comparing sections, whichever vocabulary a value came from: a
 * core section as its application alias, an extension's section as its manifest
 * alias, both lowercased. `Umb.Section.*` is stripped even when unmapped, so an
 * alias imported from Umbraco compares as its bare word.
 */
export function sectionKey(alias: string): string {
  const bare = sectionAppAlias(alias)
    .replace(/^Umb\.Section\./, '')
    .toLowerCase()
  return currentArea(bare)
}
