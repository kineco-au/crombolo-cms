/**
 * The three kinds a content type is listed under (story 500), each a folder of
 * `components/`. A type has the kind of its folder; one being written for the
 * first time has the kind its use gives it.
 */
export const TYPE_KINDS = ['pages', 'blocks', 'compositions'] as const

export type TypeKind = (typeof TYPE_KINDS)[number]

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
