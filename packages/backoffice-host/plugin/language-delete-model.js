/** What deleting a language says and offers (story 839), from what the server counts in it. Pure. */

export const DELETE_WORDS = {
  forGood: 'Deleted for good',
  noLanguage: 'Left with no language',
  group: 'User group',
  remove: 'Delete',
  cancel: 'Cancel',
  close: 'Close',
}

const STATES = { waiting: 'Waiting for approval', approved: 'Approved', scheduled: 'Scheduled' }

/** How many are named before the rest are asked for. */
const FIRST = 2

/** A language's name without its place: "German" of "German (Germany)". */
export const shortLanguage = (name) => name.replace(/\s*\([^)]*\)\s*$/, '') || name

const count = (label, n, says = `${n}`) => (n > 0 ? [{ name: label, says }] : [])

const section = (label, rows) => {
  const more = rows.length - FIRST
  return rows.length === 0 ? [] : [{ label, rows, ...(more > 0 ? { first: FIRST, more } : {}) }]
}

/** Which dialog asks: the held one, this one with its counts, or the ordinary one for `undefined`. */
export function languageDeletion({ name, inUse, use, heldBy }) {
  const own = shortLanguage(name)
  if (heldBy.length > 0)
    return {
      title: `${name} can’t be deleted yet`,
      sections: [
        {
          label: `Workspaces with changes in ${own}`,
          rows: heldBy.map((one) => ({
            name: one.name,
            workspace: one.key,
            tag: STATES[one.state],
            state: one.state,
          })),
        },
      ],
      close: DELETE_WORDS.close,
    }
  if (!inUse) return undefined
  const counts = [
    ...count(`Pages in ${own}`, use.pages, `${use.pages}, ${use.pagesLive} live`),
    ...count(
      `Library items in ${own}`,
      use.libraryItems,
      `${use.libraryItems}, ${use.libraryItemsLive} live`,
    ),
    ...count(
      `Media items in ${own}`,
      use.media,
      `${use.media}, ${use.files} ${use.files === 1 ? 'file' : 'files'}`,
    ),
    ...count('Dictionary words', use.words),
    ...count('Host names', use.hostNames),
    ...count('Scheduled publishes', use.schedules),
    ...count('User groups', use.groups.length - use.leftWithout.length),
  ]
  return {
    title: `Delete ${name}?`,
    sections: [
      { label: DELETE_WORDS.forGood, rows: counts, strong: true },
      ...section(
        `Only in ${own}, so taken down`,
        use.takenDown.map((page) => ({ name: page })),
      ),
      ...section(
        DELETE_WORDS.noLanguage,
        use.leftWithout.map((group) => ({ name: group, says: DELETE_WORDS.group })),
      ),
    ],
    close: DELETE_WORDS.cancel,
    action: DELETE_WORDS.remove,
  }
}
