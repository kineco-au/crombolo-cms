/** Where a choice field's options come from, and what each one is. */

/** The kinds of list a choice field can draw its options from. */
export const CHOICE_SOURCE_KINDS = ['content', 'dictionary'] as const

export type ChoiceSourceKind = (typeof CHOICE_SOURCE_KINDS)[number]

/**
 * A choice list kept somewhere else: the children of a content node (by key), or
 * the children of a dictionary item (by name). docs/forms.md, "Choices from a source".
 */
export interface ChoiceSource {
  kind: ChoiceSourceKind
  parent: string
}

/** One option: what is stored when it is chosen, and what a visitor sees. */
export interface ChoiceOption {
  value: string
  label: string
}
