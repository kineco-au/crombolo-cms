/**
 * The dialog shown when a session ends while the backoffice is open: crombolo's
 * own, with the login page's look. It asks for the password, or opens the
 * identity provider's sign-in in a pop-up, so what was on screen stays put.
 * With no session to have ended, or no knowing how they signed in, its button
 * opens the login page, as the client's dialog does.
 *
 * Closes once whichever comes first reports the session back: the sign-in it
 * started, or another tab signing in. The client checks who came back.
 */
import { UMB_AUTH_CONTEXT } from '@umbraco-cms/backoffice/auth'
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbModalBaseElement } from '@umbraco-cms/backoffice/modal'
import { managementUrl } from '../api.js'
import { codeStep, formStyles, refusal } from './form.js'
import { hasUnsaved, leaveWithoutAsking, stay } from './leaving.js'
import { NOT_RECOGNISED, sendCode, sendPassword, WRONG_CODE } from './requests.js'
import { asksFor, signedInWith } from './signed-in-with.js'
import { logo, markContrast, sunriseStyles } from './sunrise.js'

/** The identity provider the client signs in at the login page for; nothing displays it. */
const PROVIDER = 'Umbraco'
const LOGO = managementUrl('/security/back-office/graphics/login-logo-alternative')
const NOT_COMPLETE = 'Signing in did not complete. Try again.'

export class CromboloSignInDialogElement extends UmbModalBaseElement {
  static properties = {
    _busy: { state: true },
    _error: { state: true },
    _step: { state: true },
    _userName: { state: true },
  }

  #auth
  #closed = false
  #means = signedInWith()
  #twoFactorProvider

  constructor() {
    super()
    /** @type {'start' | 'code' | 'leaving'} */
    this._step = 'start'
    this.consumeContext(UMB_AUTH_CONTEXT, (auth) => {
      this.#auth = auth
      this.observe(auth?.isAuthorized, (authorized) => {
        if (authorized) this.#close()
      })
    })
    // The person the page already knew: nothing is asked of the server for it.
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this._userName ??= user?.getUserName()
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

  disconnectedCallback() {
    this.#clear()
    super.disconnectedCallback()
  }

  updated(changed) {
    super.updated(changed)
    if (changed.has('_step') || changed.has('_userName')) this.#focus()
  }

  get #timedOut() {
    return this.data?.userLoginState === 'timedOut'
  }

