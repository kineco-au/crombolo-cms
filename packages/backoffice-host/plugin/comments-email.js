/** Whether mentions and replies are e-mailed to the person too, in their profile (story 583). */
import { UmbElementMixin } from '@umbraco-cms/backoffice/element-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { commentsApi } from './comments-state.js'

export default class CromboloCommentsEmailElement extends UmbElementMixin(LitElement) {
  static properties = { _on: { state: true }, _error: { state: true } }

  connectedCallback() {
    super.connectedCallback()
    commentsApi('GET', '/email').then(
      ({ on }) => {
        this._on = on
      },
      (error) => {
        this._error = error.message
      },
    )
  }

  async #set(event) {
    const on = event.target.checked
    this._error = undefined
    try {
      this._on = (await commentsApi('PUT', '/email', { on })).on
    } catch (error) {
      event.target.checked = this._on
      this._error = error.message
    }
  }

  render() {
    return html`<uui-box headline="Comments">
      ${
        this._on === undefined
          ? nothing
          : html`<uui-toggle
              label="E-mail me mentions and replies"
              ?checked=${this._on}
              @change=${this.#set}></uui-toggle>`
      }
      ${this._error ? html`<p role="alert">${this._error}</p>` : nothing}
    </uui-box>`
  }

  static styles = css`
    p { margin: 0; color: var(--uui-color-danger-standalone); }
  `
}

customElements.define('crombolo-comments-email', CromboloCommentsEmailElement)
