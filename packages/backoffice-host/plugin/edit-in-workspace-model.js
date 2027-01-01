/**
 * Story 1349: what *Edit in workspace* shows and does (`edit-in-workspace.js`), and a workspace
 * renamed beside its name (`workspace-rename.js`). docs/workspaces.md, "Main in the back office".
 */
import { EDIT_WORDS as W } from './main-read-only-model.js'
import { editedBy } from './workspace-drafts-model.js'

export const RENAME_WORDS = {
  open: 'Rename this workspace',
  field: 'Name of this workspace',
  cancel: 'Cancel',
  rename: 'Rename',
}

/**
 * The button and the arrow beside it, which is there once the person has a workspace to choose;
 * undefined where no workspace is offered.
 *
 * @param {{ edit: boolean, into?: boolean, busy?: boolean }} at `edit` as `howMainStands` answers it
 * @returns {{ edit: string, arrow?: string, disabled: boolean } | undefined}
 */
export const buttonOf = ({ edit, into = false, busy = false }) =>
  edit ? { edit: W.edit, ...(into ? { arrow: W.choose } : {}), disabled: busy } : undefined

/** Runs `go` unless it is running: a second press does nothing. */
export function oneAtATime(go) {
  let running = false
  return async () => {
    if (running) return
    running = true
    try {
      await go()
    } finally {
      running = false
    }
  }
}

/**
 * The workspaces under *Existing workspace*: those that change the item, the person's own before
 * others', then the rest, each otherwise as the server orders them. `label` is what is read out.
 *
 * @param {Array<{ key: string, name: string, mine: boolean, owner: string, changesThis: boolean }>} [workspaces]
 */
export function existingOf(workspaces = []) {
  const place = ({ changesThis, mine }) => (changesThis ? (mine ? 0 : 1) : 2)
  return [...workspaces]
    .sort((a, b) => place(a) - place(b))
    .map(({ key, name, changesThis, mine, owner }) => {
      const about = changesThis ? editedBy({ you: mine, owner }) : ''
      return { key, name, about, label: about ? `${name}, ${about}` : name }
    })
}

/** Whether the workspace a tab is in is the person's own to rename. */
export const mayRename = (current, workspaces) =>
  Boolean(current) && workspaces.find((w) => w.key === current.key)?.mine === true

/** The name to ask for, empty where all of it was taken out; undefined where it is the one it has. */
export function renameTo(typed, now) {
  const name = String(typed ?? '').trim()
  return name === now ? undefined : name
}
