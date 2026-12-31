/**
 * Workspaces in the back office (story 384). Main is read only (story 1114). For whoever may
 * work in one: every Management API call goes in this tab's workspace; every tree marks what it holds
 * (`item-marks.js`); a
 * page's Info shows how it differs from Main, and that another workspace changed it.
 * The switch at the head of Content is
 * `workspace-switch.js`; every switch goes through `workspace-choosing.js`, made here.
 */
import { umbHttpClient } from '@umbraco-cms/backoffice/http-client'
import { UMB_MODAL_MANAGER_CONTEXT } from '@umbraco-cms/backoffice/modal'
import { saysBlueprint } from './blueprint-of-page.js'
import { LOCKED_WORKSPACES } from './content-locked.js'
import { reopenSection } from './live-site.js'
import { registerEditInWorkspace, registerMainReadOnly, tellMain } from './main-read-only.js'
import { IN_WORKSPACE } from './main-read-only-model.js'
import { openedIn } from './open-in.js'
import { backOfficeBase, below, currentSide } from './sides.js'
import { installSwitcher, mayLeave } from './workspace-choosing.js'
import {
  onceKnown,
  tellWorkspacesChanged,
  UNDO_ENTITY_TYPES,
  workspacesApi,
} from './workspace-client.js'
import { CHOSEN_KEY, writeStored } from './workspace-contract.js'
import { installWorkspaceGone, startsInWorkspace, watchRefusals } from './workspace-gone.js'

export const WORKSPACE_INFO = {
  type: 'workspaceInfoApp',
  alias: 'Crombolo.WorkspaceInfoApp.Workspace',
  name: 'Crombolo Workspace Info',
  element: () => import('./workspace-info.js'),
  weight: 900,
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }],
}

/** Story 668: an item in a workspace waiting for approval is read only. */
export const SENT_READ_ONLY = {
  type: 'workspaceContext',
  alias: 'Crombolo.WorkspaceContext.WorkspaceSent',
  name: 'Crombolo Workspace Sent',
  api: () => import('./workspace-sent-guard.js'),
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', oneOf: LOCKED_WORKSPACES }],
}

/** Story 677: an item the tab's workspace changed, which "Undo change" can put back. */
export const CHANGED_IN_WORKSPACE = 'Crombolo.Condition.ChangedInWorkspace'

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
    conditions: [{ alias: CHANGED_IN_WORKSPACE, whileOpen: true }],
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
]

/** Story 691: Umbraco's own rollback, kept to Main; the workspace's screen in one. */
export const UMBRACO_ROLLBACKS = [
  'Umb.EntityAction.Document.Rollback',
  'Umb.EntityAction.Element.Rollback',
]

export const ROLLBACK_IN_WORKSPACE = [
  ...[
    ['Document', 'document', 'Umb.Condition.UserPermission.Document', 'Umb.Document.Rollback'],
    ['Element', 'element', 'Umb.Condition.UserPermission.Element', 'Umb.Element.Rollback'],
  ].map(([name, entityType, permission, verb]) => ({
    type: 'entityAction',
    kind: 'default',
    alias: `Crombolo.EntityAction.${name}.Rollback`,
    name: `Crombolo ${name} Rollback In Workspace`,
    forEntityTypes: [entityType],
    weight: 500,
    api: () => import('./workspace-rollback.js'),
    meta: { icon: 'icon-history', label: '#actions_rollback' },
    conditions: [
      { alias: permission, allOf: [verb] },
      { alias: 'Umb.Condition.EntityIsNotTrashed' },
      { alias: IN_WORKSPACE, match: true },
    ],
  })),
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
  // Story 716: a tab opened on a page in another workspace ("Open it there") starts in it.
  const opening = openedIn(location.href)
  if (opening) {
    writeStored(CHOSEN_KEY, opening.workspace)
    history.replaceState(history.state, '', opening.href)
  }
  // Story 1114: at once, so nothing in Main is open to typing while the site is asked.
  registerMainReadOnly(extensionRegistry)
  // Story 841: a tab whose workspace has gone is loaded again in Main, before anything is asked.
  const asked = workspacesApi
    .mine()
    .catch(() => undefined)
    .then(async (mine) =>
      !mine?.enabled || (await startsInWorkspace(mine, host)) ? mine : new Promise(() => {}),
    )
  // Before the covered prompt keeps its copy of a request, so that one sent again says it too.
  umbHttpClient.interceptors.request.use((request) => saysBlueprint(request, location.pathname))
  umbHttpClient.interceptors.request.use(onceKnown(asked))
  const mine = await asked
  tellMain(mine)
  // Story 1114: a change asked for in Main's trees is asked where, before it is made.
  const { installMainAsk } = await import('./main-ask.js')
  installMainAsk(host, umbHttpClient)
  if (!mine?.enabled) return
  installWorkspaceGone()
  umbHttpClient.interceptors.response.use(watchRefusals)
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
  // Stories 792 and 1115: a change saved in a workspace says which.
  const { installSavedIn } = await import('./saved-in.js')
  installSavedIn(host, umbHttpClient)
  // Story 669: what no workspace holds and a workflow covers asks for its reason.
  const { installCoveredPrompt } = await import('./covered-prompt.js')
  installCoveredPrompt(umbHttpClient)
  // Story 789: one in the way of a scheduled workspace is asked about, then made.
  const { installScheduledPrompt } = await import('./scheduled-prompt.js')
  installScheduledPrompt()
  // Not on a locked site, whose own line says where it is edited.
  if (!mine.contentLocked) {
    await registerEditInWorkspace(extensionRegistry)
    const { registerMadeForPage } = await import('./made-for-page.js')
    registerMadeForPage(extensionRegistry)
  }
  // Story 793: a page's bar in a workspace, whose pages go live with it.
  const { registerWorkspaceBar } = await import('./workspace-bar.js')
  registerWorkspaceBar(extensionRegistry, IN_WORKSPACE)
  const { installNowLive } = await import('./workspace-now-live.js')
  installNowLive()
  // Story 1121: once, where the drafts they had in Main are now.
  const { sayDraftsMoved } = await import('./workspace-moved.js')
  void sayDraftsMoved()
  // Story 682: a change taking someone's rights away hands their open workspaces over.
  const { installHandoverPrompt } = await import('./handover-prompt.js')
  installHandoverPrompt(umbHttpClient)
  // Whatever was just saved may be a change in the workspace: its controls count again.
  umbHttpClient.interceptors.response.use((response, request) => {
    if (response?.ok && request?.method && request.method !== 'GET') tellWorkspacesChanged()
    return response
  })
  // What the workspace holds is marked beside each item, in every tree, by one element.
  await import('./item-marks.js')
  // And said at the top of an item's screen.
  await import('./screen-banner.js')
  extensionRegistry.register(WORKSPACE_INFO)
  extensionRegistry.register(SENT_READ_ONLY)
  extensionRegistry.registerMany(UNDO_CHANGE)
  extensionRegistry.registerMany(UPDATE_FROM_MAIN)
  extensionRegistry.registerMany(ROLLBACK_IN_WORKSPACE)
  for (const alias of UMBRACO_ROLLBACKS)
    extensionRegistry.appendCondition(alias, { alias: IN_WORKSPACE, match: false })
}
