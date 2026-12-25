/**
 * Leaving the page from the sign-in dialog. Every editor of the client answers the browser's
 * `beforeunload` when it holds unsaved changes, so that is what is asked.
 */

/** Whether anything on the page would ask before it was left; nothing is shown. */
export function hasUnsaved(target = window) {
  const asked = new Event('beforeunload', { cancelable: true })
  target.dispatchEvent(asked)
  return asked.defaultPrevented
}

let leaving = false

/** Called as the app starts: a browser runs `beforeunload` listeners in the order they were added. */
export function watchLeaving(target = window) {
  target.addEventListener('beforeunload', (event) => leaving && event.stopImmediatePropagation(), {
    capture: true,
  })
}

/** Lets the page go without the browser's own prompt: the dialog has asked, or nothing is unsaved. */
export function leaveWithoutAsking() {
  leaving = true
}

/** For when the page did not go after all. */
export function stay() {
  leaving = false
}