  /** What was typed goes as soon as it is answered; a reset leaves no "required" behind it. */
  #clear() {
    this.renderRoot?.querySelector('form')?.reset()
  }

  async #focus() {
    await this.updateComplete
    this.renderRoot.querySelector('uui-input, uui-button')?.focus()
  }

  #close() {
    if (this.#closed) return
    this.#closed = true
    this.#clear()
    this.value = { success: true }
    this._submitModal()
  }

  async #openSignIn(provider, redirect) {
    if (!this.#auth) return
    this._busy = true
    this._error = undefined
    try {
      await this.#auth.makeAuthorizationRequest(provider, redirect)
      if (this.#auth.getIsAuthorized()) this.#close()
    } catch {
      this._error = NOT_COMPLETE
    } finally {
      this._busy = false
    }
  }

  /** Sends what was typed, and has the client read the session back when it was right. */
  async #send(asking) {
    this._busy = true
    this._error = undefined
    const answer = await asking
    this.#clear()
    if (answer.signedIn && !(await this.#auth?.keepAlive().catch(() => false)))
      answer.refused = NOT_COMPLETE
    this._busy = false
    if (answer.twoFactor) {
      this.#twoFactorProvider = answer.twoFactor.provider
      this._step = 'code'
    }
    if (!answer.refused) return
    if (answer.signedIn || answer.startOver) this._step = 'start'
    this._error = answer.refused
    this.#focus()
  }

  #sendPassword(event) {
    event.preventDefault()
    const password = event.target.elements.password.value
    if (this._busy || !password) return
    this.#send(sendPassword(this._userName, password))
  }

  #sendCode(event) {
    event.preventDefault()
    const code = event.target.elements.code.value.trim()
    if (this._busy || !code) return
    this.#send(sendCode(this.#twoFactorProvider, code))
  }

  #notYou() {
    if (this._busy) return
    if (hasUnsaved()) this.#go('leaving')
    else this.#leave()
  }

  async #leave() {
    leaveWithoutAsking()
    await this.#openSignIn(PROVIDER, true)
    if (!this._error) return
    stay()
    this._step = 'start'
  }

  #go(step) {
    this.#clear()
    this._error = undefined
    this._step = step
  }

  #someoneElse() {
    return html`<uui-button look="link" label="Not you?" @click=${this.#notYou}></uui-button>`
  }

  #ended() {
    return html`<h1>Your session has ended</h1>
      <p>Sign in again to carry on where you left off.</p>`
  }

  #passwordStep() {
    return html`
      ${this.#ended()}
      <form @submit=${this.#sendPassword}>
        <input class="unseen" name="username" autocomplete="username" value=${this._userName} readonly tabindex="-1" aria-hidden="true" />
        <uui-form-layout-item>
          <uui-label for="password" slot="label">Password for ${this._userName}</uui-label>
          <uui-input
            id="password"
            label="Password for ${this._userName}"
            name="password"
            type="password"
            class=${this._error === NOT_RECOGNISED ? 'mistyped' : ''}
            autocomplete="current-password"
            required
            ?disabled=${this._busy}></uui-input>
        </uui-form-layout-item>
        ${refusal(this._error)}
        ${this.#button('Sign in')}
        ${this.#someoneElse()}
      </form>
    `
  }

  #button(label, click) {
    return html`<uui-button
      type=${click ? 'button' : 'submit'}
      look="primary"
      color="positive"
      label=${label}
      .state=${this._busy ? 'waiting' : undefined}
      @click=${click}
    ></uui-button>`
  }

  #leavingStep() {
    return html`
      <h1>Sign in as someone else?</h1>
      <p>Your unsaved changes on this page will be lost.</p>
      <div id="choices">
        <uui-button look="outline" label="Cancel" @click=${() => this.#go('start')}></uui-button>
        ${this.#button('Continue', this.#leave)}
      </div>
    `
  }

  #shown() {
    if (!this.#timedOut)
      return html`<h1>Sign in</h1>
        ${refusal(this._error)}
        ${this.#button('Sign in', () => this.#openSignIn(PROVIDER, true))}`
    if (this._step === 'leaving') return this.#leavingStep()
    if (this._step === 'code')
      return codeStep({
        busy: this._busy,
        error: this._error,
        mistyped: this._error === WRONG_CODE,
        submit: this.#sendCode,
        after: this.#someoneElse(),
      })
    const means = this.#means
    const asked = asksFor({ timedOut: true, means, userName: this._userName })
    if (asked === 'password') return this.#passwordStep()
    if (asked === 'provider')
      return html`${this.#ended()}
        ${refusal(this._error)}
        ${this.#button(`Sign in with ${means.provider.name}`, () =>
          this.#openSignIn(means.provider.id, false),
        )}
        ${this.#someoneElse()}`
    return html`${this.#ended()}
      ${refusal(this._error)}
      ${this.#button('Sign in', () => this.#openSignIn(PROVIDER, false))}`
  }

  render() {
    return html`<div id="layout">
      <div id="card">
        ${logo(`${LOGO}-dark`, LOGO)}
        ${this.#shown()}
      </div>
    </div>`
  }

  static styles = [
    sunriseStyles,
    formStyles,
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
      #card,
      form {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      #card {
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
      #choices {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }
      /* The dialog puts the focus back in the field a refusal is about. */
      uui-input.mistyped {
        --uui-input-border-color-focus: var(--uui-color-invalid);
      }
      /* A long address breaks rather than widening the card. */
      uui-label {
        overflow-wrap: anywhere;
      }
      .unseen {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        border: 0;
        overflow: hidden;
        clip-path: inset(50%);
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
