/**
 * Story 1118: *Unpublish…* and *Publish…* on a page in Main: which it has, what each asks and where
 * they are. Pure. docs/workspaces.md, "Main in the back office".
 */
import { IN_WORKSPACE } from './main-read-only-model.js'

export const OFFERED_IN_MAIN = 'Crombolo.Condition.OfferedInMain'

/** Umbraco's own in the tree's menu, shown in a workspace alone. */
export const UNPUBLISHES_ONE = 'Umb.EntityAction.Document.Unpublish'

export const MADE_ACTIONS = [
  { action: 'unpublish', name: 'Unpublish', label: 'Unpublish…', icon: 'icon-globe' },
  { action: 'bring-back', name: 'Publish', label: 'Publish…', icon: 'icon-globe' },
]

export const MADE_WORDS = {
  publish: 'Publish',
  languages: 'Which languages?',
}

/**
 * @typedef {{ live: boolean, cultures?: Array<{ culture: string, live: boolean }>, may?: { unpublish?: boolean, bringBack?: boolean } }} StandsInMain
 */

const taken = (action) => action === 'unpublish'

/**
 * Whether a page has the action: there is something of it to take down, or to put up, and the
 * person may.
 *
 * @param {StandsInMain | undefined} stands
 * @param {string} action
 */
export function offers(stands, action) {
  if (!stands) return false
  const down = taken(action)
  if (!(down ? stands.may?.unpublish : stands.may?.bringBack)) return false
  const parts = stands.cultures?.length ? stands.cultures : [stands]
  return parts.some(({ live }) => live === down)
}

/**
 * The languages an action is for, and whether to ask which: a page in several is asked of.
 *
 * @param {StandsInMain} stands
 * @param {string} action
 * @returns {{ ask: boolean, cultures: string[] | undefined }}
 */
export function toAsk({ cultures = [] }, action) {
  if (cultures.length === 0) return { ask: false, cultures: undefined }
  return {
    ask: cultures.length > 1,
    cultures: cultures.filter(({ live }) => live === taken(action)).map(({ culture }) => culture),
  }
}

/** Both in the bar, left of *Edit in workspace*, and in the tree's menu. */
export const madeForPageManifests = ({ bar, menu }) =>
  MADE_ACTIONS.flatMap(({ action, name, label, icon }) => {
    const conditions = [
      { alias: 'Umb.Condition.EntityIsNotTrashed' },
      { alias: IN_WORKSPACE, match: false },
      { alias: OFFERED_IN_MAIN, match: action },
    ]
    return [
      {
        type: 'workspaceAction',
        kind: 'default',
        alias: `Crombolo.WorkspaceAction.Document.${name}InMain`,
        name: `Crombolo Document ${name} In Main`,
        weight: 80,
        api: bar,
        meta: { label, look: 'outline', action },
        conditions: [
          { alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' },
          ...conditions,
        ],
      },
      {
        type: 'entityAction',
        kind: 'default',
        alias: `Crombolo.EntityAction.Document.${name}InMain`,
        name: `Crombolo Document ${name} In Main Menu`,
        forEntityTypes: ['document'],
        weight: 500,
        api: menu,
        meta: { icon, label, action },
        conditions,
      },
    ]
  })
