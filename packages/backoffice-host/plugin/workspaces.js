/**
 * Workspaces in the back office (story 384). Where workspaces are on: every
 * Management API call goes in this tab's workspace; every tree marks what it holds
 * (`item-marks.js`); a
 * page's Info shows how it differs from Main, and that another workspace changed it;
 * and where a workspace is
 * required, Main is looked at only. The switch at the head of Content is
 * `workspace-switch.js`; every switch goes through `workspace-choosing.js`, made here. With
 * workspaces off, none of this shows.
 */
import { umbHttpClient } from '@umbraco-cms/backoffice/http-client'
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal'
import { reopenSection } from './live-site.js'
import { backOfficeBase, below, currentSide } from './sides.js'
import { installSwitcher, mayLeave, ownOf } from './workspace-choosing.js'
import { onceKnown, tellWorkspacesChanged, workspacesApi } from './workspace-client.js'
import { OWN_KEY, writeStored } from './workspace-contract.js'

export const WORKSPACE_INFO = {
  type: 'workspaceInfoApp',
  alias: 'Crombolo.WorkspaceInfoApp.Workspace',
  name: 'Crombolo Workspace Info',
  element: () => import('./workspace-info.js'),
  weight: 900,
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }],
}

export const SHARED_READ_ONLY = {
  type: 'workspaceContext',
  alias: 'Crombolo.WorkspaceContext.SharedReadOnly',
  name: 'Crombolo Shared Read Only',
  api: () => import('./workspace-shared-guard.js'),
  conditions: [
    {
      alias: 'Umb.Condition.WorkspaceAlias',
      oneOf: ['Umb.Workspace.Document', 'Umb.Workspace.Media'],
    },
  ],
}

/** Story 677: an item the tab's workspace changed, which "Undo change" can put back. */
export const CHANGED_IN_WORKSPACE = 'Crombolo.Condition.ChangedInWorkspace'

/** Story 677: what "Undo change" is offered on, in its tree menu and its own Actions. */
export const UNDO_ENTITY_TYPES = [
  'document',
  'media',
  'element',
  'document-blueprint',
  'document-type',
  'media-type',
  'data-type',
  'template',
  'partial-view',
  'stylesheet',
  'script',
]

export const UNDO_CHANGE = [
  {
    type: 'condition',
    alias: CHANGED_IN_WORKSPACE,
    name: 'Crombolo Changed In Workspace',
    api: () => import('./workspace-undo-condition.js'),
  },
  {
    type: 'entityAction',
    kind: 'default',
    alias: 'Crombolo.EntityAction.UndoChange',
    name: 'Crombolo Undo Change',
    forEntityTypes: UNDO_ENTITY_TYPES,
    weight: 50,
    api: () => import('./workspace-undo-action.js'),
    meta: { icon: 'icon-undo', label: 'Undo change' },
    conditions: [{ alias: CHANGED_IN_WORKSPACE }],
  },
  // Story 678: beside it, above.
  {
    type: 'entityAction',
    kind: 'default',
    alias: 'Crombolo.EntityAction.CopyChange',
    name: 'Crombolo Copy Change',
    forEntityTypes: UNDO_ENTITY_TYPES,
    weight: 51,
    api: () => import('./workspace-copy-action.js'),
    meta: { icon: 'icon-documents', label: 'Copy to workspace…' },
    conditions: [{ alias: CHANGED_IN_WORKSPACE }],
  },
]

/** Story 679: an item Main has changed since the tab's workspace's copy of it began. */
export const CHANGED_IN_MAIN_CONDITION = 'Crombolo.Condition.ChangedInMain'

/** Story 679: the screens of the items "Update from Main" is offered on. */
export const UPDATE_WORKSPACES = [
  'Umb.Workspace.Document',
  'Umb.Workspace.Media',
  'Umb.Workspace.Element',
  'Umb.Workspace.DocumentBlueprint',
  'Umb.Workspace.DocumentType',
  'Umb.Workspace.MediaType',
  'Umb.Workspace.DataType',
  'Umb.Workspace.Template',
  'Umb.Workspace.PartialView',
  'Umb.Workspace.Stylesheet',
  'Umb.Workspace.Script',
]

