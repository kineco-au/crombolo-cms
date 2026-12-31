/**
 * Story 1167: an editor with no read-only state of its own is under the client's cover where it is
 * read only, which stops the mouse alone. The keyboard is stopped here. Registered by
 * `main-read-only.js`.
 */

const CHANGES = ['beforeinput', 'paste', 'cut', 'drop']
const KEYS = ['keydown', 'keyup']

/** Whether a key changes nothing in a field: moving on, copying, a function key. */
const passes = ({ key, ctrlKey, metaKey }) =>
  ['Tab', 'Escape', 'Shift', 'Control', 'Meta', 'Alt'].includes(key) ||
  /^F\d+$/.test(key) ||
  ((ctrlKey || metaKey) && !['v', 'x', 'z', 'y', 'Enter'].includes(key))

/** The client's property marks its editor `readonly`, and covers one whose manifest has no such state. */
const isCovered = (el) =>
  el.manifest?.type === 'propertyEditorUi' &&
  !el.manifest.meta?.supportsReadOnly &&
  el.hasAttribute('readonly')

/** Whether an event would change a field that is only covered. Pure. */
export const heldFromTyping = (event) =>
  (CHANGES.includes(event.type) || !passes(event)) && event.composedPath().some(isCovered)

const hold = (event) => {
  if (!heldFromTyping(event)) return
  event.preventDefault()
  event.stopImmediatePropagation()
}

export function holdCoveredFields(target = globalThis) {
  for (const type of [...CHANGES, ...KEYS]) target.addEventListener?.(type, hold, true)
}
