/** What undoing a published workspace says and offers (story 833), from the server's answer. Pure. */

export const UNDO_WORDS = {
  undo: 'Undo',
  now: 'Undo now',
  inWorkspace: 'Undo in a workspace',
  cancel: 'Cancel',
  close: 'Close',
  since: 'Changed again since:',
  undone: 'Undone',
}

const BECOMES = { back: 'Goes back', bin: 'To the recycle bin', removed: 'Removed' }

/** `A`, `A and B`, `A, B and C`. */
const joined = (names) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * The dialog: its title, its lines, its rows and its actions, each with what it asks the server.
 * What is in the way leaves nothing to do but close it.
 */
export function undoDialog(name, preview) {
  const { items, covered, inWorkspace, mayChoose, inTheWay, says } = preview
  if (inTheWay.length > 0 || says.length > 0)
    return {
      title: `${name} can't be undone`,
      lines: [...says, ...(inTheWay.length > 0 ? [UNDO_WORDS.since] : [])],
      rows: inTheWay.map((row) => ({ name: row.name, says: row.by ?? '' })),
      close: UNDO_WORDS.close,
      actions: [],
    }
  const held = { kind: 'primary', label: UNDO_WORDS.inWorkspace, body: { inWorkspace: true } }
  const now = (label) => ({ kind: 'danger', label, body: {} })
  return {
    title: `Undo ${name}?`,
    lines: covered.map((by) => `${by.workflow} covers ${joined(by.items)}.`),
    rows: items.map((item) => ({ name: item.name, says: BECOMES[item.becomes] })),
    close: UNDO_WORDS.cancel,
    actions: inWorkspace
      ? [held]
      : mayChoose
        ? [now(UNDO_WORDS.now), held]
        : [now(UNDO_WORDS.undo)],
  }
}

/** The line in place of when it was published, once it is undone. */
export const undoneLine = (undone, when) =>
  `Undone${undone?.by?.name ? ` by ${undone.by.name}` : ''}${undone ? `, ${when(undone.at)}` : ''}`
