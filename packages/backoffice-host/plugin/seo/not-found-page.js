/** The page shown for an address that does not exist, in Settings → Content settings → URLs. */
// For its side effect: it registers `umb-input-document`, which the shell otherwise loads lazily.
import '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { readSettings, saveSettings } from './client.js'

const SOURCES = {
  backoffice: 'Set here',
  config: 'From the site configuration',
  default: 'Default',
}

export default class CromboloNotFoundPageElement extends UmbLitElement {
  static properties = {
    _settings: { state: true },
    _draft: { state: true },
    _message: { state: true },
    _saving: { state: true },
  }

  connectedCallback() {
    super.connectedCallback()
    this.#run(readSettings)
  }

  async #run(work, said) {
    this._saving = true
    try {
      this._settings = await work()
      this._draft = undefined
      this._message = said
    } catch (error) {
      this._message = error.message
    } finally {
      this._saving = false
    }
  }

  #save(notFoundPage) {
    return this.#run(() => saveSettings({ notFoundPage }), 'Saved.')
  }

  #body() {
    if (!this._settings)
      return this._message
        ? html`<p role="alert">${this._message}</p>`
        : html`<uui-loader></uui-loader>`
    const rules = this._draft ?? this._settings.effective.notFoundPage ?? []
    const scoped = rules.some((rule) => rule.host || rule.culture)
    const source = this._settings.sources.notFoundPage
    return html`
      <div class="row">
        <small>
          ${
            scoped
              ? 'The site configuration chooses a page per address or language. Choosing one here uses it everywhere.'
              : 'Shown, with a "not found" status, when nothing else answers an address.'
          }
        </small>
        <uui-tag look="secondary">${SOURCES[source]}</uui-tag>
        ${
          source === 'backoffice'
            ? html`<uui-button
                compact
                look="placeholder"
                label="Use the default"
                @click=${() => this.#save(null)}
              ></uui-button>`
            : nothing
        }
      </div>
      <umb-input-document
        max="1"
        .selection=${rules[0]?.document && !scoped ? [rules[0].document] : []}
        @change=${(event) => {
          const key = event.target.selection?.[0]
          this._draft = key ? [{ document: key }] : []
        }}
      ></umb-input-document>
      <div class="row">
        <uui-button
          look="primary"
          label="Save"
          ?disabled=${this._saving || !this._draft}
          @click=${() => this.#save(this._draft)}
        ></uui-button>
        ${this._message ? html`<span role="status">${this._message}</span>` : nothing}
      </div>
    `
  }

  render() {
    return html`<uui-box headline="Page for addresses that do not exist">${this.#body()}</uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: 0 var(--uui-size-layout-1) var(--uui-size-layout-1);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-3);
    }
    small {
      color: var(--uui-color-text-alt);
    }
    umb-input-document {
      display: block;
      margin: var(--uui-size-space-4) 0;
    }
  `
}

customElements.define('crombolo-not-found-page', CromboloNotFoundPageElement)
