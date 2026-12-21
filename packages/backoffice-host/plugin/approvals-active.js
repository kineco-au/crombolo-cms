/**
 * Tells what shows a workflow that workflows changed (story 234): the designer calls
 * `approvalsChanged()` after a save, a delete or the switch, and a page's Info tab looks again.
 */

const listeners = new Set()

/** Asks everything watching to look again. */
export function approvalsChanged() {
  for (const listener of listeners) listener()
}

/** Calls `listener` each time approvals may have changed; answers how to stop. */
export function watchApprovals(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
