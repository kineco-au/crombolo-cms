/**
 * The terminals and agents signed in as the current person (stories 107, 643), in their
 * profile: each one named, an agent with what it can do, when it signed in and was last
 * used, and signed out from here.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { callerAt, managementUrl, settled } from './api.js'

const devices = callerAt(() => managementUrl('/security/back-office/devices'), {
  headers: { accept: undefined },
  strict: true,
})
const signOut = callerAt(() => managementUrl('/security/back-office/devices'), {
  headers: { accept: undefined },
})

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—')

/** What an agent was allowed, as the page that allowed it says. */
const TOOL_SETS = { content: 'Pages and media', read: 'Look only', all: 'Everything you can do' }

export default class CromboloSignedInDevicesElement extends UmbLitElement {
  static properties = { _devices: { state: true }, _error: { state: true } }

  constructor() {
    super()
    this._devices = undefined
    this._error = ''
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  async #load() {
    try {
      const { ok, body } = await settled(devices())
      this._devices = ok ? body : []
    } catch {
      this._error = 'Could not load what is signed in as you.'
    }
  }

  async #signOut(id) {
    const { ok } = await settled(signOut(`/${id}`, { method: 'DELETE' }))
    if (!ok) this._error = 'That could not be signed out.'
    await this.#load()
  }

  render() {
    if (!this._devices) return nothing
    return html`<uui-box headline="Signed in as you">
      ${this._error ? html`<p class="error">${this._error}</p>` : nothing}
      ${
        this._devices.length === 0
          ? html`<p>Nothing else is signed in as you.</p>`
          : html`<ul>
              ${this._devices.map(
                (device) => html`<li>
                  <div>
                    <span class="name">
                      <strong>${device.name ?? (device.kind === 'agent' ? 'An agent' : 'A terminal')}</strong>
                      ${
                        device.kind === 'agent' && device.toolSet
                          ? html`<span class="tag">${TOOL_SETS[device.toolSet]}</span>`
                          : nothing
                      }
                    </span>
                    <small>${device.kind === 'agent' ? 'allowed' : 'signed in'} ${when(device.signedInAt)}, last used ${when(device.lastUsedAt)}</small>
                  </div>
                  <uui-button look="secondary" label="Sign out" @click=${() => this.#signOut(device.id)}></uui-button>
                </li>`,
              )}
            </ul>`
      }
    </uui-box>`
  }

  static styles = css`
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: var(--uui-size-space-4);
      padding: var(--uui-size-space-3) 0;
      border-bottom: 1px solid var(--uui-color-divider);
    }
    li div {
      display: flex;
      flex-direction: column;
    }
    small {
      color: var(--uui-color-text-alt);
    }
    .name {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
    }
    .tag {
      font-size: 12px;
      font-weight: 700;
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--uui-color-surface-alt);
    }
    .error {
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-signed-in-devices', CromboloSignedInDevicesElement)
