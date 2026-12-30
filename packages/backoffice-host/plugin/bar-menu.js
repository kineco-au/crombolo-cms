import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbWorkspaceActionElement } from '@umbraco-cms/backoffice/workspace'

/**
 * A bar's button: Umbraco's own, holding only its own menu, or, `meta.mode` `menu`, one button
 * whose click opens that menu; story 793: `meta.symbol` draws it as three dots.
 */
export class CromboloBarMenuElement extends UmbWorkspaceActionElement {
  static properties = { _open: { state: true } }

  observeExtensions(aliases) {
    super.observeExtensions(this.manifest?.alias ? [this.manifest.alias] : aliases)
  }

  #toggled(event) {
    this._open = event.newState === 'open'
  }

  #closing() {
    if (this._open) this.renderRoot.querySelector('#menu')?.hidePopover()
  }

  render() {
    if (this.manifest?.meta?.mode !== 'menu') return super.render()
    const meta = this.manifest.meta
    const label = meta.label
    if (meta.symbol && this._items.length === 0) return nothing
    return html`
      <uui-button
        id="trigger"
        data-mark="workspace-action:${this.manifest.alias}"
        popovertarget="menu"
        look=${meta.look ?? 'default'}
        color=${meta.color ?? 'default'}
        label=${label}
        aria-haspopup="menu"
        aria-expanded=${this._open ? 'true' : 'false'}
        >${
          meta.symbol
            ? html`<uui-symbol-more></uui-symbol-more>`
            : html`${label}<uui-symbol-expand id="expand"></uui-symbol-expand>`
        }</uui-button>
      <uui-popover-container
        id="menu"
        margin="6"
        placement=${meta.symbol ? 'top-start' : 'top-end'}
        @toggle=${this.#toggled}
        @click=${this.#closing}
      >
        <umb-popover-layout>
          <uui-scroll-container>
            <umb-action-group-list
              group-type="workspaceActionMenuItemGroup"
              .actions=${this._items}
            ></umb-action-group-list>
          </uui-scroll-container>
        </umb-popover-layout>
      </uui-popover-container>
    `
  }

  static styles = css`
    :host {
      --uui-menu-item-flat-structure: 1;
    }
    #expand {
      margin-left: var(--uui-size-space-2, 6px);
      transform: rotate(-90deg);
    }
    #menu {
      min-width: 200px;
    }
    umb-popover-layout {
      overflow: visible;
    }
  `
}

if (!customElements.get('crombolo-bar-menu'))
  customElements.define('crombolo-bar-menu', CromboloBarMenuElement)
