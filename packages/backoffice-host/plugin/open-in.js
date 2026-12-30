/** Story 716: a tab of its own opened in a workspace, by the address it is given. */

/** The address's query naming the workspace a new tab opens in (`workspaces.js`). */
export const OPEN_IN_PARAM = 'crombolo-open-in'
export const OPEN_IN_NAME_PARAM = 'crombolo-open-in-name'

/** The address that opens the item at `address` in another workspace, in a tab of its own. Pure. */
export function openThereAddress(address, workspace) {
  const to = new URL(address)
  to.searchParams.set(OPEN_IN_PARAM, workspace.key)
  to.searchParams.set(OPEN_IN_NAME_PARAM, workspace.name)
  return to.toString()
}

/** A page's address in the back office at `base`. Pure. */
export const pageAddress = (base, page) =>
  new URL(`section/content/workspace/document/edit/${page}`, base).toString()

/**
 * The workspace an address asks a new tab to open in, `{ key, name }`, and the address without
 * it; undefined where it asks none. Pure.
 */
export function openedIn(href) {
  const at = new URL(href)
  const key = at.searchParams.get(OPEN_IN_PARAM)
  if (!key) return undefined
  const name = at.searchParams.get(OPEN_IN_NAME_PARAM) ?? ''
  at.searchParams.delete(OPEN_IN_PARAM)
  at.searchParams.delete(OPEN_IN_NAME_PARAM)
  return { workspace: { key, name }, href: at.toString() }
}
