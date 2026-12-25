/**
 * The dialog shown when a session ends while the backoffice is open: crombolo's
 * own, with the login page's look. Signing in opens the login page in a
 * pop-up, as the client's dialog does, so what was on screen stays put.
 *
 * Closes once whichever comes first reports the session back: the sign-in it
 * started, or another tab signing in.
 */
import { UMB_AUTH_CONTEXT } from '@umbraco-cms/backoffice/auth'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbModalBaseElement } from '@umbraco-cms/backoffice/modal'
import { managementUrl } from '../api.js'
import { logo, markContrast, sunriseStyles } from './sunrise.js'

/** The identity provider the client signs in at the login page for; nothing displays it. */
const PROVIDER = 'Umbraco'
const LOGO = managementUrl('/security/back-office/graphics/login-logo-alternative')

export class CromboloSignInDialogElement extends UmbModalBaseElement {
  static properties = {
    _busy: { state: true },
    _error: { state: true },
  }

  #auth
  #closed = false

  constructor() {
    super()
    this.consumeContext(UMB_AUTH_CONTEXT, (auth) => {
      this.#auth = auth
      this.observe(auth?.isAuthorized, (authorized) => {
        if (authorized) this.#close()
      })
    })
  }

  connectedCallback() {
    super.connectedCallback()
    markContrast(this)
    // The client's dialog is an opaque box: cleared, the page underneath shows through.
    const around = this.closest('umb-persistent-modal-dialog, uui-modal-dialog')
    around?.style.setProperty('--uui-modal-dialog-background', 'none')
    around?.style.setProperty('--uui-modal-dialog-border-radius', '0')
  }

  get #timedOut() {
    return this.data?.userLoginState === 'timedOut'
  }

  #close() {
    if (this.#closed) return
    this.#closed = true
    this.value = { success: true }
    this._submitModal()
  }

  async #signIn() {
    if (!this.#auth) return
    this._busy = true
    this._error = undefined
    try {
      // A pop-up when the session timed out, so the page underneath survives;
      // otherwise the whole window goes to the login page.
      await this.#auth.makeAuthorizationRequest(PROVIDER, !this.#timedOut)
      if (this.#auth.getIsAuthorized()) this.#close()
    } catch {
      this._error = 'Signing in did not complete. Try again.'
    } finally {
      this._busy = false
    }
  }

  render() {
    return html`<div id="layout">
      <div id="card">
        ${logo(`${LOGO}-dark`, LOGO)}
        <h1>${this.#timedOut ? 'Your session has ended' : 'Sign in'}</h1>
        ${this.#timedOut ? html`<p>Sign in again to carry on where you left off.</p>` : nothing}
        ${this._error ? html`<p id="error">${this._error}</p>` : nothing}
        <uui-button
          look="primary"
          color="positive"
          label="Sign in"
          .state=${this._busy ? 'waiting' : undefined}
          @click=${() => this.#signIn()}
        ></uui-button>
      </div>
    </div>`
  }

  static styles = [
    sunriseStyles,
    css`
      :host {
        display: block;
        width: 100vw;
        height: 100vh;
        height: 100dvh;
        overflow: hidden auto;
        /* Over the half black the client already lays on the page, this makes the dimming drawn. */
        background: rgb(220 99 55 / 10%);
        backdrop-filter: blur(3px);
      }
      :host([high-contrast]) {
        background: rgb(0 0 0 / 20%);
      }
      #layout {
        display: grid;
        place-items: center;
        min-height: 100%;
        box-sizing: border-box;
        padding: 16px;
      }
      #card {
        display: flex;
        flex-direction: column;
        gap: 14px;
        box-sizing: border-box;
        width: 100%;
        max-width: 460px;
        padding: 32px 36px;
        border-radius: 28px;
        background: var(--crombolo-sunrise-sky);
        box-shadow: 0 24px 60px rgb(30 10 0 / 45%);
      }
      :host([high-contrast]) #card {
        border: 3px solid;
        border-radius: 0;
        background: var(--uui-color-surface);
        box-shadow: none;
      }
      #logo {
        align-self: flex-start;
        height: 32px;
      }
      @media (forced-colors: active) {
        #card {
          border: 3px solid;
        }
      }
      @media (max-width: 480px) {
        #card {
          padding: 28px;
        }
      }
    `,
  ]
}

customElements.define('crombolo-sign-in-dialog', CromboloSignInDialogElement)

export default CromboloSignInDialogElement
