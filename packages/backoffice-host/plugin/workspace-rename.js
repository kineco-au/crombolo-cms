/**
 * Story 1349: `crombolo-workspace-rename`, a workspace's name as a field where its name is, for its
 * owner. Enter or *Rename* renames it, Escape or *Cancel* leaves it; refused, it says why and stays.
 * Tells `crombolo-rename-done` once it is over.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { renameTo, RENAME_WORDS as W } from './edit-in-workspace-model.js'
import { colourOf, tellWorkspacesChanged, workspacesApi } from './workspace-client.js'

export class CromboloWorkspaceRenameElement extends UmbLitElement {
  static properties = {
    workspace: { attribute: false },
    _refused: { state: true },
    _busy: { state: true },
    _at: { state: true },
  }

  firstUpdated() {
    const field = this.#field
    field.value = this.workspace.name
    field.focus()
    field.select()
  }

  get #field() {
    return this.renderRoot.querySelector('input')
  }

  #done() {
    this.dispatchEvent(new CustomEvent('crombolo-rename-done', { bubbles: true, composed: true }))
  }

  #rename = async () => {
    if (this._busy) return
    const name = renameTo(this.#field.value, this.workspace.name)
    if (name === undefined) return this.#done()
    this._busy = true
    this._refused = ''
    try {
      await workspacesApi.rename(this.workspace.key, name)
      tellWorkspacesChanged()
      this.#done()
    } catch (error) {
      // Fixed below the field: the strip it is in scrolls, and would cut it off.
      const { left, bottom } = this.#field.getBoundingClientRect()
      this._at = { left, top: bottom + 6 }
      this._refused = error.message
      this.#field.focus()
    } finally {
      this._busy = false
    }
  }

  #key = (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Enter') void this.#rename()
    else this.#done()
  }

  render() {
    return html`<span class="dot" style=${`background:${colourOf(this.workspace.key)}`}></span>
      <input
        type="text"
        maxlength="255"
        aria-label=${W.field}
        aria-invalid=${this._refused ? 'true' : 'false'}
        aria-describedby=${this._refused ? 'refused' : nothing}
        @keydown=${this.#key}
      />
      <uui-button compact look="outline" label=${W.cancel} @click=${() => this.#done()}></uui-button>
      <uui-button
        compact
        look="primary"
        color="positive"
        label=${W.rename}
        ?disabled=${this._busy}
        @click=${this.#rename}
      ></uui-button>
      ${
        this._refused
          ? html`<div
              id="refused"
              role="alert"
              style=${`left:${this._at.left}px;top:${this._at.top}px`}
            >
              ${this._refused}
            </div>`
          : nothing
      }`
  }

  static styles = css`
    :host {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      margin: 0 var(--uui-size-space-2);
      font-size: var(--uui-type-small-size);
      --uui-button-height: 28px;
      --uui-button-padding-left-factor: 2;
      --uui-button-padding-right-factor: 2;
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      border: 1px solid var(--uui-color-border);
    }
    input {
      box-sizing: border-box;
      width: 280px;
      height: 28px;
      padding: 0 var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border-standalone, var(--uui-color-border));
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
    }
    input[aria-invalid='true'] {
      border-color: var(--uui-color-danger);
    }
    #refused {
      position: fixed;
      z-index: 1000;
      max-width: 420px;
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      box-shadow: var(--uui-shadow-depth-2);
      color: var(--uui-color-danger-standalone, var(--uui-color-danger));
      white-space: normal;
    }
  `
}

if (!customElements.get('crombolo-workspace-rename'))
  customElements.define('crombolo-workspace-rename', CromboloWorkspaceRenameElement)
