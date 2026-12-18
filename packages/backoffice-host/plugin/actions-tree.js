/**
 * Story 645: Actions, a row of Components: the modules under `components/actions/`, in
 * their folders, each opening its screen. Always Main's: in a workspace they are greyed,
 * since a workspace holds no copy of them.
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ACTIONS_CHANGED, listActions } from './actions-client.js'
import { actionModuleHref, actionsUnder, openedFor } from './actions-model.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const RELOADS = ['crombolo:definitions-changed', ACTIONS_CHANGED, WORKSPACE_CHOSEN]

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

export default class CromboloActionsTreeElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
    _list: { state: true },
    _open: { state: true },
  }

  constructor() {
    super()
    this._open = new Set(openedFor(location.pathname, location.search))
  }

  #load = async () => {
    const list = await listActions()
    if (list.ok) this._list = list
  }

  #follow = () => this.requestUpdate()

  connectedCallback() {
    super.connectedCallback()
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

  #toggle(path, open) {
    const next = new Set(this._open)
    if (open) next.add(path)
    else next.delete(path)
    this._open = next
  }

  #entries(folder) {
    return repeat(
      actionsUnder(this._list, folder),
      (entry) => `${entry.kind}:${entry.path}`,
      (entry) => {
        if (entry.kind === 'folder') {
          const open = this._open.has(entry.path)
          return html`<uui-menu-item
            label=${entry.name}
            .hasChildren=${true}
            .showChildren=${open}
            @show-children=${() => this.#toggle(entry.path, true)}
            @hide-children=${() => this.#toggle(entry.path, false)}
            @click-label=${() => this.#toggle(entry.path, !open)}
          >
            <umb-icon slot="icon" name="icon-folder"></umb-icon>
            ${open ? this.#entries(entry.path) : nothing}
          </uui-menu-item>`
        }
        const href = url(actionModuleHref(entry.path))
        return html`<uui-menu-item
          label=${entry.name}
          href=${href}
          ?active=${`${location.pathname}${location.search}` === href}
        >
          <umb-icon slot="icon" name="icon-flash"></umb-icon>
        </uui-menu-item>`
      },
    )
  }

  render() {
    if (!this._list) return html`<uui-loader></uui-loader>`
    const count = this._list.modules.length
    const open = this._open.has('')
    const greyed = this._list.readOnlyBecause === 'workspace'
    return html`<uui-menu-item-list class=${greyed ? 'greyed' : ''}>
      <uui-menu-item
        label=${`Actions ${count}`}
        .hasChildren=${count > 0}
        .showChildren=${count > 0 && open}
        @show-children=${() => this.#toggle('', true)}
        @hide-children=${() => this.#toggle('', false)}
        @click-label=${() => this.#toggle('', !open)}
      >
        <umb-icon slot="icon" name="icon-flash"></umb-icon>
        <span slot="label">Actions</span>
        <span slot="badge" class="count">${count}</span>
        ${open ? this.#entries('') : nothing}
      </uui-menu-item>
    </uui-menu-item-list>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .count {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .greyed {
      --uui-menu-item-color: var(--uui-color-text-alt);
      color: var(--uui-color-text-alt);
    }
  `
}

if (!customElements.get('crombolo-actions-tree'))
  customElements.define('crombolo-actions-tree', CromboloActionsTreeElement)
