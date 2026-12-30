/** What undoing a published workspace says and offers (story 833), from the server's answer. Pure. */

export const UNDO_WORDS = {
  undo: 'Undo',
  now: 'Undo now',
  inWorkspace: 'Undo in a workspace',
  cancel: 'Cancel',
  close: 'Close',
  since: 'Changed again since:',
  notBack: 'Not put back:',
  undone: 'Undone',
}

const BECOMES = {
  back: 'Goes back',
  bin: 'To the recycle bin',
  removed: 'Removed',
  unpublished: 'Unpublished',
}
const NOT_BACK = { schedule: 'Its schedule', draft: 'Its draft' }

/** What is not put back; where the workspace is only one of two ways, a draft is lost only there. */
function notBackRows({ notBack = [], emptied = [], mayChoose }, inWorkspace) {
  const rows = [
    ...notBack.map(({ name, what }) => ({ name, says: NOT_BACK[what] })),
    ...emptied.map(({ name }) => ({ name, says: 'What was in it' })),
    ...(mayChoose ? (inWorkspace?.notBack ?? []) : [])
      .filter(({ what }) => what === 'draft')
      .map(({ name }) => ({ name, says: 'Its draft, in a workspace' })),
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
 * What is in the way leaves nothing to do but close it. `inWorkspace` is the answer for the
 * undo made in a workspace, read where the person chooses.
 */
export function undoDialog(name, preview, inWorkspace) {
  const { items, covered, mayChoose, inTheWay, says, goes = [], left = [] } = preview
  if (inTheWay.length > 0 || says.length > 0)
    return {
      title: `${name} can't be undone`,
      lines: [...says, ...(inTheWay.length > 0 ? [UNDO_WORDS.since] : [])],
      rows: inTheWay.map((row) => ({ name: row.name, says: row.by ?? '' })),
      close: UNDO_WORDS.close,
      actions: [],
    }
  const held = { kind: 'primary', label: UNDO_WORDS.inWorkspace, body: { inWorkspace: true } }
  // Only what is said here is accepted: more written since is asked again.
  const accept = goes.length > 0 ? { accept: goes.map((one) => one.accept) } : {}
  const now = (label) => ({ kind: 'danger', label, body: accept })
  return {
    title: `Undo ${name}?`,
    lines: [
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
    notBack: notBackRows(preview, inWorkspace),
    actions: preview.inWorkspace
      ? [held]
      : mayChoose
        ? [now(UNDO_WORDS.now), held]
        : [now(UNDO_WORDS.undo)],
  }
}

/** The line in place of when it was published, once it is undone. */
export const undoneLine = (undone, when) =>
  `Undone${undone?.by?.name ? ` by ${undone.by.name}` : ''}${undone ? `, ${when(undone.at)}` : ''}`
