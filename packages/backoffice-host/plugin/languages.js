/**
 * Story 581: one language for Content, Media and Library, chosen in the menu under Site
 * (`language-picker.js`, which `content-strip.js` draws). The content tree's own picker goes, and
 * the open item and the choice follow each other.
 */

/** Umbraco's picker over the content tree. */
export const TREE_PICKER = 'Umb.SectionSidebarItem.LanguageSelect'

const APP_LANGUAGE = 'Umb.GlobalContext.AppLanguage'

const ITEM_WORKSPACES = ['Umb.Workspace.Document', 'Umb.Workspace.Media', 'Umb.Workspace.Element']

export const LANGUAGE_FOLLOW = {
  type: 'workspaceContext',
  alias: 'Crombolo.WorkspaceContext.LanguageFollow',
  name: 'Crombolo Item Follows The Language',
  api: () => import('./language-follow.js'),
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', oneOf: ITEM_WORKSPACES }],
}

/** Umbraco's delete of a language, which only asks its name (story 839). */
const UMBRACO_DELETE = 'Umb.EntityAction.Language.Delete'

export const LANGUAGE_DELETE = {
  type: 'entityAction',
  kind: 'delete',
  alias: 'Crombolo.EntityAction.Language.Delete',
  name: 'Crombolo Delete Language',
  forEntityTypes: ['language'],
  api: () => import('./language-delete.js'),
  meta: {
    itemRepositoryAlias: 'Umb.Repository.LanguageItem',
    detailRepositoryAlias: 'Umb.Repository.Language.Detail',
  },
}

/** Whether a call changes the site's languages. */
export const changesLanguages = (method, url) =>
  method !== 'GET' && /\/management\/api\/v\d+\/language(\/|\?|$)/.test(url ?? '')

/**
 * Reads the languages again: Umbraco's context reads them once, so one added, renamed or deleted
 * is seen by starting it afresh.
 */
export function rereadLanguages(extensionRegistry) {
  const manifest = extensionRegistry.getByAlias(APP_LANGUAGE)
  if (!manifest) return
  extensionRegistry.unregister(APP_LANGUAGE)
  extensionRegistry.register(manifest)
}

export const onInit = async (_host, extensionRegistry) => {
  extensionRegistry.exclude(TREE_PICKER)
  extensionRegistry.register(LANGUAGE_FOLLOW)
  extensionRegistry.exclude(UMBRACO_DELETE)
  extensionRegistry.register(LANGUAGE_DELETE)
  const { umbHttpClient } = await import('@umbraco-cms/backoffice/http-client')
  umbHttpClient.interceptors.response.use((response, request) => {
    if (response?.ok && changesLanguages(request?.method, request?.url))
      rereadLanguages(extensionRegistry)
    return response
  })
}
