import type { DefinedKind } from './definition.ts'

/**
 * The three kinds of content type (story 500). Since story 520 they share one
 * folder of `components/`, `content-types/`, and a type's kind is the call its
 * definition makes; one written for the first time has the kind its use gives it.
 */
export const TYPE_KINDS = ['pages', 'blocks', 'compositions'] as const

export type TypeKind = (typeof TYPE_KINDS)[number]

/** The folder of `components/` that holds every content type, its folders and templates. */
export const CONTENT_TYPES_DIR = 'content-types'

/**
 * A type's kind by its use: a block type is an element; of the rest, one another type
 * composes and that has no template is a composition. Pure.
 */
export function kindByUse(
  type: { alias: string; isElement: boolean },
  composed: ReadonlySet<string>,
  hasTemplate: (alias: string) => boolean,
): TypeKind {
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
        : undefined
}
