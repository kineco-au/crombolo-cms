/**
 * Story 645: Actions, a row of Components: the modules under `components/actions/`, in
 * their folders (story 713); in a workspace, its own copy of them (story 722).
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import {
  ACTIONS_CHANGED,
  deleteActionModule,
  listActions,
  renameActionModule,
  sendActionFolder,
} from './actions-client.js'
import { actionChoices, actionsUnder, usedByWords } from './actions-model.js'
import { moduleRow } from './module-model.js'
import { CromboloModuleTreeElement } from './module-tree.js'

/** Story 728: a module that has something intercepted. */
const INTERCEPTS = html`<svg
  slot="label"
  class="mark"
  role="img"
  aria-label="Intercepted off the live site"
  viewBox="0 0 24 24"
>
  <circle cx="12" cy="12" r="9"></circle>
  <path d="M10 9v6M14 9v6"></path>
</svg>`

const ROW = {
  label: 'Actions',
  icon: 'icon-flash',
  folder: 'actions',
  changed: ACTIONS_CHANGED,
  at: moduleRow('actions'),
  files: {
    list: listActions,
    rename: renameActionModule,
    remove: deleteActionModule,
    sendFolder: sendActionFolder,
  },
  choices: actionChoices,
  under: actionsUnder,
  usedBy: usedByWords,
  mark: (entry) => (entry.intercepts ? INTERCEPTS : nothing),
}

export default class CromboloActionsTreeElement extends CromboloModuleTreeElement {
  get row() {
    return ROW
  }
}

if (!customElements.get('crombolo-actions-tree'))
  customElements.define('crombolo-actions-tree', CromboloActionsTreeElement)
