/** Insights' list on the left (story 603), as the Inbox has one. */
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { searchesHref } from './site-searches-client.js'

const ITEMS = [{ label: 'Site searches', icon: 'icon-search', href: searchesHref }]

export default class CromboloInsightsTreeElement extends UmbLitElement {
  #follow = () => this.requestUpdate()

  connectedCallback() {
    super.connectedCallback()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  /** The item shown; the section's own address, with no view in it, shows the first. */
  #open() {
    const path = new URL(location.href).pathname
    return ITEMS.find(({ href }) => path === new URL(href(), location.href).pathname) ?? ITEMS[0]
  }

  render() {
    return html`<h3>Insights</h3>
      <uui-menu-item-list>
        ${ITEMS.map((item) => {
          const { label, icon, href } = item
          return html`<uui-menu-item
            label=${label}
            href=${href()}
            ?active=${item === this.#open()}
          >
            <umb-icon slot="icon" name=${icon}></umb-icon>
          </uui-menu-item>`
        })}
      </uui-menu-item-list>`
  }

  static styles = css`
    h3 {
      display: flex;
      align-items: center;
      height: var(--umb-header-layout-height);
      margin: 0;
      padding: var(--uui-size-4) var(--uui-size-8);
      box-sizing: border-box;
      font-size: 14px;
    }
  `
}

customElements.define('crombolo-insights-tree', CromboloInsightsTreeElement)

export { CromboloInsightsTreeElement as element }
