/**
 * Story 510: a content type's kind changed in its file. The call is rewritten, and the
 * settings the new kind cannot hold are dropped; the rest of the file, its comments
 * included, is left as it was. Pure: what uses the type is the caller's to check.
 */
import { DEFINITION_HELPERS, type DefinedKind, type DefinitionFile } from './definition.ts'
import { parseDefinition } from './definition-parse.ts'
import { type DefinitionPlaces, patchDefinition } from './definition-write.ts'
import type { SchemaContentType } from './model.ts'
import type { TypeKind } from './type-kind.ts'

/** The kind a definition's call makes, by the tree's name for it. */
export const DEFINED_KIND = {
  pages: 'page',
  blocks: 'block',
  compositions: 'composition',
  formTypes: 'form',
} as const satisfies Record<TypeKind, DefinedKind>

/**
 * The kinds a type may become another of. A form's type stays one, and nothing becomes
 * one: its fields say what no other property does.
 */
export const CHANGEABLE_KINDS = [
  'pages',
  'blocks',
  'compositions',
] as const satisfies readonly TypeKind[]

/** Each setting only some kinds hold: its words, whether a type has it set, and the kinds that hold it. */
const KIND_SETTINGS: ReadonlyArray<{
  words: string
  set: (t: SchemaContentType) => boolean
  clear: (t: SchemaContentType) => void
  holds: readonly TypeKind[]
}> = [
  {
    words: 'Allowed at the root',
    set: (t) => t.allowAtRoot,
    clear: (t) => {
      t.allowAtRoot = false
    },
    holds: ['pages'],
  },
  {
    words: 'Allowed child types',
    set: (t) => t.allowChildren.length > 0,
    clear: (t) => {
      t.allowChildren = []
    },
    holds: ['pages'],
  },
  {
    words: 'Shown as a list',
    set: (t) => t.collection !== undefined,
    clear: (t) => {
      t.collection = undefined
    },
    holds: ['pages'],
  },
  {
    words: 'History cleanup',
    set: (t) =>
      t.cleanup.prevent ||
      t.cleanup.keepAllNewerThanDays !== undefined ||
      t.cleanup.keepLatestPerDayForDays !== undefined,
    clear: (t) => {
      t.cleanup = { prevent: false }
    },
    holds: ['pages'],
  },
  {
    words: 'Left out of site search',
    set: (t) => t.siteSearch === false,
    clear: (t) => {
      t.siteSearch = undefined
    },
    holds: ['pages'],
  },
  {
    words: "The site's settings",
    set: (t) => t.siteSettings === true,
    clear: (t) => {
      t.siteSettings = undefined
    },
    holds: ['pages'],
  },
  {
    words: 'Search and sharing',
    set: (t) => t.seo !== undefined && Object.keys(t.seo).length > 0,
    clear: (t) => {
      t.seo = undefined
    },
    holds: ['pages'],
  },
  {
    words: 'Allowed in the Library',
    set: (t) => t.allowInLibrary,
    clear: (t) => {
      t.allowInLibrary = false
    },
    holds: ['blocks'],
  },
]

/** The settings a type has that `to` cannot hold, in words, in the order Settings shows them. */
export function settingsLost(type: SchemaContentType, to: TypeKind): string[] {
  return KIND_SETTINGS.filter((s) => s.set(type) && !s.holds.includes(to)).map((s) => s.words)
}

/** The type as `to` holds it: what it cannot hold dropped, its element flag set. */
export function asKind(type: SchemaContentType, to: TypeKind): SchemaContentType {
  const next: SchemaContentType = structuredClone(type)
  for (const setting of KIND_SETTINGS) if (!setting.holds.includes(to)) setting.clear(next)
  next.isElement = to === 'blocks'
  return next
}

/** The definition's text, made with `to`'s call and holding only what `to` holds. */
export function changeKindText(
  def: DefinitionFile,
  type: SchemaContentType,
  to: TypeKind,
  places: DefinitionPlaces,
): string {
  const kind = DEFINED_KIND[to]
  const { start, end } = def.syntax.helperSpan
  const called = `${def.source.slice(0, start)}${DEFINITION_HELPERS[kind]}${def.source.slice(end)}`
  // The import follows in the patch, which imports what the text calls.
  const renamed = { ...def, source: called, syntax: parseDefinition(called), kind }
  return patchDefinition(renamed, asKind(type, to), places)
}
