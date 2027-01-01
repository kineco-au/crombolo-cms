/**
 * Stories 1114 and 1349: `crombolo-edit-in-workspace`, the one button that changes something Main
 * holds. Pressed, it makes a workspace named after the item and takes the tab there, at the same
 * address. The arrow beside it, for whoever has a workspace already, lists *New workspace* and then
 * those they may work in, the ones that change the item first.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { buttonOf, existingOf, oneAtATime } from './edit-in-workspace-model.js'
import { editInNew, EDIT_WORDS as W } from './main-read-only-model.js'
import { switchWorkspace } from './workspace-choosing.js'
import { inAWorkspace, WORKSPACES_CHANGED, workspacesApi } from './workspace-client.js'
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
    /** Whether there is a workspace to choose. */
    _into: { state: true },
    _workspaces: { state: true },
  }

  constructor() {
    super()
    this.placement = 'top-end'
  }

  connectedCallback() {
    super.connectedCallback()
    window.addEventListener(WORKSPACES_CHANGED, this.#look)
    void this.#look()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener(WORKSPACES_CHANGED, this.#look)
  }

  #look = async () => {
    this._into = await workspacesApi.hasInto().catch(() => false)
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

  #new = oneAtATime(async () => {
    // Pressed again as the screen gives way to the workspace's.
    if (inAWorkspace()) return
    await this.#run(() =>
      editInNew({
        named: typeof this.named === 'function' ? this.named() : this.named,
        open: workspacesApi.open,
        switchTo: this.#switch,
        discard: workspacesApi.discard,
      }),
    )
  })

  #list() {
    if (!this._workspaces) return html`<uui-loader-bar></uui-loader-bar>`
    const existing = existingOf(this._workspaces)
    return html`<uui-menu role="menu" aria-label=${W.choose}>
      <uui-menu-item label=${W.create} @click-label=${this.#new}></uui-menu-item>
      ${
        existing.length > 0
          ? html`<div role="group" aria-labelledby="existing">
              <div id="existing">${W.existing}</div>
              ${existing.map(
                (workspace) => html`<uui-menu-item
                  label=${workspace.label}
                  @click-label=${() => this.#choose(workspace)}
                >
                  <span slot="label" class="name" title=${workspace.name}>${workspace.name}</span>
                  ${workspace.about ? html`<span slot="badge" class="about">${workspace.about}</span>` : nothing}
                </uui-menu-item>`,
              )}
            </div>`
          : nothing
      }
    </uui-menu>`
  }

  render() {
    const { edit, arrow, disabled } = buttonOf({ edit: true, into: this._into, busy: this._busy })
    return html`
      <uui-button-group>
        <uui-button
          look="primary"
          color="positive"
          label=${edit}
          ?disabled=${disabled}
          @click=${this.#new}
        ></uui-button>
        ${
          arrow
            ? html`<uui-button
                popovertarget="menu"
                compact
                look="primary"
                color="positive"
                label=${arrow}
                aria-haspopup="menu"
                aria-expanded=${this._open ? 'true' : 'false'}
                ?disabled=${disabled}
                ><uui-symbol-expand id="expand" .open=${this._open === true}></uui-symbol-expand
              ></uui-button>`
            : nothing
        }
      </uui-button-group>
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
      transform: rotate(-90deg);
    }
    #menu {
      min-width: 220px;
    }
    uui-scroll-container {
      max-height: 50vh;
    }
    #existing {
      margin-top: var(--uui-size-space-1, 3px);
      padding: var(--uui-size-space-2, 6px) var(--uui-size-space-4, 12px) 0;
      border-top: 1px solid var(--uui-color-divider, #f6f6f7);
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
      font-weight: 700;
    }
    .name {
      display: block;
      max-width: 260px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .about {
      margin-left: auto;
      padding-left: var(--uui-size-space-5, 18px);
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
  `
}

if (!customElements.get('crombolo-edit-in-workspace'))
  customElements.define('crombolo-edit-in-workspace', CromboloEditInWorkspaceElement)
