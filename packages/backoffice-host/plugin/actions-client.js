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

const files = moduleFiles('actions')

/** Every action module, with its actions and where each is used. */
export const listActions = files.list

/** One module's text, as Main has it. */
export const readActionModule = files.read

/** What a new module starts as. */
export const readNewAction = files.readNew

/** Saves a module in Main: refused unless the person may change code and it is not locked. */
export const saveActionModule = files.save

/** Makes a module in `folder`, `''` the top. */
export const createActionModule = files.create

export const renameActionModule = files.rename
export const deleteActionModule = files.remove
export const sendActionFolder = files.sendFolder
