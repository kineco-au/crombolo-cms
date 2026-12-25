/**
 * Story 713: what the Actions row of Components opens: every action of the site, with what uses
 * it and what it has intercepted (story 728), or the module, or the new one, the address names
 * (`action-module.js`).
 */
import { css, html, repeat } from '@umbraco-cms/backoffice/external/lit'
import './action-module.js'
import { ACTIONS_CHANGED, actionFiles } from './actions-client.js'
import {
  ACTIONS,
  actionModuleHref,
  actionsCount,
  actionsReadOnlyWords,
  codeHref,
  interceptedOf,
  ruleOf,
  usedByHref,
  usersOf,
} from './actions-model.js'
import { url } from './module-editor.js'
import { CromboloModuleOverviewElement, tableStyles } from './module-overview.js'

const ROW = {
  label: 'Actions',
  icon: 'icon-flash',
  making: 'New action',
  editor: html`<crombolo-action-module></crombolo-action-module>`,
  changed: ACTIONS_CHANGED,
  at: ACTIONS,
  files: actionFiles,
  items: ({ modules }) =>
    modules.flatMap((module) =>
      module.actions.map((action) => ({ ...action, module: module.path })),
    ),
  count: actionsCount,
  readOnlyWords: actionsReadOnlyWords,
}

export default class CromboloActionsOverviewElement extends CromboloModuleOverviewElement {
  get row() {
    return ROW
  }

  rows(actions) {
    if (actions.length === 0) return html`<p>There are no actions yet.</p>`
    return html`<uui-table aria-label="Actions">
      <uui-table-column style="width: 24%"></uui-table-column>
      <uui-table-column style="width: 26%"></uui-table-column>
      <uui-table-column style="width: 34%"></uui-table-column>
      <uui-table-column style="width: 16%"></uui-table-column>
      <uui-table-head>
        <uui-table-head-cell>Action</uui-table-head-cell>
        <uui-table-head-cell>Used by</uui-table-head-cell>
        <uui-table-head-cell>Intercepted</uui-table-head-cell>
        <uui-table-head-cell>Rule</uui-table-head-cell>
      </uui-table-head>
      ${repeat(
        actions,
        (action) => action.id,
        (action) => {
          const found = interceptedOf(action)
          const rule = ruleOf(action)
          return html`<uui-table-row>
            <uui-table-cell
              ><a class="action" href=${url(actionModuleHref(action.module))}
                ><code>${action.id}</code></a
              ></uui-table-cell
            >
            <uui-table-cell
              >${usersOf(action).map(
                (use, n) =>
                  html`${n > 0 ? ', ' : ''}<a href=${url(usedByHref(use))}>${use.name}</a>`,
              )}</uui-table-cell
            >
            <uui-table-cell
              >${
                found.length > 0
                  ? found.map((one) => one.says).join(', ')
                  : html`<span class="nothing">Nothing</span>`
              }</uui-table-cell
            >
            <uui-table-cell
              >${
                rule?.path ? html`<a href=${url(codeHref(rule.path))}>${rule.says}</a>` : rule?.says
              }</uui-table-cell
            >
          </uui-table-row>`
        },
      )}
    </uui-table>`
  }

  static styles = [
    CromboloModuleOverviewElement.styles,
    tableStyles,
    css`
      .action {
        font-weight: 700;
        text-decoration: none;
      }
      .nothing {
        color: var(--uui-color-text-alt);
      }
    `,
  ]
}

if (!customElements.get('crombolo-actions-overview'))
  customElements.define('crombolo-actions-overview', CromboloActionsOverviewElement)
