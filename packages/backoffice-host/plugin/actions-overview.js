/**
 * Story 713: what the Actions row of Components opens: every action of the site, with what uses
 * it and what it has intercepted (story 728), or the module, or the new one, the address names
 * (`action-module.js`).
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import './action-module.js'
import { ACTIONS_CHANGED, listActions } from './actions-client.js'
import {
  actionModuleHref,
  actionsCount,
  actionsReadOnlyWords,
  codeHref,
  interceptedOf,
  newActionHref,
  openedAt,
  ruleOf,
  usedByHref,
  usersOf,
} from './actions-model.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const RELOADS = ['crombolo:definitions-changed', ACTIONS_CHANGED, WORKSPACE_CHOSEN]

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

export default class CromboloActionsOverviewElement extends UmbLitElement {
  static properties = {
    _list: { state: true },
    _opened: { state: true },
  }

  #load = async () => {
    const list = await listActions()
    if (list.ok) this._list = list
  }

  #follow = () => {
    this._opened = openedAt(location.pathname, location.search)?.kind ?? this._opened
  }

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    this.#load()
    for (const event of RELOADS) window.addEventListener(event, this.#load)
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    for (const event of RELOADS) window.removeEventListener(event, this.#load)
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  render() {
    if (this._opened === 'module' || this._opened === 'new')
      return html`<crombolo-action-module></crombolo-action-module>`
    if (!this._list) return html`<div class="list"><uui-loader></uui-loader></div>`
    const { modules, editable, readOnlyBecause } = this._list
    const words = actionsReadOnlyWords(readOnlyBecause)
    const actions = modules.flatMap((module) =>
      module.actions.map((action) => ({ ...action, module: module.path })),
    )
    return html`<div class="list">
      <header>
        <uui-icon name="icon-flash"></uui-icon>
        <h1>Actions</h1>
        <uui-tag look="secondary">${actionsCount(actions.length)}</uui-tag>
        ${
          editable
            ? html`<uui-button
                class="create"
                color="default"
                look="outline"
                label="New action"
                @click=${() => window.history.pushState(null, '', url(newActionHref()))}
              ></uui-button>`
            : nothing
        }
      </header>
      ${words ? html`<uui-box class="read-only"><p role="status">${words}</p></uui-box>` : nothing}
      ${actions.length === 0 ? html`<p>There are no actions yet.</p>` : this.#table(actions)}
    </div>`
  }

  #table(actions) {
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

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    .list {
      padding: var(--uui-size-layout-1);
    }
    header {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
      margin-bottom: var(--uui-size-space-4);
    }
    header uui-icon {
      color: var(--uui-color-interactive-emphasis);
    }
    h1 {
      margin: 0;
      font-size: var(--uui-type-h4-size);
      font-weight: 900;
      line-height: 1.4;
    }
    .create {
      margin-left: auto;
    }
    .read-only {
      margin-bottom: var(--uui-size-space-5);
    }
    uui-table {
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      overflow: hidden;
    }
    uui-table-head-cell {
      background: var(--uui-box-header-background, var(--uui-color-surface));
      color: var(--uui-box-header-color, var(--uui-color-text));
    }
    uui-table-cell {
      vertical-align: top;
      overflow-wrap: anywhere;
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
    .action {
      font-weight: 700;
      text-decoration: none;
    }
    .nothing {
      color: var(--uui-color-text-alt);
    }
  `
}

if (!customElements.get('crombolo-actions-overview'))
  customElements.define('crombolo-actions-overview', CromboloActionsOverviewElement)
