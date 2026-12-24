/**
 * Crombolo login page.
 *
 * Umbraco's own login screen ships as a separate, unpublished npm package, so
 * this is our equivalent, built from the component library that IS published
 * (@umbraco-cms/backoffice/external/uui) and resolved through the import map the
 * page embeds. It posts to the same endpoint Umbraco's does and then returns to
 * the address that sent us here. It also serves the two links a user may
 * be sent, as Umbraco's does: `?flow=invite-user` to choose a first password and
 * `?flow=reset-password` to choose a new one, plus the request for a reset link.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import '@umbraco-cms/backoffice/external/uui'
import { isHighContrast, markContrast, pastry, sunriseStyles } from '../crombolo/sign-in/sunrise.js'

const NOT_RECOGNISED = 'Those credentials were not recognised.'
const NOT_THE_SAME = 'The passwords do not match.'
const WRONG_CODE = 'That code is not right. Try the next one.'

/** The refusals that are about what was typed, whose last field is marked. */
const MISTYPED = [NOT_RECOGNISED, NOT_THE_SAME, WRONG_CODE]

/**
 * Where to go once signed in, if that is somewhere on this site.
 *
 * The server reduces `returnUrl` to a local path before it reaches the attribute,
 * so this is the second lock rather than the only one — worth having because this
 * navigation happens the instant a session exists, which is the most valuable
 * moment to send someone elsewhere. Resolving against this origin is what catches
 * `//host` and `/\host`; a browser reads both as leaving the site while a text
 * check reads them as local.
 */
function localTarget(value, fallback) {
  if (!value) return fallback
  try {
    const resolved = new URL(value, window.location.origin)
    if (resolved.origin !== window.location.origin) return fallback
    return `${resolved.pathname}${resolved.search}${resolved.hash}`
  } catch {
    return fallback
  }
}

class CromboloLoginElement extends LitElement {
  static properties = {
    returnUrl: { type: String, attribute: 'return-url' },
    logoImage: { type: String, attribute: 'logo-image' },
    logoImageAlternative: { type: String, attribute: 'logo-image-alternative' },
    usernameIsEmail: { type: Boolean, attribute: 'username-is-email' },
    allowPasswordReset: { type: Boolean, attribute: 'allow-password-reset' },
    disableLocalLogin: { type: Boolean, attribute: 'disable-local-login' },
    externalProviders: { type: Array, attribute: 'external-providers' },
    _busy: { state: true },
    _error: { state: true },
    _view: { state: true },
    _notice: { state: true },
  }

  constructor() {
    super()
    this.returnUrl = ''
    this.logoImage = ''
    this.logoImageAlternative = ''
    this.usernameIsEmail = true
    this.allowPasswordReset = false
    this.disableLocalLogin = false
    this.externalProviders = []
    this._busy = false
    this._error = ''
    this._notice = ''
    const params = new URLSearchParams(window.location.search)
    const flow = params.get('flow')
    this._link =
      flow === 'invite-user'
        ? { kind: 'invite', user: params.get('userId'), code: params.get('inviteCode') }
        : flow === 'reset-password'
          ? { kind: 'reset', user: params.get('userId'), code: params.get('resetCode') }
          : undefined
    this._view = this._link ? 'checking' : 'login'
    // An identity provider's sign-in that came back refused says why.
    const external = params.get('externalLoginError')
    if (external) this._error = external
  }

  connectedCallback() {
    super.connectedCallback()
    markContrast(this)
    if (this._link) this.#checkLink()
  }

