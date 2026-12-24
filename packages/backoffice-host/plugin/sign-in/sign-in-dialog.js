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
import { isHighContrast, markContrast, pastry, sunriseStyles } from './sunrise.js'

/** The identity provider the client signs in at the login page for; nothing displays it. */
const PROVIDER = 'Umbraco'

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
      <div id="rise">${isHighContrast() ? nothing : pastry()}</div>
      <div id="card">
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
      <div id="rest"></div>
    </div>`
  }

  static styles = [
    sunriseStyles,
    css`
      :host {
        --crombolo-sunrise-radius: min(150px, 38vw);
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
        display: flex;
        flex-direction: column;
        align-items: center;
        min-height: 100%;
        box-sizing: border-box;
        padding: 16px;
      }
      /* The room above the card, which the pastry comes up into. */
      #rise {
        position: relative;
        align-self: stretch;
        flex: 10000 0 0;
        max-height: calc(32.8vh - 16px);
        container-type: size;
        /* The pastry stays behind the card, however short that is. */
        clip-path: inset(-100vh 0 -28px);
      }
      :host([high-contrast]) #rise {
        flex-grow: 1;
        max-height: none;
      }
      #rest {
        flex: 1 0 0;
      }
      #rise .pastry {
        top: calc(100% + 26px - var(--crombolo-sunrise-radius));
      }
      @container (max-height: 126px) {
        .pastry {
          display: none;
        }
      }
      #card {
        position: relative;
        flex: none;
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
