import type { DefinedKind } from './definition.ts'

/**
 * The kinds of content type (stories 500, 740). Since story 520 they share one
 * folder of `components/`, `content-types/`, and a type's kind is the call its
 * definition makes; one written for the first time has the kind its use gives it.
 */
export const TYPE_KINDS = ['pages', 'blocks', 'compositions', 'formTypes'] as const

export type TypeKind = (typeof TYPE_KINDS)[number]

/** The folder of `components/` that holds every content type, its folders and templates. */
export const CONTENT_TYPES_DIR = 'content-types'

/** The folders of `components/` that hold the other definitions (story 527), each at any depth. */
export const DATA_TYPES_DIR = 'data-types'
export const MEDIA_TYPES_DIR = 'media-types'
/** Story 540: member types are the site's settings, in this folder of `schema/`, not `components/`. */
export const MEMBER_TYPES_DIR = 'member-types'
export const FORMS_DIR = 'forms'
export const WORKFLOWS_DIR = 'workflows'

/** A form's file, `<alias>.form.ts`, beside its component `<alias>.tsx` (story 527). */
export const FORM_EXTENSION = '.form.ts'

/** Every folder of `components/` that holds definitions: code, like the rest of `components/`. */
export const DEFINITION_DIRS = [
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  MEDIA_TYPES_DIR,
  FORMS_DIR,
  WORKFLOWS_DIR,
] as const

/**
 * A type's kind by its use: a form's type says it is one; a block type is an element; of the rest, one another type
 * composes and that has no template is a composition. Pure.
 */
export function kindByUse(
  type: { alias: string; isElement: boolean; formType?: unknown },
  composed: ReadonlySet<string>,
  hasTemplate: (alias: string) => boolean,
): TypeKind {
  if (type.formType) return 'formTypes'
  if (type.isElement) return 'blocks'
  return composed.has(type.alias) && !hasTemplate(type.alias) ? 'compositions' : 'pages'
}

/** The kind a content type is listed under, by what its definition's call makes. */
export function typeKindOf(kind: DefinedKind): TypeKind | undefined {
  return kind === 'page'
    ? 'pages'
    : kind === 'block'
      ? 'blocks'
      : kind === 'composition'
        ? 'compositions'
        : kind === 'form'
          ? 'formTypes'
          : undefined
}
