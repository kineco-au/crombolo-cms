/** Story 581: the items open in the back office, so the language picker can ask about unsaved changes. */
const open = new Set()

/** Notes an item's workspace as open; answers how to say it closed. */
export function opened(workspace) {
  open.add(workspace)
  return () => open.delete(workspace)
}

/** The open items with changes not saved yet; one still being made keeps them in every language. */
export const unsaved = () =>
  [...open].filter(
    (workspace) => !workspace.getIsNew?.() && workspace.getHasUnpersistedChanges?.() === true,
  )

/**
 * Changes the language once whoever is there has agreed to lose what is not saved.
 *
 * @param {() => Promise<boolean>} mayDiscard
 * @param {() => void} change
 * @returns {Promise<boolean>} whether it changed
 */
export async function changeLanguage(mayDiscard, change) {
  const items = unsaved()
  if (items.length > 0) {
    if (!(await mayDiscard())) return false
    for (const item of items) await item.reload?.()
  }
  change()
  return true
}
