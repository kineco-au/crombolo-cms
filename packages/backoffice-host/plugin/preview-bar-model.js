/** Whether the preview's bar has room for all its apps (story 582). */

/** Whether an app stays in the bar where the others are folded away. */
export const staysInBar = (manifest) => manifest.meta?.staysInBar === true

/**
 * Whether the bar is folded now, and the window's width it needs not to be. Unfolded, `row` is how
 * wide the apps are and `room` what they have; folded, neither says, so it waits for that width.
 */
export function foldFor(was, { window, room, row }) {
  if (was.folded) return window < was.needs ? was : { folded: false }
  return row > room ? { folded: true, needs: window + row - room } : was
}
