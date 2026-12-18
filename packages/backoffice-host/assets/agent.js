/**
 * The page a person allows their own agent on (story 643): the agent asked to
 * sign in through OAuth, and the person, signed in here, chooses what it may do
 * and allows it, or declines. Allowed, the agent is sent back with its code.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import '@umbraco-cms/backoffice/external/uui'

const API = '/umbraco/management/api/v1/security/back-office'

const SETS = {
  content: {
    name: 'Pages and media',
    says: 'Read and change pages, media, translations and comments',
  },
  read: { name: 'Look only', says: 'Read what you can see, change nothing' },
  all: { name: 'Everything you can do', says: 'Also types, settings, users and workspaces' },
}
const ORDER = ['content', 'read', 'all']

class CromboloAgentElement extends LitElement {
  static properties = {
    request: { type: String },
    logoImage: { type: String, attribute: 'logo-image' },
    _pending: { state: true },
    _picked: { state: true },
    _error: { state: true },
    _done: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this.request = ''
    this.logoImage = ''
    this._pending = undefined
    this._picked = 'content'
    this._error = ''
    this._done = undefined
    this._busy = true
  }

  connectedCallback() {
    super.connectedCallback()
    this.#look()
  }

  async #look() {
    try {
      const response = await fetch(
        `${API}/agent/pending?request=${encodeURIComponent(this.request)}`,
        { credentials: 'include' },
      )
      if (response.ok) {
        this._pending = await response.json()
        const sets = this._pending.toolSets
        if (!sets.includes(this._picked)) this._picked = sets[0]
        return
      }
      const problem = await response.json().catch(() => ({}))
      this._error = problem.detail ?? problem.title ?? 'That sign-in is not waiting.'
    } catch {
      this._error = 'Could not reach the server.'
    } finally {
      this._busy = false
    }
  }

  async #decide(allow) {
    this._busy = true
    this._error = ''
    try {
      const response = await fetch(`${API}/agent/decide`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ request: this.request, allow, toolSet: this._picked }),
      })
      if (!response.ok) {
        this._error = 'That sign-in is no longer waiting. Start again from your agent.'
        this._pending = undefined
        return
      }
      const { redirect } = await response.json()
      this._done = allow ? 'allowed' : 'declined'
      if (allow) setTimeout(() => window.location.assign(redirect), 600)
      // Declined, the agent still hears so, and stops waiting.
      else fetch(redirect, { mode: 'no-cors', credentials: 'omit' }).catch(() => {})
    } catch {
      this._error = 'Could not reach the server.'
    } finally {
      this._busy = false
    }
  }

  #body() {
    const pending = this._pending
    if (this._done === 'allowed')
      return html`<h1 class="uui-h3" id="allowed">${pending.name} is allowed</h1>
        <p role="status">Going back to ${pending.returnsTo}…</p>`
    if (this._done === 'declined')
      return html`<h1 class="uui-h3">Declined</h1>
        <p role="status">${pending.name} was not given access. You can close this window.</p>`
    if (!pending)
      return html`<h1 class="uui-h3">Allow an agent</h1>
        ${this._error ? html`<p id="error" role="alert">${this._error}</p>` : nothing}`
    const sets = ORDER.filter((set) => pending.toolSets.includes(set))
    return html`
      <h1 class="uui-h3">Allow ${pending.name} to act as you?</h1>
      <p class="quiet">It will return to <strong>${pending.returnsTo}</strong></p>
      <fieldset>
        <legend>What it can do</legend>
        ${sets.map(
          (set) => html`<label class=${this._picked === set ? 'picked' : ''}>
            <input
              type="radio"
              name="set"
              .value=${set}
              .checked=${this._picked === set}
              @change=${() => {
                this._picked = set
              }}
            />
            <span><strong>${SETS[set].name}</strong><span class="quiet">${SETS[set].says}</span></span>
          </label>`,
        )}
      </fieldset>
      ${this._error ? html`<p id="error" role="alert">${this._error}</p>` : nothing}
      <div id="actions">
        <uui-button look="primary" color="positive" label="Allow"
          .state=${this._busy ? 'waiting' : undefined} @click=${() => this.#decide(true)}></uui-button>
        <uui-button look="outline" label="Decline" @click=${() => this.#decide(false)}></uui-button>
      </div>
      ${pending.signedInAs ? html`<p class="quiet">Signed in as ${pending.signedInAs}</p>` : nothing}
    `
  }

  render() {
    return html`
      <div id="layout">
        <uui-box id="card">
          ${this.logoImage ? html`<img id="logo" src=${this.logoImage} alt="" />` : nothing}
          ${this._busy && !this._pending && !this._error ? nothing : this.#body()}
        </uui-box>
      </div>
    `
  }

  static styles = css`
    :host {
      display: block;
      min-height: 100vh;
      background: var(--uui-color-surface-alt, #f4f4f4);
      color: var(--uui-color-text);
    }
    #layout {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 16px;
      box-sizing: border-box;
    }
    #card {
      width: 100%;
      max-width: 460px;
    }
    #logo {
      display: block;
      height: 48px;
      margin-bottom: var(--uui-size-space-4, 12px);
    }
    h1 {
      margin: 0 0 var(--uui-size-space-2, 6px);
    }
    p {
      margin: 0 0 var(--uui-size-space-4, 12px);
    }
    .quiet {
      color: var(--uui-color-text-alt, #5c4335);
    }
    fieldset {
      border: 0;
      margin: 0 0 var(--uui-size-space-5, 18px);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3, 9px);
    }
    legend {
      font-weight: 700;
      margin-bottom: var(--uui-size-space-3, 9px);
      padding: 0;
    }
    label {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      border: 1px solid var(--uui-color-border, #e7dcd2);
      border-radius: 8px;
      padding: 12px 14px;
      cursor: pointer;
    }
    label.picked {
      border-color: var(--uui-color-selected, #cb6f48);
    }
    label > span {
      display: flex;
      flex-direction: column;
    }
    input {
      margin: 3px 0 0;
      width: 18px;
      height: 18px;
    }
    #actions {
      display: flex;
      gap: var(--uui-size-space-3, 9px);
      margin-bottom: var(--uui-size-space-4, 12px);
    }
    #actions uui-button {
      flex: 1;
    }
    #error {
      color: var(--uui-color-danger-standalone, #d42054);
    }
  `
}

customElements.define('crombolo-agent', CromboloAgentElement)
