/**
 * Story 767: what the Routes row of Components opens: every address the site answers, its own
 * and its extensions', or the module, or the new one, the address names (`route-module.js`).
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { badgeStyles, routeBadges } from './route-badges.js'
import './route-module.js'
import { routeFiles } from './routes-client.js'
import { addressesCount, ROUTES, ROUTES_CHANGED, routesReadOnlyWords } from './routes-model.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const RELOADS = ['crombolo:definitions-changed', ROUTES_CHANGED, WORKSPACE_CHOSEN]

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

export default class CromboloRoutesOverviewElement extends UmbLitElement {
  static properties = {
    _list: { state: true },
    _opened: { state: true },
  }

  #load = async () => {
    const list = await routeFiles.list()
    if (list.ok) this._list = list
  }

  #follow = () => {
    this._opened = ROUTES.openedAt(location.pathname, location.search)?.kind ?? this._opened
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
      return html`<crombolo-route-module></crombolo-route-module>`
    if (!this._list) return html`<div class="list"><uui-loader></uui-loader></div>`
    const { addresses, editable, readOnlyBecause } = this._list
    const words = routesReadOnlyWords(readOnlyBecause)
    return html`<div class="list">
      <header>
        <uui-icon name="icon-flag"></uui-icon>
        <h1>Routes</h1>
        <uui-tag look="secondary">${addressesCount(addresses.length)}</uui-tag>
        ${
          editable
            ? html`<uui-button
                class="create"
                color="default"
                look="outline"
                label="New route"
                @click=${() => window.history.pushState(null, '', url(ROUTES.newHref()))}
              ></uui-button>`
            : nothing
        }
      </header>
      ${words ? html`<uui-box class="read-only"><p role="status">${words}</p></uui-box>` : nothing}
      ${addresses.length === 0 ? html`<p>There are no routes yet.</p>` : this.#table(addresses)}
    </div>`
  }

  #from({ kind, module, name }) {
    if (kind === 'site')
      return html`<a href=${url(ROUTES.moduleHref(module))}><code>${module}</code></a>`
    if (kind === 'config') return html`<code>crombolo.config.ts</code>`
    return html`${name}<span class="quiet">Extension</span>`
  }

  #address(route) {
    const address = html`<code>${route.address}</code>`
    return route.from.kind === 'site'
      ? html`<a class="address" href=${url(ROUTES.moduleHref(route.from.module))}>${address}</a>`
      : html`<span class="address">${address}</span>`
  }

  #table(addresses) {
    return html`<uui-table aria-label="Routes">
      <uui-table-column style="width: 42%"></uui-table-column>
      <uui-table-column style="width: 16%"></uui-table-column>
      <uui-table-column style="width: 20%"></uui-table-column>
      <uui-table-column style="width: 22%"></uui-table-column>
      <uui-table-head>
        <uui-table-head-cell>Address</uui-table-head-cell>
        <uui-table-head-cell>Methods</uui-table-head-cell>
        <uui-table-head-cell>Who may call it</uui-table-head-cell>
        <uui-table-head-cell>From</uui-table-head-cell>
      </uui-table-head>
      ${repeat(
        addresses,
        (route) => route.address,
        (route) => html`<uui-table-row>
          <uui-table-cell>${this.#address(route)}${routeBadges(route)}</uui-table-cell>
          <uui-table-cell>${route.methods.join(', ')}</uui-table-cell>
          <uui-table-cell>${route.callers}</uui-table-cell>
          <uui-table-cell>${this.#from(route.from)}</uui-table-cell>
        </uui-table-row>`,
      )}
    </uui-table>`
  }

  static styles = [
    badgeStyles,
    css`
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
      .address {
        font-weight: 700;
        text-decoration: none;
      }
      .quiet {
        display: block;
        color: var(--uui-color-text-alt);
        font-size: var(--uui-type-small-size);
      }
    `,
  ]
}

if (!customElements.get('crombolo-routes-overview'))
  customElements.define('crombolo-routes-overview', CromboloRoutesOverviewElement)
