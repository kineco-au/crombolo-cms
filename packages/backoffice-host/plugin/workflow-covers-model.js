/**
 * Story 673: the kinds a workflow covers everything of, as the designer's Covers box offers
 * them, and what the list of workflows says it covers. Pure.
 */

/** Each kind and its words, in the board's order. */
export const KINDS = [
  ['media', 'Media'],
  ['library', 'Library'],
  ['types', 'Types and code'],
  ['settings', 'Settings'],
]

/** The kinds with one put in or taken out, in their order. */
export const kindsWith = (kinds = [], kind, on) =>
  KINDS.map(([k]) => k).filter((k) => (k === kind ? on : kinds.includes(k)))

/** What the list of workflows says one covers: its branches, its types, then its kinds. */
export const coversOf = (appliesTo = {}) =>
  [
    appliesTo.branches?.length ? `${appliesTo.branches.length} branch(es)` : '',
    ...(appliesTo.contentTypes ?? []),
    ...KINDS.filter(([k]) => (appliesTo.kinds ?? []).includes(k)).map(([, label]) => label),
  ]
    .filter(Boolean)
    .join(', ')
