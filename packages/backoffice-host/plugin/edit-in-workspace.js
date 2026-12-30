/**
 * Story 1114: `crombolo-edit-in-workspace`, the one button that changes something Main holds. It
 * lists the workspaces the person may work in, those already changing the item first, then *New
 * workspace*, named after the item. Choosing one takes the tab there, at the same address.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { editInNew, EDIT_WORDS as W } from './main-read-only-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { workspacesApi } from './workspace-client.js'
import { CHOICE_WORDS } from './workspace-contract.js'

export class CromboloEditInWorkspaceElement extends UmbLitElement {
  static properties = {
    /** What the server is asked for the list (`askedFor`), or a function answering it. */
    asked: { attribute: false },
    /** The item's name, or a function answering it. */
    named: { attribute: false },
    placement: { type: String },
    /** Leaves the section open, and tells `crombolo-in-workspace`: a dialog reads itself again. */
    stay: { type: Boolean },
    _open: { state: true },
    _busy: { state: true },
    _workspaces: { state: true },
  }

  constructor() {
    super()
    this.placement = 'top-end'
  }

  async #load() {
    this._workspaces = undefined
    const asked = typeof this.asked === 'function' ? this.asked() : this.asked
    const answer = await workspacesApi.saveInto(asked).catch(() => undefined)
    this._workspaces = answer?.workspaces ?? []
  }

  #toggled(event) {
    this._open = event.newState === 'open'
    if (this._open) void this.#load()
  }

  async #run(go) {
    this.renderRoot.querySelector('#menu')?.hidePopover?.()
    this._busy = true
    try {
      await go()
    } catch (error) {
      // Kept where they are by their own answer about what they had not saved.
      if (error?.message === CHOICE_WORDS.stayed) return
      const notifications = await this.getContext(UMB_NOTIFICATION_CONTEXT).catch(() => undefined)
      notifications?.peek('danger', { data: { message: error.message } })
    } finally {
      this._busy = false
    }
  }

  #switch = async (key) => {
    await switchWorkspace(key, { reopen: !this.stay })
    if (this.stay)
      this.dispatchEvent(
        new CustomEvent('crombolo-in-workspace', { bubbles: true, composed: true }),
      )
  }

  #choose = (workspace) => this.#run(() => this.#switch(workspace.key))

  #new = () =>
    this.#run(() =>
      editInNew({
        named: typeof this.named === 'function' ? this.named() : this.named,
        open: workspacesApi.open,
        switchTo: this.#switch,
        discard: workspacesApi.discard,
      }),
    )

  #list() {
    if (!this._workspaces) return html`<uui-loader-bar></uui-loader-bar>`
    return html`<uui-menu role="menu" aria-label=${W.edit}>
      ${this._workspaces.map(
        (workspace) => html`<uui-menu-item
          label=${workspace.name}
          @click-label=${() => this.#choose(workspace)}
        ></uui-menu-item>`,
      )}
      ${this._workspaces.length > 0 ? html`<hr />` : nothing}
      <uui-menu-item label=${W.create} @click-label=${this.#new}></uui-menu-item>
    </uui-menu>`
  }

  render() {
    return html`
      <uui-button
        id="trigger"
        popovertarget="menu"
        look="primary"
        color="positive"
        label=${W.edit}
        aria-haspopup="menu"
        aria-expanded=${this._open ? 'true' : 'false'}
        ?disabled=${this._busy}
        >${W.edit}<uui-symbol-expand id="expand" .open=${this._open === true}></uui-symbol-expand
      ></uui-button>
      <uui-popover-container
        id="menu"
        margin="6"
        placement=${this.placement}
        @toggle=${this.#toggled}
      >
        <umb-popover-layout>
          <uui-scroll-container>${this._open ? this.#list() : nothing}</uui-scroll-container>
        </umb-popover-layout>
      </uui-popover-container>
    `
  }

  static styles = css`
    :host {
      display: inline-flex;
      --uui-menu-item-flat-structure: 1;
    }
    #expand {
      margin-left: var(--uui-size-space-2, 6px);
      transform: rotate(-90deg);
    }
    #menu {
      min-width: 220px;
    }
    uui-scroll-container {
      max-height: 50vh;
    }
    hr {
      margin: var(--uui-size-space-1, 3px) 0;
      border: 0;
      border-top: 1px solid var(--uui-color-divider, #f6f6f7);
    }
  `
}

if (!customElements.get('crombolo-edit-in-workspace'))
  customElements.define('crombolo-edit-in-workspace', CromboloEditInWorkspaceElement)
