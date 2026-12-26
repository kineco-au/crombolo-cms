/**
 * A person's command-line tokens (story 351), in their profile: listed, made
 * from a name and how long it lasts and shown once with a copy button, and
 * revoked. Making one is offered only to someone whose groups give it.
 */

import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { settled } from './api.js'
import { revokeToken, tokensBox, tokensCaller, tokensStyles } from './cli-tokens-table.js'
import { createButton, expiryChoices, SHOWN_ONCE } from './cli-tokens-words.js'

const readTokens = tokensCaller('', { strict: true })
const makeToken = tokensCaller('The token could not be made.')

export default class CromboloCliTokensElement extends UmbLitElement {
  static properties = {
    _state: { state: true },
    _error: { state: true },
    _name: { state: true },
    _days: { state: true },
    _made: { state: true },
    _making: { state: true },
  }

  constructor() {
    super()
    this._state = undefined
    this._error = ''
    this._name = ''
    this._days = undefined
    this._made = undefined
    this._making = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  async #load() {
    try {
      const { ok, body } = await settled(readTokens())
      this._state = ok ? body : { enabled: false }
      this._days ??= this._state.defaultDays
    } catch {
      this._error = 'Could not load your tokens.'
    }
  }

  async #create() {
    this._error = ''
    const { ok, message, body } = await settled(
      makeToken('', { method: 'POST', body: { name: this._name, days: Number(this._days) } }),
    )
    if (!ok) this._error = message
    else {
      this._made = body
      this._making = false
      this._name = ''
    }
    await this.#load()
  }

  async #revoke(token) {
    if (!(await revokeToken(this, token))) return
    if (this._made?.key === token.key) this._made = undefined
    await this.#load()
  }

  async #copy() {
    await navigator.clipboard?.writeText(this._made.token)
  }

  #renderNew() {
    if (!this._state.mayCreate || !this._making) return nothing
    const button = createButton(this._name)
    return html`<div class="new">
      <uui-input
        label="Name"
        placeholder="What it is for"
        .value=${this._name}
        @input=${(e) => {
          this._name = e.target.value
        }}></uui-input>
      <uui-select
        label="Lasts"
        .options=${expiryChoices(this._state.maxDays).map((c) => ({
          name: c.label,
          value: String(c.days),
          selected: c.days === Number(this._days),
        }))}
        @change=${(e) => {
          this._days = e.target.value
        }}></uui-select>
      <uui-button
        look="primary"
        label=${button.label}
        ?disabled=${!button.enabled}
        @click=${() => this.#create()}></uui-button>
    </div>`
  }

  /** With nothing to show, it takes no room among the others. */
  willUpdate() {
    this.hidden = !this._state?.enabled
  }

  render() {
    if (!this._state?.enabled) return nothing
    return tokensBox({
      head: this._state.mayCreate
        ? html`<uui-button
            slot="header-actions"
            look="secondary"
            label="New token"
            aria-expanded=${this._making ? 'true' : 'false'}
            @click=${() => {
              this._making = !this._making
            }}></uui-button>`
        : nothing,
      error: this._error,
      items: this._state.items,
      above: html`${
        this._made
          ? html`<div class="made">
              <strong>${SHOWN_ONCE}</strong>
              <code>${this._made.token}</code>
              <uui-button look="secondary" label="Copy" @click=${() => this.#copy()}></uui-button>
            </div>`
          : nothing
      }
      ${this.#renderNew()}`,
      onRevoke: (token) => this.#revoke(token),
    })
  }

  static styles = [
    tokensStyles,
    css`
      .new {
        display: flex;
        gap: var(--uui-size-space-3);
        align-items: center;
        margin-bottom: var(--uui-size-space-4);
      }
      .made {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-2);
        padding: var(--uui-size-space-4);
        margin-bottom: var(--uui-size-space-4);
        border: 1px solid var(--uui-color-positive);
        border-radius: var(--uui-border-radius);
      }
      code {
        word-break: break-all;
      }
    `,
  ]
}

customElements.define('crombolo-cli-tokens', CromboloCliTokensElement)
