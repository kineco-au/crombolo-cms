/**
 * Story 592: the History tab takes the place of Umbraco's History box on the Info view of
 * a page, a Library item and a media item (story 846). Umbraco's Links box goes too, as General
 * names the page's link (story 675). Story 714: with the tab open, its restore buttons take the
 * place of the saving ones in the bar at the foot.
 */
import { PUBLISH_TO_MAIN_ACTION } from './publish-to-main-model.js'

export const HIDDEN_HISTORY = [
  'Umb.WorkspaceInfoApp.Document.History',
  'Umb.WorkspaceInfoApp.Element.History',
  'Umb.WorkspaceInfoApp.Media.History',
  'Umb.WorkspaceInfoApp.Document.Links',
]

export const HISTORY_OPEN_CONDITION = 'Crombolo.Condition.HistoryOpen'

/** What the bar holds on every other tab. */
export const SAVING_ACTIONS = [
  'Umb.WorkspaceAction.Document.Save',
  'Umb.WorkspaceAction.Document.SaveAndPreview',
  'Umb.WorkspaceAction.Document.SaveAndPublish',
  PUBLISH_TO_MAIN_ACTION,
  'Umb.WorkspaceAction.Element.Save',
  'Umb.WorkspaceAction.Element.SaveAndPublish',
  'Umb.WorkspaceAction.Media.Save',
]

export const HISTORY_ACTIONS = [
  {
    type: 'condition',
    alias: HISTORY_OPEN_CONDITION,
    name: 'Crombolo History Open',
    api: () => import('./history-bar-condition.js'),
  },
  {
    type: 'workspaceAction',
    alias: 'Crombolo.WorkspaceAction.History.Restore',
    name: 'Crombolo Restore From History',
    api: () => import('./history-actions.js'),
    element: () => import('./history-actions.js'),
    conditions: [{ alias: HISTORY_OPEN_CONDITION }],
  },
]

export const onInit = async (_host, extensionRegistry) => {
  for (const alias of HIDDEN_HISTORY) extensionRegistry.exclude(alias)
  extensionRegistry.registerMany(HISTORY_ACTIONS)
  for (const alias of SAVING_ACTIONS)
    extensionRegistry.appendCondition(alias, { alias: HISTORY_OPEN_CONDITION, match: false })
}
