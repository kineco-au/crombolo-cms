/**
 * The page shown for an address that does not exist, in Settings → Content settings → URLs; and,
 * the same card for another field, the page shown while the site is upgraded (story 636).
 */
// For its side effect: it registers `umb-input-document`, which the shell otherwise loads lazily.
import '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { editButton, SETTINGS_FILES } from '../main-own-screens.js'
import { howMainStands } from '../main-read-only.js'
import { readSettings, saveSettings } from './client.js'

const SOURCES = {
  backoffice: 'Set here',
  config: 'From the site configuration',
  default: 'Default',
}

export default class CromboloNotFoundPageElement extends UmbLitElement {
  static field = 'notFoundPage'
  static headline = 'Page for addresses that do not exist'
  static says = 'Shown, with a "not found" status, when nothing else answers an address.'

  static properties = {
    _settings: { state: true },
    _main: { state: true },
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
      const [settings, main] = await Promise.all([work(), howMainStands()])
      this._main = main
      this._settings = settings
      this._draft = undefined
      this._message = said
    } catch (error) {
      this._message = error.message
    } finally {
      this._saving = false
    }
  }

  get #kind() {
    return /** @type {typeof CromboloNotFoundPageElement} */ (this.constructor)
  }

  #save(rules) {
    return this.#run(() => saveSettings({ [this.#kind.field]: rules }), 'Saved.')
  }

  #body() {
    if (!this._settings)
      return this._message
        ? html`<p role="alert">${this._message}</p>`
        : html`<uui-loader></uui-loader>`
    const rules = this._draft ?? this._settings.effective[this.#kind.field] ?? []
    const scoped = rules.some((rule) => rule.host || rule.culture)
    const source = this._settings.sources[this.#kind.field]
    return html`
      <div class="row">
        <small>
          ${
            scoped
              ? 'The site configuration chooses a page per address or language. Choosing one here uses it everywhere.'
              : this.#kind.says
          }
        </small>
        <uui-tag look="secondary">${SOURCES[source]}</uui-tag>
        ${
          source === 'backoffice' && !this._main.readOnly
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
        ?readonly=${this._main.readOnly}
        .selection=${rules[0]?.document && !scoped ? [rules[0].document] : []}
        @change=${(event) => {
          const key = event.target.selection?.[0]
          this._draft = key ? [{ document: key }] : []
        }}
      ></umb-input-document>
      <div class="row">
        ${
          this._main.readOnly
            ? editButton(this._main, {
                kind: 'settings',
                item: SETTINGS_FILES.seo,
                named: this.#kind.headline,
                placement: 'top-start',
              })
            : html`<uui-button
                look="primary"
                color="positive"
                label="Save"
                ?disabled=${this._saving || !this._draft}
                @click=${() => this.#save(this._draft)}
              ></uui-button>`
        }
        ${this._message ? html`<span role="status">${this._message}</span>` : nothing}
      </div>
    `
  }

  render() {
    return html`<uui-box headline=${this.#kind.headline}>${this.#body()}</uui-box>`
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

export class CromboloHoldingPageElement extends CromboloNotFoundPageElement {
  static field = 'holdingPage'
  static headline = 'Page shown while the site is upgraded'
  static says = 'Shown to visitors while the site is upgraded.'
}

customElements.define('crombolo-holding-page', CromboloHoldingPageElement)
