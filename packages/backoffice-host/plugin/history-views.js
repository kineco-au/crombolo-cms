/**
 * Story 592: the History tab takes the place of Umbraco's History box on the Info view of
 * a page and a Library item. Media keeps its box.
 */
export const HIDDEN_HISTORY = [
  'Umb.WorkspaceInfoApp.Document.History',
  'Umb.WorkspaceInfoApp.Element.History',
]

export const onInit = async (_host, extensionRegistry) => {
  for (const alias of HIDDEN_HISTORY) extensionRegistry.exclude(alias)
}
