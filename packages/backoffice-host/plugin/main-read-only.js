/**
 * Story 1114: Main is read only for what a workspace can hold (`main-read-only-model.js`).
 * Registered by `workspaces.js`: the rule and the buttons on every site, *Edit in workspace*
 * where the person may work in one.
 */
import { holdCoveredFields } from './covered-fields.js'
import { UNPUBLISHES_ONE } from './made-for-page-model.js'
import {
  editInWorkspaceManifests,
  HELD_WORKSPACES,
  IN_WORKSPACE,
  PUBLISHES_ONE,
  SAVES,
} from './main-read-only-model.js'
import { inAWorkspace } from './workspace-client.js'

export const MAIN_READ_ONLY = {
  type: 'workspaceContext',
  alias: 'Crombolo.WorkspaceContext.MainReadOnly',
  name: 'Crombolo Main Read Only',
  api: () => import('./main-read-only-guard.js'),
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', oneOf: HELD_WORKSPACES }],
}

export const IN_WORKSPACE_MANIFEST = {
  type: 'condition',
  alias: IN_WORKSPACE,
  name: 'Crombolo In Workspace',
  api: () => import('./workspace-rollback-condition.js'),
}

export function registerMainReadOnly(extensionRegistry) {
  holdCoveredFields()
  extensionRegistry.register(IN_WORKSPACE_MANIFEST)
  extensionRegistry.register(MAIN_READ_ONLY)
  for (const alias of [...SAVES, UNPUBLISHES_ONE])
    extensionRegistry.appendCondition(alias, { alias: IN_WORKSPACE, match: true })
  for (const alias of PUBLISHES_ONE) extensionRegistry.exclude(alias)
}

let tell
const told = new Promise((resolve) => {
  tell = resolve
})
let now = { locked: false, offered: false }

/** Keeps what the site says of the person's workspaces, as `GET workspaces/mine` answers. */
export function tellMain(mine) {
  const locked = mine?.contentLocked === true
  now = { locked, offered: mine?.enabled === true && !locked }
  tell()
}

/** Whether *Edit in workspace* is offered: not on a locked site, nor to somebody with no workspaces. */
export const editIsOffered = () => now.offered

/** Whether the site takes its content by change, once it is known. */
export const mainIsLocked = async () => {
  await told
  return now.locked
}

/**
 * How the plugin's own screens stand where the tab is: `readOnly` in Main, and `edit` where the
 * person is offered a workspace. A locked site keeps its settings in Main, as its own line says.
 */
export async function howMainStands() {
  await told
  const main = !inAWorkspace()
  return { readOnly: main && !now.locked, edit: main && now.offered }
}

export async function registerEditInWorkspace(extensionRegistry) {
  const { CromboloEditInWorkspaceBarElement, CromboloEditInWorkspaceAction } = await import(
    './edit-in-workspace-bar.js'
  )
  extensionRegistry.registerMany(
    editInWorkspaceManifests({
      element: CromboloEditInWorkspaceBarElement,
      api: CromboloEditInWorkspaceAction,
    }),
  )
}
