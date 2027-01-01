/** What undoing a published workspace says and offers (story 833), from the server's answer. Pure. */

export const UNDO_WORDS = {
  undo: 'Revert',
  now: 'Revert now',
  held: 'This makes a change to publish. Nothing changes on the site until then.',
  cancel: 'Cancel',
  close: 'Close',
  since: 'Changed again since:',
  notBack: 'Not put back:',
  undone: 'Reverted',
}

const BECOMES = {
  back: 'Goes back',
  bin: 'To the recycle bin',
  removed: 'Removed',
  unpublished: 'Unpublished',
}
const NOT_BACK = { draft: 'Its draft' }

/** What is not put back. */
function notBackRows({ notBack = [], emptied = [] }) {
  const rows = [
    ...notBack.map(({ name, what }) => ({ name, says: NOT_BACK[what] })),
    ...emptied.map(({ name }) => ({ name, says: 'What was in it' })),
  ]
  return rows.length > 0 ? { line: UNDO_WORDS.notBack, rows } : undefined
}

/** `A`, `A and B`, `A, B and C`. */
const joined = (names) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

const liveAgain = ({ live }) =>
  live ? `, live again${live.length > 0 ? ` in ${joined(live)}` : ''}` : ''

/**
 * The dialog: its title, its lines, its rows and its actions, each with what it asks the server.
 * What is in the way leaves nothing to do but close it. `atOnce` is why it is done in Main at
 * once, where no workspace holds something in it.
 */
export function undoDialog(name, preview) {
  const { items, covered, inTheWay, says, atOnce, goes = [], left = [] } = preview
  if (inTheWay.length > 0 || says.length > 0)
    return {
      title: `${name} can't be reverted`,
      lines: [...says, ...(inTheWay.length > 0 ? [UNDO_WORDS.since] : [])],
      rows: inTheWay.map((row) => ({ name: row.name, says: row.by ?? '' })),
      close: UNDO_WORDS.close,
      actions: [],
    }
  // Only what is said here is accepted: more written since is asked again.
  const accept = goes.length > 0 ? { accept: goes.map((one) => one.accept) } : {}
  return {
    title: `Revert ${name}?`,
    lines: [
      atOnce ?? UNDO_WORDS.held,
      ...covered.map((by) => `${by.workflow} covers ${joined(by.items)}.`),
      ...goes.map((one) => one.says),
      ...left,
    ],
    rows: items
      .filter((item) => item.becomes !== 'empty')
      .map((item) => ({
        name: item.name,
        says: `${BECOMES[item.becomes]}${item.below ? `, with ${item.below} below it` : ''}${liveAgain(item)}`,
      })),
    close: UNDO_WORDS.cancel,
    notBack: notBackRows(preview),
    actions: [
      atOnce
        ? { kind: 'danger', label: UNDO_WORDS.now, body: accept }
        : { kind: 'primary', label: UNDO_WORDS.undo, body: {} },
    ],
  }
}

/**
 * The change it undoes and the one that undid it, each a link (story 1119).
 *
 * @param {{ undoes?: { id: string, name: string | null }, undoneBy?: { id: string, name: string | null } }} change
 * @returns {Array<{ says: string, id: string, name: string }>}
 */
export const undoLinks = ({ undoes, undoneBy }) => [
  ...(undoes ? [{ says: 'Reverts', id: undoes.id, name: undoes.name || 'A change' }] : []),
  ...(undoneBy
    ? [{ says: 'Reverted by', id: undoneBy.id, name: undoneBy.name || 'A change' }]
    : []),
]

/** The line in place of when it was published, once it is undone. */
export const undoneLine = (undone, when) =>
  `Reverted${undone?.by?.name ? ` by ${undone.by.name}` : ''}${undone ? `, ${when(undone.at)}` : ''}`
