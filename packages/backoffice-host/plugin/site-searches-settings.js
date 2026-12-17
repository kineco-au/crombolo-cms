/** Settings → Search, Site search: its state (story 629), then counting searches, how long they are kept, clearing them (story 603). */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ask } from './ask.js'
import './site-search-status.js'
import {
  clearSearches,
  readSearchesSettings,
  saveSearchesSettings,
} from './site-searches-client.js'
import { wholeMonths } from './site-searches-model.js'

const SOURCES = {
  backoffice: 'Set here',
  config: 'From the site configuration',
  default: 'Default',
}

export default class CromboloSiteSearchesSettingsElement extends UmbLitElement {
  static properties = {
    _settings: { state: true },
    _draft: { state: true },
    _message: { state: true },
    _saving: { state: true },
  }

  constructor() {
    super()
    this._draft = {}
  }

  connectedCallback() {
    super.connectedCallback()
    this.#run(readSearchesSettings)
  }

  async #run(work, said) {
    this._saving = true
    try {
      this._settings = await work()
      this._draft = {}
      this._message = said
    } catch (error) {
      this._message = error.message
    } finally {
      this._saving = false
    }
  }

  #save(changes) {
    return this.#run(() => saveSearchesSettings(changes), 'Saved.')
  }

  async #clear() {
    const sure = await ask(this, {
      headline: 'Clear site searches',
      content: 'Every count of what visitors searched for is deleted for good.',
      confirmLabel: 'Clear',
    })
    if (!sure) return
    try {
      await clearSearches()
      this._message = 'Cleared.'
    } catch (error) {
      this._message = error.message
    }
  }

  #value(field) {
    return this._draft[field] ?? this._settings.effective[field]
  }

  #source(field) {
    const source = this._settings.sources[field]
    return html`<span class="source">
      <uui-tag look="secondary">${SOURCES[source]}</uui-tag>
      ${
        source === 'backoffice'
          ? html`<uui-button
              compact
              look="placeholder"
              label="Use the default"
              @click=${() => this.#save({ [field]: null })}
            ></uui-button>`
          : nothing
      }
    </span>`
  }

  render() {
    return html`<crombolo-site-search-status></crombolo-site-search-status>
      ${this.#counting()}`
  }

  #counting() {
    if (!this._settings)
      return this._message
        ? html`<uui-box><p role="alert">${this._message}</p></uui-box>`
        : html`<uui-loader></uui-loader>`
    return html`<uui-box headline="What visitors search for">
      <div class="field">
        <uui-toggle
          label="Count what visitors search for"
          .checked=${this.#value('countSearches')}
          @change=${(e) => {
            this._draft = { ...this._draft, countSearches: e.target.checked }
          }}
        ></uui-toggle>
        ${this.#source('countSearches')}
      </div>
      <div class="field">
        <uui-label for="months">Months to keep them</uui-label>
        <uui-input
          id="months"
          type="number"
          min="0"
          max="1200"
          label="Months to keep them, 0 for always"
          .value=${String(this.#value('keepSearchesMonths'))}
          @input=${(e) => {
            this._draft = { ...this._draft, keepSearchesMonths: e.target.value }
          }}
        ></uui-input>
        <small>0 keeps them always</small>
        ${this.#source('keepSearchesMonths')}
      </div>
      <div class="actions">
        <uui-button
          look="primary"
          label="Save"
          ?disabled=${this._saving || Object.keys(this._draft).length === 0 || !wholeMonths(this.#value('keepSearchesMonths'))}
          @click=${() =>
            this.#save({
              ...this._draft,
              ...('keepSearchesMonths' in this._draft
                ? { keepSearchesMonths: Number(this._draft.keepSearchesMonths) }
                : {}),
            })}
        ></uui-button>
        <uui-button
          look="secondary"
          color="danger"
          label="Clear"
          ?disabled=${this._saving}
          @click=${() => this.#clear()}
        ></uui-button>
        ${this._message ? html`<span role="status">${this._message}</span>` : nothing}
      </div>
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    crombolo-site-search-status {
      margin-bottom: var(--uui-size-space-5);
    }
    .field,
    .source,
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
    }
    .field {
      margin-bottom: var(--uui-size-space-5);
    }
    uui-input {
      width: 6em;
    }
    small {
      color: var(--uui-color-text-alt);
    }
  `
}

customElements.define('crombolo-site-searches-settings', CromboloSiteSearchesSettingsElement)
