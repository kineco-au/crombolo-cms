/**
 * Story 592: the History tab takes the place of Umbraco's History box on the Info view of
 * a page and a Library item. Media keeps its box. Story 675: a page's Info view lists what
 * changed it, below General, which names its link in place of Umbraco's Links box.
 */
export const HIDDEN_HISTORY = [
  'Umb.WorkspaceInfoApp.Document.History',
  'Umb.WorkspaceInfoApp.Element.History',
  'Umb.WorkspaceInfoApp.Document.Links',
]

export const PAGE_CHANGES_INFO = {
  type: 'workspaceInfoApp',
  alias: 'Crombolo.WorkspaceInfoApp.Document.Changes',
  name: 'Crombolo Page Changes',
  element: () => import('./page-changes.js'),
  weight: 2000,
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }],
}

export const onInit = async (_host, extensionRegistry) => {
  for (const alias of HIDDEN_HISTORY) extensionRegistry.exclude(alias)
  extensionRegistry.register(PAGE_CHANGES_INFO)
}
