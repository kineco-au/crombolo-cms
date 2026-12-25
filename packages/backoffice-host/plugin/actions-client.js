/**
 * Story 645: the site's server actions: listed and read from Main through the back office's
 * own API, saved through the components' file API as any component is.
 */
import { moduleFiles } from './module-client.js'

/**
 * Told on `window` once a module or folder is saved, made, renamed or deleted, so the tree and
 * screens read it again; a rename's `detail` is `{ from, to }`.
 */
export const ACTIONS_CHANGED = 'crombolo:actions-changed'

export const actionFiles = moduleFiles('actions')

/** Every action module, with its actions and where each is used. */
export const listActions = actionFiles.list

export const renameActionModule = actionFiles.rename
export const deleteActionModule = actionFiles.remove
export const sendActionFolder = actionFiles.sendFolder
