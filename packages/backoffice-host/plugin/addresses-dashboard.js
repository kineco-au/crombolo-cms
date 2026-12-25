/**
 * Page addresses: whether the top-level page's name is part of every address
 * below it, as Umbraco's `HideTopLevelNodeFromPath` sets it. Saving moves the
 * addresses, and the old ones redirect to the new. docs/rendering.md, "URLs".
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { callerOf, settled } from './api.js'

const read = callerOf('url-options', {
  reads: [],
  otherwise: 'The address settings could not be read.',
  strict: true,
})
const save = callerOf('url-options', { otherwise: 'The setting was not saved.' })

export default class CromboloAddressesDashboardElement extends UmbLitElement {
  static properties = {
    _settings: { state: true },
    _showTopLevel: { state: true },
    _message: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this._settings = undefined
    this._showTopLevel = false
    this._message = undefined
    this._busy = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  async #load() {
    const { ok, message, body } = await settled(read())
    if (!ok) {
      this._message = message
      return
    }
    this._settings = body
    this._showTopLevel = !this._settings.hideTopLevel
  }

  async #save() {
    this._busy = true
    try {
      const { ok, message, body } = await settled(
        save('', { method: 'PUT', body: { hideTopLevel: !this._showTopLevel } }),
      )
      this._message = ok
        ? 'Saved. Pages that moved still answer on their old addresses, which now redirect.'
        : message
      if (ok) this._settings = body
    } finally {
      this._busy = false
    }
  }

  render() {
    if (!this._settings)
      return html`<uui-box headline="Page addresses">${this._message ?? html`<uui-loader></uui-loader>`}</uui-box>`
    const changed = this._showTopLevel === this._settings.hideTopLevel
    return html`
      <uui-box headline="Page addresses">
        <p>
          Normally the first top-level page is the home page at <code>/</code>, and the top-level
          page's name is left out of the addresses of the pages below it.
        </p>
        <uui-toggle
          label="Include the top-level page in addresses"
          .checked=${this._showTopLevel}
          ?disabled=${!this._settings.editable || this._busy}
          @change=${(e) => (this._showTopLevel = e.target.checked)}
        >Include the top-level page in addresses</uui-toggle>
        <p class="example">
          A page called News under a top-level page called Home is at
          <code>${this._showTopLevel ? '/home/news/' : '/news/'}</code>.
        </p>
        ${
          this._settings.editable
            ? html`<uui-button look="primary" label="Save" ?disabled=${!changed || this._busy} @click=${() => this.#save()}>Save</uui-button>`
            : html`<p class="note">This site keeps this setting with its files, so it is changed there rather than here.</p>`
        }
        ${this._message ? html`<p>${this._message}</p>` : nothing}
      </uui-box>
    `
  }

  static styles = css`
    :host { display: block; padding: var(--uui-size-layout-1); }
    .example, .note { color: var(--uui-color-text-alt); }
  `
}

customElements.define('crombolo-addresses-dashboard', CromboloAddressesDashboardElement)
