/**
 * Story 713: what the Actions row of Components opens: the site's action modules, or the one,
 * or the new one, the address names (`action-module.js`).
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import './action-module.js'
import { ACTIONS_CHANGED, listActions } from './actions-client.js'
import { actionModuleHref, actionsReadOnlyWords, newActionHref, openedAt } from './actions-model.js'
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
    return html`<div class="list">
      ${words ? html`<uui-box class="read-only"><p role="status">${words}</p></uui-box>` : nothing}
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
      <uui-box headline="Actions">
        ${
          modules.length === 0
            ? html`<p>There are no actions yet.</p>`
            : html`<uui-table aria-label="Actions">
                <uui-table-head>
                  <uui-table-head-cell>Name</uui-table-head-cell>
                  <uui-table-head-cell>Actions</uui-table-head-cell>
                </uui-table-head>
                ${repeat(
                  modules,
                  (module) => module.path,
                  (module) => html`<uui-table-row>
                    <uui-table-cell
                      ><a href=${url(actionModuleHref(module.path))}>${module.path}</a></uui-table-cell
                    >
                    <uui-table-cell>${module.actions.length}</uui-table-cell>
                  </uui-table-row>`,
                )}
              </uui-table>`
        }
      </uui-box>
    </div>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    .list {
      padding: var(--uui-size-layout-1);
    }
    .create,
    .read-only {
      margin-bottom: var(--uui-size-space-5);
    }
    a {
      color: inherit;
      font-weight: 700;
    }
  `
}

if (!customElements.get('crombolo-actions-overview'))
  customElements.define('crombolo-actions-overview', CromboloActionsOverviewElement)
