/** Settings → Search, Site search (story 629): whether it is ready, reloading it, and how far that is. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { askAgainIn, siteSearchSays } from './site-search-status-model.js'

const address = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/site-search`
}

const ICONS = {
  ready: 'icon-check',
  reloading: 'icon-sync',
  'setting-up': 'icon-sync',
  down: 'icon-alert',
}

export default class CromboloSiteSearchStatusElement extends UmbLitElement {
  static properties = {
    _state: { state: true },
    _message: { state: true },
    _starting: { state: true },
  }

  #timer

  connectedCallback() {
    super.connectedCallback()
    this.#ask()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this.#timer)
  }

  async #ask(method = 'GET') {
    clearTimeout(this.#timer)
    try {
      const response = await fetch(address(), {
        method,
        credentials: 'include',
        headers: { accept: 'application/json' },
      })
      // 409: someone else has just started one, which the next answer shows.
      if (response.status === 409) return await this.#ask()
      if (!response.ok) throw new Error()
      this._state = await response.json()
      this._message = undefined
    } catch {
      this._message =
        method === 'POST' ? 'Site search was not reloaded.' : 'Site search could not be checked.'
    }
    clearTimeout(this.#timer)
    if (this.isConnected) this.#timer = setTimeout(() => this.#ask(), askAgainIn(this._state))
  }

  async #reload() {
    this._starting = true
    await this.#ask('POST')
    this._starting = false
  }

  render() {
    const state = this._state
    const message = this._message ? html`<p role="alert">${this._message}</p>` : nothing
    if (!state)
      return html`<uui-box headline="Site search">
        ${this._message ? message : html`<uui-loader></uui-loader>`}
      </uui-box>`
    const { title, line, percent, reloadable } = siteSearchSays(state)
    return html`<uui-box headline="Site search">
      <div class="row">
        <div class="says">
          <div class="status ${state.status}" role="status">
            <umb-icon name=${ICONS[state.status]}></umb-icon>${title}
          </div>
          <div class="line">${line}</div>
        </div>
        <uui-button
          look="secondary"
          label="Reload"
          ?disabled=${!reloadable || this._starting}
          @click=${() => this.#reload()}
        ></uui-button>
      </div>
      ${
        percent === undefined
          ? nothing
          : html`<uui-progress-bar
              role="progressbar"
              aria-label="Pages reloaded"
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow=${percent}
              .progress=${percent}
            ></uui-progress-bar>`
      }
      ${message}
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-4);
    }
    .says {
      flex: 1 1 300px;
      min-width: 0;
    }
    .status {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      font-weight: 700;
    }
    .ready umb-icon {
      color: var(--uui-color-positive);
    }
    .reloading umb-icon,
    .setting-up umb-icon {
      color: var(--uui-color-interactive-emphasis);
    }
    .down {
      color: var(--uui-color-danger-standalone);
    }
    .line {
      color: var(--uui-color-text-alt);
      font-variant-numeric: tabular-nums;
    }
    uui-progress-bar {
      margin-top: var(--uui-size-space-4);
    }
  `
}

customElements.define('crombolo-site-search-status', CromboloSiteSearchStatusElement)
