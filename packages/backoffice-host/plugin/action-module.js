/**
 * Story 645: one action module, opened from Components' Actions row: its actions and where each
 * is used, following the code as it is written (story 759). Story 728: what each action has
 * intercepted, and by whose rule.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { ACTIONS_CHANGED, actionFiles } from './actions-client.js'
import {
  ACTIONS,
  actionsAsEdited,
  actionsCount,
  actionsReadOnlyWords,
  codeHref,
  interceptedOf,
  midLine,
  ruleOf,
  usedByHref,
  usersOf,
} from './actions-model.js'
import { CromboloModuleEditorElement, url } from './module-editor.js'

/** Words, linked to the file they are about when that is another than the one open. */
const from = ({ says, path }, open) =>
  path && path !== `actions/${open}` ? html`<a href=${url(codeHref(path))}>${says}</a>` : says

function intercepted(action, open) {
  const found = interceptedOf(action)
  const rule = ruleOf(action)
  return html`<span class="used"
      >Intercepted:
      ${
        found.length === 0
          ? 'nothing'
          : found.map(
              (one, n) =>
                html`${n > 0 ? ', ' : ''}${from(one.ours ? { ...one, says: midLine(one.says) } : one, open)}`,
            )
      }</span
    >${
      rule
        ? html`<span class="used">Rule: ${from({ ...rule, says: midLine(rule.says) }, open)}</span>`
        : nothing
    }`
}

const ROW = {
  making: 'A new action',
  heading: 'Actions',
  folder: 'actions',
  changed: ACTIONS_CHANGED,
  at: ACTIONS,
  files: actionFiles,
  readOnlyWords: actionsReadOnlyWords,
  staysSaving: true,
  items: actionsAsEdited,
  count: actionsCount,
  item: (action, open) => html`<code>${action.id}</code>
    ${
      action.usedBy.length > 0
        ? html`<span class="used"
            >Used by
            ${usersOf(action).map(
              (use, n) => html`${n > 0 ? ', ' : ''}<a href=${url(usedByHref(use))}>${use.name}</a>`,
            )}</span
          >`
        : nothing
    }
    ${action.unsaved ? nothing : intercepted(action, open)}`,
}

export default class CromboloActionModuleElement extends CromboloModuleEditorElement {
  get row() {
    return ROW
  }

  static styles = [
    CromboloModuleEditorElement.styles,
    css`
      code {
        font-weight: 700;
      }
      a {
        color: var(--uui-color-interactive-emphasis);
      }
      .used {
        color: var(--uui-color-text-alt);
        font-size: var(--uui-type-small-size);
      }
      .problem {
        white-space: normal;
      }
    `,
  ]
}

if (!customElements.get('crombolo-action-module'))
  customElements.define('crombolo-action-module', CromboloActionModuleElement)
