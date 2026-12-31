/**
 * "Undo change" (story 677): one page or file a workspace changed, put back as Main has it,
 * once the person has said so. Offered in the Changes panel, and on a changed item's own
 * Actions and tree menu (`workspace-undo-action.js`). docs/workspaces.md.
 */
import { ask } from './ask.js'
import { undoOf, WORKSPACES_CHANGED, workspacesApi } from './workspace-client.js'
import { COPY_LABEL, copyChange } from './workspace-copy.js'
import { marksNow, watchMarks } from './workspace-marks.js'
import { offersUndo } from './workspace-request-model.js'

export const UNDO_LABEL = 'Undo change'

/**
 * Asks first, then puts the item back; the trees and counts read the workspace again.
 * Answers true once it is undone, false when cancelled; a refusal is thrown with its words.
 */
export async function undoChange(host, workspaceKey, { name, item, every = false }) {
  const confirmed = await ask(host, {
    headline: `Undo ${every ? 'every change' : 'the changes'} to ${name}?`,
    confirmLabel: UNDO_LABEL,
  })
  if (!confirmed) return false
  await workspacesApi.undo(workspaceKey, item)
  window.dispatchEvent(new CustomEvent(WORKSPACES_CHANGED))
  return true
}

/** What "Undo change" puts back for an item a tree or screen names, in the tab's workspace. */
export function undoTarget(unique) {
  const { workspace, marks } = marksNow()
  const target = workspace ? undoOf(marks, unique) : undefined
  return target ? { workspace, target } : undefined
}

/** The same, where the workspace can be changed: none while it is sent (story 1218). */
export function undoableTarget(unique) {
  const found = undoTarget(unique)
  const { sent, requested } = marksNow().marks
  return found && offersUndo({ member: true, sent, requested }, { key: unique }) ? found : undefined
}

/**
 * The tree menu's "Copy to workspace…" (story 678) and "Undo change" for an item marked as
 * changed, the first alone while the workspace is sent, and none for any other; `send` runs each as the tree runs its own changes, answered
 * `{ ok, message }`.
 */
export function undoChoices(host, unique, send) {
  const found = undoTarget(unique)
  if (!found) return []
  const { workspace, target } = found
  const item = 'page' in target ? { page: target.page } : { path: target.path }
  const answered = (run) =>
    send(() =>
      run().then(
        () => ({ ok: true }),
        (error) => ({ ok: false, message: error.message }),
      ),
    )
  const copy = {
    label: COPY_LABEL,
    icon: 'icon-documents',
    run: () => answered(() => copyChange(host, workspace, { name: target.name, item })),
  }
  if (!undoableTarget(unique)) return [copy]
  return [
    copy,
    {
      label: UNDO_LABEL,
      icon: 'icon-undo',
      run: () =>
        send(() =>
          undoChange(host, workspace.key, { name: target.name, item }).then(
            () => ({ ok: true }),
            (error) => ({ ok: false, message: error.message }),
          ),
        ),
    },
  ]
}

/** Draws `host` again whenever the marks are read, so its menus offer what they hold. */
export const watchUndo = (host) => watchMarks(() => host.requestUpdate())