  async #post(path, body) {
    return fetch(`/umbraco/management/api/v1${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  async #checkLink() {
    const { kind, user, code } = this._link
    const response =
      kind === 'invite'
        ? await this.#post('/user/invite/verify', { user: { id: user }, token: code })
        : await this.#post('/security/forgot-password/verify', {
            user: { id: user },
            resetCode: code,
          })
    if (response.ok) {
      this._view = 'new-password'
      return
    }
    this._view = 'login'
    this._error =
      kind === 'invite'
        ? 'This invitation is no longer valid. Ask for a new one.'
        : 'This reset link is no longer valid. Ask for a new one.'
  }

  async #setPassword(event) {
    event.preventDefault()
    if (this._busy) return
    const form = event.target
    const password = form.elements.password.value
    if (password !== form.elements.confirm.value) {
      this._error = NOT_THE_SAME
      return
    }
    const { kind, user, code } = this._link
    this._busy = true
    this._error = ''
    try {
      const response =
        kind === 'invite'
          ? await this.#post('/user/invite/create-password', {
              user: { id: user },
              token: code,
              password,
            })
          : await this.#post('/security/forgot-password/reset', {
              user: { id: user },
              resetCode: code,
              password,
            })
      if (response.ok) {
        this._view = 'login'
        this._notice = 'Your password is set. Sign in with it now.'
        return
      }
      const problem = await response.json().catch(() => ({}))
      this._error = problem.detail ?? 'The password could not be set.'
    } catch {
      this._error = 'Could not reach the server.'
    } finally {
      this._busy = false
    }
  }

  async #requestReset(event) {
    event.preventDefault()
    if (this._busy) return
    const email = event.target.elements.email.value.trim()
    if (!email) return
    this._busy = true
    try {
      await this.#post('/security/forgot-password', { email })
      this._view = 'login'
      this._notice = 'If that address belongs to an account, a reset link is on its way.'
    } catch {
      this._error = 'Could not reach the server.'
    } finally {
      this._busy = false
    }
  }

  async #submit(event) {
    event.preventDefault()
    if (this._busy) return
    const form = event.target
    const username = form.elements.username.value.trim()
    const password = form.elements.password.value
    if (!username || !password) {
      this._error = 'Enter your credentials to sign in.'
      return
    }

    this._busy = true
    this._error = ''
    try {
      const response = await fetch('/umbraco/management/api/v1/security/back-office/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })

      if (response.ok) {
        window.location.href = localTarget(this.returnUrl, '/umbraco')
        return
      }
      if (response.status === 402) {
        const challenge = await response.json().catch(() => ({}))
        this._twoFactorProvider = challenge.enabledTwoFactorProviderNames?.[0]
        this._view = 'two-factor'
      } else if (response.status === 403) {
        this._error = 'This account is locked or not approved.'
      } else if (response.status === 401) {
        this._error = NOT_RECOGNISED
      } else {
        this._error = 'Sign-in failed. Please try again.'
      }
    } catch {
      this._error = 'Could not reach the server.'
    } finally {
      this._busy = false
    }
  }

  async #verifyTwoFactor(event) {
    event.preventDefault()
    if (this._busy) return
    const code = event.target.elements.code.value.trim()
    if (!code) return
    this._busy = true
    this._error = ''
    try {
      const response = await this.#post('/security/back-office/verify-2fa', {
        provider: this._twoFactorProvider,
        code,
      })
      if (response.ok) {
        window.location.href = localTarget(this.returnUrl, '/umbraco')
        return
      }
      if (response.status === 401) {
        this._view = 'login'
        this._error = 'That took too long. Sign in again.'
      } else if (response.status === 403) {
        this._view = 'login'
        this._error = 'This account is locked or not approved.'
      } else {
        this._error = WRONG_CODE
      }
    } catch {
      this._error = 'Could not reach the server.'
    } finally {
      this._busy = false
    }
  }

  #twoFactorForm() {
    return html`
      <h1>Enter your code</h1>
      <p>Enter the six-digit code from your authenticator app, or one of your recovery codes.</p>
      ${this.#noticed()}
      <form @submit=${this.#verifyTwoFactor}>
        <uui-form-layout-item>
          <uui-label for="code" slot="label" required>Code</uui-label>
          <uui-input id="code" label="Code" name="code" class=${this.#mistyped ? 'mistyped' : ''} autocomplete="one-time-code" required ?disabled=${this._busy}></uui-input>
        </uui-form-layout-item>
        ${this.#refused()}
        <uui-button type="submit" look="primary" color="positive" .state=${this._busy ? 'waiting' : undefined} label="Verify"></uui-button>
        <uui-button look="link" label="Back to sign in" @click=${() => {
          this._error = ''
          this._view = 'login'
        }}></uui-button>
      </form>
    `
  }

  #noticed() {
    return this._notice ? html`<p id="notice" role="status">${this._notice}</p>` : nothing
  }

  #refused() {
    return this._error ? html`<p id="error" role="alert">${this._error}</p>` : nothing
  }

  get #mistyped() {
    return MISTYPED.includes(this._error)
  }

  #newPasswordForm() {
    return html`
      <h1>${this._link?.kind === 'invite' ? 'Choose your password' : 'Choose a new password'}</h1>
      ${this.#noticed()}
      <form @submit=${this.#setPassword}>
        <uui-form-layout-item>
          <uui-label for="password" slot="label" required>Password</uui-label>
          <uui-input id="password" label="Password" name="password" type="password" autocomplete="new-password" required></uui-input>
        </uui-form-layout-item>
        <uui-form-layout-item>
          <uui-label for="confirm" slot="label" required>Confirm password</uui-label>
          <uui-input id="confirm" label="Confirm password" name="confirm" type="password" class=${this.#mistyped ? 'mistyped' : ''} autocomplete="new-password" required></uui-input>
        </uui-form-layout-item>
        ${this.#refused()}
        <uui-button type="submit" look="primary" color="positive" .state=${this._busy ? 'waiting' : undefined} label="Set password"></uui-button>
      </form>
    `
  }

  #resetRequestForm() {
    return html`
      <h1>Forgotten password</h1>
      ${this.#noticed()}
      <form @submit=${this.#requestReset}>
        <uui-form-layout-item>
          <uui-label for="email" slot="label" required>Email</uui-label>
          <uui-input id="email" label="Email" name="email" type="email" autocomplete="email" required></uui-input>
        </uui-form-layout-item>
        ${this.#refused()}
        <uui-button type="submit" look="primary" color="positive" .state=${this._busy ? 'waiting' : undefined} label="Send reset link"></uui-button>
        <uui-button look="link" label="Back to sign in" @click=${() => {
          this._view = 'login'
        }}></uui-button>
      </form>
    `
  }

  render() {
    const body =
      this._view === 'checking'
        ? html`<uui-loader></uui-loader>`
        : this._view === 'new-password'
          ? this.#newPasswordForm()
          : this._view === 'forgot'
            ? this.#resetRequestForm()
            : this._view === 'two-factor'
              ? this.#twoFactorForm()
              : this.#loginForm()
    const plain = isHighContrast()
    const logo = plain ? this.logoImageAlternative : this.logoImage
    return html`
      <div id="layout">
        <main id="step">
          <div id="form">
            ${logo ? html`<img id="logo" src=${logo} alt="crombolo" />` : nothing}
            ${body}
          </div>
        </main>
        ${plain ? nothing : html`<div id="sun"><div id="bands"></div>${pastry()}</div>`}
      </div>
    `
  }

  /** A button per backoffice identity provider, each returning here signed in. */
  #providers() {
    if (!this.externalProviders?.length) return nothing
    // The one way in, come back refused, is tried again from here rather than sent round again.
    const again = this._error && this.disableLocalLogin && this.externalProviders.length === 1
    return html`<div id="providers">
      ${this.externalProviders.map((provider) => {
        const label = again ? 'Try again' : `Sign in with ${provider.name}`
        return html`<uui-button look="outline" href=${provider.url} label=${label}>${label}</uui-button>`
      })}
    </div>`
  }

  #loginForm() {
    // With local sign-in off, the providers are the only way in.
    if (this.disableLocalLogin)
      return html`
          <h1>Sign in</h1>
          ${this.#noticed()}
          ${this.#refused()}
          ${this.#providers()}
      `
    // The fields speak for themselves, and the heading is drawn only when there is news to give.
    const plain = !this._notice && !(this._link && this._error)
    return html`
          <h1 class=${plain ? 'unseen' : ''}>Sign in</h1>
          ${this.#noticed()}
          <form @submit=${this.#submit}>
            <uui-form-layout-item>
              <uui-label for="username" slot="label" required>
                ${this.usernameIsEmail ? 'Email' : 'Username'}
              </uui-label>
              <uui-input
                id="username"
                label=${this.usernameIsEmail ? 'Email' : 'Username'}
                name="username"
                type=${this.usernameIsEmail ? 'email' : 'text'}
                autocomplete="username"
                required
                ?disabled=${this._busy}></uui-input>
            </uui-form-layout-item>

            <uui-form-layout-item>
              <uui-label for="password" slot="label" required>Password</uui-label>
              <uui-input
                id="password"
                label="Password"
                name="password"
                type="password"
                class=${this.#mistyped ? 'mistyped' : ''}
                autocomplete="current-password"
                required
                ?disabled=${this._busy}></uui-input>
            </uui-form-layout-item>

            ${this.#refused()}

            <uui-button
              type="submit"
              look="primary"
              color="positive"
              .state=${this._busy ? 'waiting' : undefined}
              label="Sign in"></uui-button>
            ${
              this.allowPasswordReset
                ? html`<uui-button look="link" label="Forgotten password?" @click=${() => {
                    this._error = ''
                    this._view = 'forgot'
                  }}></uui-button>`
                : nothing
            }
          </form>
          ${this.#providers()}
    `
  }

  static styles = [
    sunriseStyles,
    css`
      :host {
        /* The radius of the sun, which the sky's bands are drawn round. */
        --sun: min(55px + 45vw, 161px + 24.7vw);
        --crombolo-sunrise-pastry: calc(2 * var(--sun));
        --slice: 37.8vh;
        --logo: 46px;
        display: block;
        height: 100vh;
        height: 100dvh;
        overflow: hidden auto;
        background: var(--uui-color-background);
      }
      :host(:not([high-contrast])) {
        background: var(--crombolo-sunrise-sky);
      }
      #layout {
        position: relative;
        display: flex;
        flex-direction: column;
        min-height: 100%;
        overflow: hidden;
      }
      #step {
        position: relative;
        z-index: 1;
        flex: 1 0 auto;
        display: grid;
        place-items: center;
        box-sizing: border-box;
        padding: 16px 24px;
      }
      /* The sun takes what the step leaves, up to its slice, so it sets as a step grows. */
      #sun {
        position: relative;
        flex: 10000 0 0;
        max-height: var(--slice);
        container-type: size;
      }
      #bands {
        position: absolute;
        left: calc(50% - var(--sun));
        width: calc(2 * var(--sun));
        aspect-ratio: 1;
        border-radius: 50%;
        background: var(--crombolo-sunrise-band-four);
        box-shadow:
          0 0 0 calc(0.2 * var(--sun)) var(--crombolo-sunrise-band-four),
          0 0 0 calc(0.48 * var(--sun)) var(--crombolo-sunrise-band-three),
          0 0 0 calc(0.86 * var(--sun)) var(--crombolo-sunrise-band-two),
          0 0 0 calc(1.3 * var(--sun)) var(--crombolo-sunrise-band-one);
      }
      @container (max-height: 39px) {
        .pastry {
          display: none;
        }
      }
      #form,
      form,
      #providers {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      #form {
        width: 100%;
        max-width: 380px;
      }
      #logo {
        align-self: center;
        height: var(--logo);
        margin-bottom: 6px;
      }
      .unseen {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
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
      uui-button[look='link'] {
        --uui-button-height: 24px;
        --uui-button-font-size: 15px;
        --uui-button-font-weight: 700;
        --uui-button-padding-top-factor: 0;
        --uui-button-padding-bottom-factor: 0;
        align-self: center;
        text-decoration: underline;
        text-underline-offset: 3px;
      }
      #notice {
        padding: 12px 16px;
        border-radius: 12px;
        background: var(--crombolo-sunrise-notice);
      }
      :host([high-contrast]) #notice {
        border: 2px solid;
        border-radius: 4px;
        background: none;
      }
      @media (max-width: 899px) {
        :host {
          --slice: 16vh;
          --logo: 36px;
        }
        #form {
          max-width: 360px;
        }
      }
      @media (max-width: 480px) {
        :host {
          --slice: 21.9vh;
          --logo: 32px;
        }
      }
      @media (max-height: 480px) {
        :host {
          --slice: 62px;
          --logo: 26px;
        }
        #step {
          padding-bottom: 8px;
        }
        #form,
        form {
          gap: 10px;
        }
      }
      /* A phone with its keyboard open has no room for the pastry. */
      @media (max-height: 480px) and (max-width: 439px) {
        :host {
          --slice: 0px;
        }
      }
      /* A short window: the fields and the button on one line. */
      @media (max-height: 480px) and (min-width: 440px) {
        :host {
          --sun: 36vw;
          --logo: 28px;
        }
        #form {
          max-width: 860px;
          gap: 14px;
        }
        #logo {
          align-self: flex-start;
          margin-bottom: 0;
        }
        form,
        #providers {
          flex-flow: row wrap;
          align-items: flex-end;
          gap: 14px 8px;
        }
        form uui-form-layout-item {
          flex: 1 1 0;
          min-width: 0;
        }
        form uui-button[look='primary'] {
          flex: none;
        }
        form #error {
          order: -1;
          flex: 1 0 100%;
        }
        /* As wide as the line, so that it takes one of its own. */
        form uui-button[look='link'] {
          flex: 1 0 100%;
          --uui-button-content-align: flex-start;
          --uui-button-padding-left-factor: 0;
        }
      }
      @media (max-height: 480px) and (min-width: 700px) {
        :host {
          --logo: 38px;
        }
        form,
        #providers {
          column-gap: 14px;
        }
      }
    `,
  ]
}

customElements.define('crombolo-login', CromboloLoginElement)
