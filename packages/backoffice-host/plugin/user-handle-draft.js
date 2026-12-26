/**
 * A handle typed on a user's screen and not saved yet (story 869), kept with the screen's workspace
 * so that its *Save* saves it, leaving asks first, and another tab of the screen doesn't lose it.
 */
const drafts = new WeakMap()

/** The unsaved handle of the user open in a workspace: `{ typed, save }`, or undefined. */
export const draftOf = (workspace) => drafts.get(workspace)?.draft

/** Keeps `draft` with the workspace, or lets go of the one there. */
export function keepDraft(workspace, draft) {
  let held = drafts.get(workspace)
  if (!held) {
    if (!draft) return
    held = {}
    drafts.set(workspace, held)
    joinTo(workspace, held)
  }
  held.draft = draft
}

function joinTo(workspace, held) {
  const { submit, getHasUnpersistedChanges, resetState } = workspace
  // Before the rest, so that a handle refused saves nothing.
  workspace.submit = async () => {
    await held.draft?.save()
    return submit.call(workspace)
  }
  workspace.getHasUnpersistedChanges = () =>
    held.draft !== undefined || getHasUnpersistedChanges.call(workspace)
  workspace.resetState = () => {
    held.draft = undefined
    return resetState.call(workspace)
  }
}
