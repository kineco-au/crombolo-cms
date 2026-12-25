/**
 * The page a person approves a command-line sign-in on (story 107, RFC 8628).
 * The `crombolo` command shows a code and opens this page; the person, already
 * signed in here, checks the code matches and allows it — or declines.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import '@umbraco-cms/backoffice/external/uui'
import { approvalPage, approvalStyles } from '../crombolo/sign-in/approval-page.js'
import { markContrast } from '../crombolo/sign-in/sunrise.js'

const API = '/umbraco/management/api/v1/security/back-office'

/** The one failure that says nothing about the code. */
const UNREACHABLE = 'Could not reach the server.'

class CromboloDeviceElement extends LitElement {
  static properties = {
    userCode: { type: String, attribute: 'user-code' },
    logoImage: { type: String, attribute: 'logo-image' },
    _pending: { state: true },
    _error: { state: true },
    _done: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this.userCode = ''
    this.logoImage = ''
    this._pending = undefined
    this._error = ''
    this._done = ''
    this._busy = false
  }

  connectedCallback() {
    super.connectedCallback()
    markContrast(this)
    if (this.userCode) this.#look(this.userCode)
  }

  async #look(code) {
    this._error = ''
    this._busy = true
    try {
      const response = await fetch(`${API}/device/pending?user_code=${encodeURIComponent(code)}`, {
        credentials: 'include',
      })
      if (response.ok) {
        this._pending = await response.json()
        return
      }
      const problem = await response.json().catch(() => ({}))
      this._error = problem.detail ?? problem.title ?? 'That code is not waiting.'
    } catch {
      this._error = UNREACHABLE
    } finally {
      this._busy = false
    }
  }

  async #decide(approve) {
    this._busy = true
    try {
      const response = await fetch(`${API}/device/decide`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userCode: this._pending.userCode, approve }),
      })
      if (!response.ok) {
        this._error = 'That code is no longer waiting. Start the sign-in again.'
        this._pending = undefined
        return
      }
      this._done = approve
        ? 'Signed in. You can close this window and go back to your terminal.'
        : 'Declined. Nothing was signed in.'
    } catch {
      this._error = UNREACHABLE
    } finally {
      this._busy = false
    }
  }

  #submitCode(event) {
    event.preventDefault()
    const code = event.target.elements.code.value.trim()
    if (code) this.#look(code)
  }

  #body() {
    if (this._done) return html`<p id="notice" role="status">${this._done}</p>`
    if (this._pending)
      return html`
        <p>
          ${this._pending.clientName ?? 'A command line'} is asking to sign in as you. Check that this
          code matches the one it shows:
        </p>
        <p id="code">${this._pending.userCode}</p>
        ${this._error ? html`<p id="error" role="alert">${this._error}</p>` : nothing}
        <div id="actions">
          <uui-button look="primary" color="positive" label="Allow" .state=${this._busy ? 'waiting' : undefined}
            @click=${() => this.#decide(true)}></uui-button>
          <uui-button look="outline" label="Decline" @click=${() => this.#decide(false)}></uui-button>
        </div>`
    return html`
      <form @submit=${this.#submitCode}>
        <uui-form-layout-item>
          <uui-label for="code" slot="label">The code your terminal shows</uui-label>
          <uui-input id="code" name="code" class=${this._error && this._error !== UNREACHABLE ? 'mistyped' : ''} label="The code your terminal shows" autocomplete="off" required .value=${this.userCode ?? ''}></uui-input>
        </uui-form-layout-item>
        ${this._error ? html`<p id="error" role="alert">${this._error}</p>` : nothing}
        <uui-button type="submit" look="primary" color="positive" label="Continue" .state=${this._busy ? 'waiting' : undefined}></uui-button>
      </form>`
  }

  render() {
    return approvalPage(
      this.logoImage,
      html`<h1>Sign in from your terminal</h1>
        ${this.#body()}`,
    )
  }

  static styles = [
    approvalStyles,
    css`
      uui-form-layout-item {
        margin: 0;
      }
      uui-label {
        font-size: 15px;
      }
      uui-input {
        width: 100%;
        vertical-align: bottom;
      }
      uui-input.mistyped {
        --uui-input-border-width: 2px;
        --uui-input-border-color: var(--uui-color-invalid);
      }
      p#code {
        padding: 8px;
        border-radius: 14px;
        background: var(--crombolo-sunrise-field);
        font-size: 34px;
        font-weight: 900;
        letter-spacing: 0.08em;
        text-align: center;
      }
      :host([high-contrast]) p#code {
        border: 2px solid;
        border-radius: 4px;
        background: none;
      }
      @media (max-width: 480px) {
        p#code {
          font-size: 24px;
          letter-spacing: normal;
        }
      }
    `,
  ]
}

customElements.define('crombolo-device', CromboloDeviceElement)
