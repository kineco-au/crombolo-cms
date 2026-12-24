/**
 * Story 695: the words of the Changes dashboard's import where a workflow covers what it
 * brings (artboard 31): sent to a workspace for approval, or written to Main by an
 * administrator who skips the workflows. Pure, so they are tested without a page.
 */

/** Under "Workflows cover these": where the import goes. */
export const coveredSays = (skip) =>
  skip
    ? 'Everything is written to Main without approval.'
    : 'The import goes into a workspace and is sent for approval.'

/** The import's button. */
export const importButton = (covered, skip) => (covered && !skip ? 'Send for approval' : 'Import')

/** "Legal" and "Brand", for a list of names. */
const listed = (names) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** After it: where it waits, and on whom. */
export const sentSays = (workspace, workflows) =>
  `${workspace} is waiting for ${listed(workflows)}. Main is unchanged until it is approved.`

/** Under Main merge-only with nothing covered: left in its workspace for its owner to merge. */
export const heldSays = (workspace) =>
  `${workspace} holds the import. Main is unchanged until it is published.`

/** The workspace an import goes into unless renamed: its name and the day. */
export const importWorkspaceName = (label, at = new Date()) =>
  `${label}, ${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
