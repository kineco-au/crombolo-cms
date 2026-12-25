/**
 * The page a push to a protected environment is approved on (story 107). The
 * person who pushed shares its link; someone else allowed to push here looks at
 * who sent it and when, and approves or declines it.
 */
import { html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import '@umbraco-cms/backoffice/external/uui'
import { approvalPage, approvalStyles } from '../crombolo/sign-in/approval-page.js'
import { markContrast } from '../crombolo/sign-in/sunrise.js'

const API = '/crombolo/remote/v1/jobs'

class CromboloRemoteApprovalElement extends LitElement {
  static properties = {
    job: { type: String },
    logoImage: { type: String, attribute: 'logo-image' },
    _job: { state: true },
    _error: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this.job = ''
    this.logoImage = ''
    this._job = undefined
    this._error = ''
    this._busy = false
  }

  connectedCallback() {
    super.connectedCallback()
    markContrast(this)
    this.#load()
  }

  async #load() {
    const response = await fetch(`${API}/${encodeURIComponent(this.job)}`, {
      credentials: 'include',
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      this._error = body.title ?? 'There is no such push.'
      return
    }
    this._job = body
  }

  async #decide(approve) {
    this._busy = true
    this._error = ''
    const response = await fetch(
      `${API}/${encodeURIComponent(this.job)}/${approve ? 'approve' : 'decline'}`,
      {
        method: 'POST',
        credentials: 'include',
      },
    )
    const body = await response.json().catch(() => ({}))
    this._busy = false
    if (!response.ok) {
      this._error = body.title ?? 'That could not be done.'
      return
    }
    this._job = body
  }

  #body() {
    const job = this._job
    if (!job)
      return this._error ? html`<p id="error">${this._error}</p>` : html`<uui-loader></uui-loader>`
    const when = new Date(job.createdAt).toLocaleString()
    if (job.state !== 'approval-required')
      return html`<p>
        ${job.state === 'refused' ? (job.problem?.title ?? 'This push was declined.') : 'This push has been decided.'}
      </p>`
    return html`
      <p>
        <strong>${job.requestedBy}</strong> wants to replace <strong>${job.environment}</strong> with a copy of their
        site, sent ${when}. Everything on ${job.environment} that is not in it goes to the recycle bin, and a backup is
        taken first.
      </p>
      ${this._error ? html`<p id="error" role="alert">${this._error}</p>` : nothing}
      <div id="actions">
        <uui-button look="primary" color="positive" label="Approve" .state=${this._busy ? 'waiting' : undefined}
          @click=${() => this.#decide(true)}></uui-button>
        <uui-button look="outline" label="Decline" @click=${() => this.#decide(false)}></uui-button>
      </div>`
  }

  render() {
    return approvalPage(
      this.logoImage,
      html`<h1>Approve a push</h1>
        ${this.#body()}`,
    )
  }

  static styles = approvalStyles
}

customElements.define('crombolo-remote-approval', CromboloRemoteApprovalElement)
