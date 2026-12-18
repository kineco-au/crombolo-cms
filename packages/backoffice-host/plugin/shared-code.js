/**
 * Story 524: Shared code, a row of Components holding what the Code tab held: shared
 * components, stylesheets and scripts, each Umbraco's own tree, so every file is opened,
 * made, renamed and deleted as it was there.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_MENU_CONTEXT } from '@umbraco-cms/backoffice/menu'
import { sharedCodeCount } from './shared-code-count.js'
import { workspaceHeaders } from './workspace-client.js'

/** The menu whose items are the three trees. */
export const CODE_TREES = { type: 'menu', alias: 'Umb.Menu.Templating', name: 'Shared code' }

/** Whether an address opens one of this row's files, which keeps the row open. */
export const opensSharedCode = (pathname) =>
  /\/workspace\/(partial-view|stylesheet|script)(-root|-folder)?\//.test(pathname)

const API = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/crombolo/').replace(/\/$/, '')}/management/api/v1`

export class CromboloSharedCodeElement extends UmbLitElement {
  static properties = {
    _open: { state: true },
    _expansion: { state: true },
    _count: { state: true },
  }

  constructor() {
    super()
    this._open = opensSharedCode(window.location.pathname)
    this._expansion = []
    // The trees' menu takes Components' expansion: what keeps an open file's folders open.
    this.consumeContext(UMB_MENU_CONTEXT, (menu) => {
      this.observe(menu?.expansion.expansion, (items) => {
        this._expansion = items ?? []
      })
    })
  }

  #count = async () => {
    this._count = await sharedCodeCount(
      (url) => fetch(url, { credentials: 'include', headers: workspaceHeaders() }),
      API(),
    )
  }

  connectedCallback() {
    super.connectedCallback()
    this.#count()
    window.addEventListener('crombolo:definitions-changed', this.#count)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('crombolo:definitions-changed', this.#count)
  }

  render() {
    return html`<uui-menu-item-list
      ><uui-menu-item
        label=${this._count === undefined ? 'Shared code' : `Shared code ${this._count}`}
        .hasChildren=${true}
        .showChildren=${this._open}
        @show-children=${() => {
          this._open = true
        }}
        @hide-children=${() => {
          this._open = false
        }}
        @click-label=${() => {
          this._open = !this._open
        }}
        ><umb-icon slot="icon" name="icon-code"></umb-icon><span slot="label">Shared code</span>${
          this._count === undefined
            ? nothing
            : html`<span slot="badge" class="count">${this._count}</span>`
        }${
          this._open
            ? html`<umb-menu
              .manifest=${CODE_TREES}
              .expansion=${this._expansion}
            ></umb-menu>`
            : nothing
        }</uui-menu-item
      ></uui-menu-item-list
    >`
  }

  static styles = css`
    :host {
      display: block;
    }
    .count {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
  `
}

if (!customElements.get('crombolo-shared-code'))
  customElements.define('crombolo-shared-code', CromboloSharedCodeElement)

export default CromboloSharedCodeElement
