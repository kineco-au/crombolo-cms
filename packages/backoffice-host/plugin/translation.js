/**
 * Pages sent for translation (story 585): each language's state on a page's Info tab, sending
 * from a page, a list or the dictionary, and the Translations screen. On a site with one
 * language none of it is there. docs/translation.md.
 */
import { readJobs } from './translation-client.js'

export const SEND_MODAL = 'Crombolo.Modal.Translation.Send'

const screen = (section) => ({
  type: 'dashboard',
  alias: `Crombolo.Dashboard.Translations.${section}`,
  name: 'Crombolo Translations',
  element: () => import('./translation-dashboard.js'),
  weight: 5,
  meta: { label: 'Translations', pathname: 'translations' },
  conditions: [{ alias: 'Umb.Condition.SectionAlias', match: `Umb.Section.${section}` }],
})

export const TRANSLATION_INFO = {
  type: 'workspaceInfoApp',
  alias: 'Crombolo.WorkspaceInfoApp.Document.Translation',
  name: 'Crombolo Page Translation Info',
  element: () => import('./translation-info.js'),
  weight: 88,
  conditions: [{ alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }],
}

export const TRANSLATION_SCREENS = [screen('Content'), screen('Translation')]

const meta = { icon: 'icon-globe', label: 'Send for translation' }

export const TRANSLATION_SENDING = [
  {
    type: 'modal',
    alias: SEND_MODAL,
    name: 'Crombolo Send For Translation',
    element: () => import('./translation-send-modal.js'),
  },
  {
    type: 'entityAction',
    kind: 'default',
    alias: 'Crombolo.EntityAction.Document.Translate',
    name: 'Crombolo Send Page For Translation',
    forEntityTypes: ['document'],
    weight: 140,
    api: () => import('./translation-action.js'),
    meta,
    conditions: [{ alias: 'Umb.Condition.EntityIsNotTrashed' }],
  },
  {
    type: 'entityAction',
    kind: 'default',
    alias: 'Crombolo.EntityAction.Dictionary.Translate',
    name: 'Crombolo Send Dictionary Item For Translation',
    forEntityTypes: ['dictionary'],
    weight: 140,
    api: () => import('./translation-action.js'),
    meta,
  },
  {
    type: 'entityBulkAction',
    kind: 'default',
    alias: 'Crombolo.EntityBulkAction.Document.Translate',
    name: 'Crombolo Send Pages For Translation',
    forEntityTypes: ['document'],
    weight: 15,
    api: () => import('./translation-bulk-action.js'),
    meta,
    conditions: [
      { alias: 'Umb.Condition.CollectionAlias', match: 'Umb.Collection.Document' },
      { alias: 'Umb.Condition.EntityIsNotTrashed' },
    ],
  },
]

/**
 * What a site shows, by its languages, its jobs and whether it takes new ones. Pure.
 *
 * @param {{ languages: object[], maySend: boolean, items: object[] }} found
 */
export const manifestsFor = ({ languages, maySend, items }) =>
  languages.length === 0
    ? []
    : [
        TRANSLATION_INFO,
        ...(maySend ? TRANSLATION_SENDING : []),
        ...(maySend || items.length > 0 ? TRANSLATION_SCREENS : []),
      ]

export const onInit = async (_host, extensionRegistry) => {
  const found = await readJobs().catch(() => undefined)
  if (found) extensionRegistry.registerMany(manifestsFor(found))
}
