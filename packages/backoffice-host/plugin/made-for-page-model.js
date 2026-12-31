/**
 * Story 1118: *Unpublish…* and *Publish…* on a page in Main: which it has, what each asks and where
 * they are. Story 1211: *Request to…* for whoever may change it and not publish it. Pure. docs/workspaces.md, "Main in the back office".
 */
import { IN_WORKSPACE } from './main-read-only-model.js'
import { REQUEST_LABEL, REQUEST_UNPUBLISH_LABEL, requestLabel } from './workspace-request-model.js'

export const OFFERED_IN_MAIN = 'Crombolo.Condition.OfferedInMain'

/** Umbraco's own in the tree's menu, shown in a workspace alone. */
export const UNPUBLISHES_ONE = 'Umb.EntityAction.Document.Unpublish'

export const MADE_ACTIONS = [
  { action: 'unpublish', asks: false, name: 'Unpublish', label: 'Unpublish…' },
  { action: 'bring-back', asks: false, name: 'Publish', label: 'Publish…' },
  {
    action: 'unpublish',
    asks: true,
    name: 'RequestUnpublish',
    label: `${REQUEST_UNPUBLISH_LABEL}…`,
  },
  { action: 'bring-back', asks: true, name: 'RequestPublish', label: `${REQUEST_LABEL}…` },
]

export const MADE_WORDS = {
  publish: 'Publish',
  unpublish: 'Unpublish',
  languages: 'Which languages?',
}

/** What the dialog for the languages is named, and its button. Pure. */
export const dialogLabel = (action, asks) => {
  const part = taken(action) ? MADE_WORDS.unpublish : MADE_WORDS.publish
  return asks ? requestLabel(part) : part
}

/**
 * @typedef {{ unpublish?: boolean, bringBack?: boolean }} Acts
 * @typedef {{ live: boolean, cultures?: Array<{ culture: string, live: boolean }>, may?: Acts, asks?: Acts }} StandsInMain
 */

const taken = (action) => action === 'unpublish'

/**
 * Whether a page has the action: there is something of it to take down, or to put up, and the
 * person may, or with `asks` may only ask for it.
 *
 * @param {StandsInMain | undefined} stands
 * @param {string} action
 * @param {boolean} [asks]
 */
export function offers(stands, action, asks = false) {
  if (!stands) return false
  const down = taken(action)
  const acts = asks ? stands.asks : stands.may
  if (!(down ? acts?.unpublish : acts?.bringBack)) return false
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
  MADE_ACTIONS.flatMap(({ action, asks, name, label }) => {
    const conditions = [
      { alias: 'Umb.Condition.EntityIsNotTrashed' },
      { alias: IN_WORKSPACE, match: false },
      { alias: OFFERED_IN_MAIN, match: action, asks },
    ]
    return [
      {
        type: 'workspaceAction',
        kind: 'default',
        alias: `Crombolo.WorkspaceAction.Document.${name}InMain`,
        name: `Crombolo Document ${name} In Main`,
        weight: 80,
        api: bar,
        meta: { label, look: 'outline', action, asks },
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
        meta: { icon: 'icon-globe', label, action, asks },
        conditions,
      },
    ]
  })