export const UPDATE_FROM_MAIN = [
  {
    type: 'condition',
    alias: CHANGED_IN_MAIN_CONDITION,
    name: 'Crombolo Changed In Main',
    api: () => import('./workspace-update-condition.js'),
  },
  // Above Copy to workspace… and Undo change.
  {
    type: 'entityAction',
    kind: 'default',
    alias: 'Crombolo.EntityAction.UpdateFromMain',
    name: 'Crombolo Update From Main',
    forEntityTypes: UNDO_ENTITY_TYPES,
    weight: 52,
    api: () => import('./workspace-update-action.js'),
    meta: { icon: 'icon-sync', label: 'Update from Main' },
    conditions: [{ alias: CHANGED_IN_MAIN_CONDITION }],
  },
  // The "Changed in Main" line at the top of the item's screen.
  {
    type: 'workspaceContext',
    alias: 'Crombolo.WorkspaceContext.ChangedInMain',
    name: 'Crombolo Changed In Main Line',
    api: () => import('./workspace-update-line.js'),
    conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', oneOf: UPDATE_WORKSPACES }],
  },
]

/** Umbraco's leave-without-saving prompt, as its modal manager opens it. */
const DISCARD_PROMPT = 'Umb.Modal.DiscardChanges'

/**
 * The next leave-without-saving prompt the modal manager opens, and its answer: true for
 * Discard, false for Stay. Those open as it is asked for are not it.
 */
const discardWatcher = (host) => async () => {
  const manager = await host.getContext(UMB_MODAL_MANAGER_CONTEXT).catch(() => undefined)
  let open = () => {}
  let answer = () => {}
  const opened = new Promise((resolve) => {
    open = resolve
  })
  const answered = new Promise((resolve) => {
    answer = resolve
  })
  let before
  let found = false
  const watching = manager?.modals.subscribe((modals) => {
    if (!before) {
      before = new Set(modals)
      return
    }
    const prompt = modals.find((m) => !before.has(m) && String(m.alias) === DISCARD_PROMPT)
    if (!prompt || found) return
    found = true
    open()
    prompt.onSubmit().then(
      () => answer(true),
      () => answer(false),
    )
  })
  return { opened, answer: answered, stop: () => watching?.unsubscribe() }
}

export const onInit = async (host, extensionRegistry) => {
  const asked = workspacesApi.mine().catch(() => undefined)
  umbHttpClient.interceptors.request.use(onceKnown(asked))
  const mine = await asked
  writeStored(OWN_KEY, ownOf(mine))
  if (!mine?.enabled) return
  // Story 553: the one place the tab's workspace is switched, in place.
  installSwitcher({
    mine: () => workspacesApi.mine(),
    list: () => workspacesApi.list(),
    side: () => currentSide(),
    path: () => below(location.pathname, backOfficeBase()),
    sections: () => extensionRegistry.getAllExtensions().filter((e) => e?.type === 'section'),
    mayLeave: () =>
      mayLeave({
        target: window,
        away: `${backOfficeBase()}crombolo-switching-workspace`,
        watchDiscard: discardWatcher(host),
      }),
    reopen: reopenSection,
  })
  // Whatever was just saved may be a change in the workspace: its controls count again.
  umbHttpClient.interceptors.response.use((response, request) => {
    if (response?.ok && request?.method && request.method !== 'GET') tellWorkspacesChanged()
    return response
  })
  // What the workspace holds is marked beside each item, in every tree, by one element.
  await import('./item-marks.js')
  extensionRegistry.register(WORKSPACE_INFO)
  extensionRegistry.registerMany(UNDO_CHANGE)
  extensionRegistry.registerMany(UPDATE_FROM_MAIN)
  if (mine.required) extensionRegistry.register(SHARED_READ_ONLY)
}
