/**
 * Story 734: the Temporary records tab of a workspace's page, as data: a toggle per kind the
 * list holds, with its count, the records the toggles show, and how each is described. Pure.
 */

/** Each of Crombolo's kinds' names, alone and on its toggle; a developer's is as they named it. */
export const KIND_NAMES = {
  __proto__: null,
  entry: { one: 'Entry', many: 'Entries' },
  member: { one: 'Member', many: 'Members' },
  order: { one: 'Order', many: 'Orders' },
  page: { one: 'Page', many: 'Pages' },
}

const STATE_WORDS = { made: 'new', changed: 'changed', deleted: 'deleted' }

/** A toggle for each kind the list holds; on unless it was turned off. */
export function recordToggles(kinds = [], hidden = new Set()) {
  return kinds.map(({ kind, count }) => ({
    kind,
    label: KIND_NAMES[kind]?.many ?? kind,
    count,
    on: !hidden.has(kind),
  }))
}

/** The records whose kind is not turned off. */
export const shownRecords = (items = [], hidden = new Set()) =>
  items.filter((record) => !hidden.has(record.kind))

/**
 * What a record is, after its name: "Member, ada@example.test" for a member the visit
 * registered, "Entry" and "Order" for one it stored or placed (stories 743, 738), "Page, new", "Page, changed",
 * "Member, ada@example.test, deleted".
 */
export function recordWords(record) {
  const kind = KIND_NAMES[record.kind]?.one ?? record.kind
  const plainlyNew = ['entry', 'member', 'order'].includes(record.kind) && record.state === 'made'
  return [kind, record.detail, plainlyNew ? '' : STATE_WORDS[record.state]]
    .filter(Boolean)
    .join(', ')
}
