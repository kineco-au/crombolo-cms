/**
 * What a person is mentioned by, in a box of its own on the Users screens (story 869), with its own
 * *Save*: where the site's people are managed elsewhere the screen has none. Nothing for a service
 * account.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import './handle-field.js'

class CromboloUserHandleElement extends LitElement {
  static properties = { user: { type: String }, _saving: { state: true } }

  get #field() {
    return this.renderRoot.querySelector('crombolo-handle-field')
  }

  #changed = () => {
    this.hidden = !this.#field.known
    this._saving = undefined
    this.requestUpdate()
  }

  async #save() {
    this._saving = 'waiting'
    const failed = await this.#field.save().then(
      () => false,
      () => true,
    )
    await this.updateComplete
    this._saving = failed ? 'failed' : 'success'
  }

  render() {
    if (!this.user) return nothing
    const field = this.hasUpdated ? this.#field : undefined
    return html`<uui-box headline="Handle">
      <div>
        <crombolo-handle-field .user=${this.user} @handle=${this.#changed}></crombolo-handle-field>
        ${
          field?.mayChange
            ? html`<uui-button
                look="secondary"
                label="Save handle"
                .state=${this._saving}
                ?disabled=${!field.changed || field.problem !== ''}
                @click=${this.#save}
              >Save</uui-button>`
            : nothing
        }
      </div>
    </uui-box>`
  }

  static styles = css`
    :host { display: block; }
    :host([hidden]) { display: none; }
    div { display: flex; align-items: flex-start; gap: var(--uui-size-space-3); }
    crombolo-handle-field { flex: 1; min-width: 0; }
  `
}

customElements.define('crombolo-user-handle', CromboloUserHandleElement)
