/**
 * Story 714: what the History tab open on an item puts in the bar at the foot of the screen, in
 * place of Save and Save and publish: its restore buttons. Kept by the item's key; with two
 * tabs open side by side, the one used last has the bar.
 */
const tabs = new Map()
const listeners = new Set()

const tell = () => {
  for (const listener of listeners) listener()
}

/** `actions` are `{ label, look, disabled, run }`, in order. */
export function showBar(tab, key, actions) {
  tabs.delete(tab)
  tabs.set(tab, { key, actions })
  tell()
}

export function hideBar(tab) {
  if (tabs.delete(tab)) tell()
}

/** The buttons for an item, none when its draft is chosen; undefined with no History tab open. */
export const barOf = (key) => [...tabs.values()].findLast((tab) => tab.key === key)?.actions

export function onBar(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
