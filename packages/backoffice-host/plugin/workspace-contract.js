/**
 * The person's workspace as back-office code sees it (story 553): how a tab keeps it, the two
 * events about it, and the two functions `@crombolo/crombolo/workspace` exports. The plugin and
 * that subpath both read this module, and a site's code bundles it as a copy, so what is kept
 * and said here is a contract between releases (docs/extensions.md, "The person's workspace").
 * It imports nothing but `sides.js`, which is pure.
 */
import { currentSide } from './sides.js'

/** `sessionStorage`: the workspace chosen in the tab, `{ key, name }`; `{ key: 'shared', name: 'Shared' }` for Shared where one is required; absent for none chosen. */
export const CHOSEN_KEY = 'crombolo.workspace'

/** `sessionStorage`: where the site requires a workspace, the person's own, `{ key, name }`; absent elsewhere. */
export const OWN_KEY = 'crombolo.workspace.own'

/** On `window`, with `{ key, name }`, each time the tab's workspace changes. */
export const WORKSPACE_CHOSEN = 'crombolo:workspace-chosen'

/**
 * On `window`, cancelable, with `{ key, resolve, reject }`: asks the back office to switch. The
 * back office cancels it to take it on, and resolves with `{ key, name }` once switched.
 */
export const CHOOSE_WORKSPACE = 'crombolo:choose-workspace'

export const SHARED = Object.freeze({ key: 'shared', name: 'Shared' })

/** Why a choice is refused, the same wherever it is made. */
export const CHOICE_WORDS = {
  off: 'Workspaces are off here.',
  live: 'The live side has no workspaces.',
  unknown: 'No open workspace has that key.',
  lookOnly: 'You may look at it, not work in it.',
  stayed: 'Stayed on the page with unsaved changes.',
}

const parsed = (raw) => {
  try {
    const value = raw ? JSON.parse(raw) : undefined
    return typeof value?.key === 'string' && value.key !== ''
      ? { key: value.key, name: String(value.name ?? '') }
      : undefined
  } catch {
    return undefined
  }
}

/** A workspace kept under `key` in `storage`, or undefined. */
export const readStored = (key, storage = globalThis.sessionStorage) => {
  try {
    return parsed(storage?.getItem(key))
  } catch {
    return undefined
  }
}

/** Keeps a workspace under `key` in `storage`, or with none, removes it. */
export const writeStored = (key, workspace, storage = globalThis.sessionStorage) => {
  try {
    if (workspace)
      storage?.setItem(key, JSON.stringify({ key: workspace.key, name: workspace.name }))
    else storage?.removeItem(key)
  } catch {}
}

/**
 * The workspace a tab works in, as the switch shows it: the one chosen, Shared, or with
 * none chosen, the person's own where one is required, else Shared. Pure.
 */
export const shownWorkspace = (chosen, own) => {
  if (chosen?.key === SHARED.key) return { ...SHARED }
  if (chosen?.key) return { key: chosen.key, name: chosen.name }
  if (own?.key) return { key: own.key, name: own.name }
  return { ...SHARED }
}

/**
 * The workspace the person is working in: `{ key, name }`, `{ key: 'shared', name: 'Shared' }`,
 * or undefined on the live side, which is in none.
 */
export function currentWorkspace({
  storage = globalThis.sessionStorage,
  side = currentSide(),
} = {}) {
  if (side === 'live') return undefined
  return shownWorkspace(readStored(CHOSEN_KEY, storage), readStored(OWN_KEY, storage))
}

/**
 * Puts the person in a workspace, by its key, or in Shared with `'shared'`, as the switch
 * does. Resolves with `{ key, name }` once switched; rejects with the switch's words where
 * they may not use it, or stay on a page with unsaved changes.
 */
export function chooseWorkspace(key, target = globalThis.window) {
  return new Promise((resolve, reject) => {
    const asked = new CustomEvent(CHOOSE_WORKSPACE, {
      cancelable: true,
      detail: { key: String(key), resolve, reject },
    })
    if (!target || target.dispatchEvent(asked)) reject(new Error(CHOICE_WORDS.off))
  })
}
