/**
 * Story 767: what the Routes row of Components opens: every address the site answers, its own
 * and its extensions', or the module, or the new one, the address names (`route-module.js`).
 */
import { css, html, repeat } from '@umbraco-cms/backoffice/external/lit'
import { url } from './module-editor.js'
import { CromboloModuleOverviewElement, tableStyles } from './module-overview.js'
import { badgeStyles, routeBadges } from './route-badges.js'
import './route-module.js'
import { routeFiles } from './routes-client.js'
import { addressesCount, ROUTES, ROUTES_CHANGED, routesReadOnlyWords } from './routes-model.js'

const ROW = {
  label: 'Routes',
  icon: 'icon-flag',
  making: 'New route',
  editor: html`<crombolo-route-module></crombolo-route-module>`,
  changed: ROUTES_CHANGED,
  at: ROUTES,
  files: routeFiles,
  items: ({ addresses }) => addresses,
  count: addressesCount,
  readOnlyWords: routesReadOnlyWords,
}

export default class CromboloRoutesOverviewElement extends CromboloModuleOverviewElement {
  get row() {
    return ROW
  }

  #from({ kind, module, name }) {
    if (kind === 'site')
      return html`<a href=${url(ROUTES.moduleHref(module))}><code>${module}</code></a>`
    return html`${name}<span class="quiet">Extension</span>`
  }

  #address(route) {
    const address = html`<code>${route.address}</code>`
    return route.from.kind === 'site'
      ? html`<a class="address" href=${url(ROUTES.moduleHref(route.from.module))}>${address}</a>`
      : html`<span class="address">${address}</span>`
  }

  rows(addresses) {
    if (addresses.length === 0) return html`<p>There are no routes yet.</p>`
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
    CromboloModuleOverviewElement.styles,
    tableStyles,
    badgeStyles,
    css`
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
