/**
 * SEO & sharing, in Settings: the site-wide values every page falls back to, and
 * the robots file. The page for an address that does not exist is `not-found-page.js`.
 *
 * Each field starts from the site's configuration. A value saved here overrides
 * it, and "Use the default" removes the override, so the configuration applies
 * again; the label beside each field says which is in force.
 */
// For its side effect: it registers `umb-input-media`, which the shell otherwise loads lazily.
import '@umbraco-cms/backoffice/media'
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

/** The search indexes were below this address until story 629: an old link goes on to Search. */
function forwarded() {
  const { pathname } = location
  const to = pathname.replace(/\/search-and-sharing\/indexes(?=\/|$)/, '/search/indexes')
  if (to === pathname) return false
  history.replaceState(null, '', to)
  window.dispatchEvent(new PopStateEvent('popstate'))
  return true
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default class CromboloSeoDashboardElement extends UmbLitElement {
  static properties = {
    _settings: { state: true },
    _main: { state: true },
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
    if (!forwarded()) this.#load()
  }

  async #load() {
    try {
      const [settings, main] = await Promise.all([readSettings(), howMainStands()])
      this._main = main
      this._settings = settings
      this._draft = {}
    } catch (error) {
      this._message = error.message
    }
  }

  #value(field) {
    return field in this._draft ? this._draft[field] : this._settings.effective[field]
  }

  #set(field, value) {
    this._draft = { ...this._draft, [field]: value }
  }

  async #save(changes) {
    this._saving = true
    try {
      this._settings = await saveSettings(changes)
      this._draft = {}
      this._message = 'Saved.'
    } catch (error) {
      this._message = error.message
    } finally {
      this._saving = false
    }
  }

  #source(field) {
    const source = this._settings.sources[field]
    return html`
      <span class="source">
        <uui-tag look="secondary">${SOURCES[source]}</uui-tag>
        ${
          source === 'backoffice' && !this._main.readOnly
            ? html`<uui-button
                compact
                look="placeholder"
                label="Use the default"
                @click=${() => this.#save({ [field]: null })}
              ></uui-button>`
            : nothing
        }
      </span>
    `
  }

  #field(field, label, description, control) {
    return html`
      <div class="field">
        <div class="label">
          <strong>${label}</strong>
          ${this.#source(field)}
        </div>
        <small>${description}</small>
        ${control}
      </div>
    `
  }

  #toggle(field, label, description) {
    return this.#field(
      field,
      label,
      description,
      html`<uui-toggle
        .checked=${Boolean(this.#value(field))}
        label=${label}
        ?readonly=${this._main.readOnly}
        @change=${(event) => this.#set(field, event.target.checked)}
      ></uui-toggle>`,
    )
  }

  #text(field, label, description, placeholder = '') {
    return this.#field(
      field,
      label,
      description,
      html`<uui-input
        .value=${this.#value(field) ?? ''}
        label=${label}
        placeholder=${placeholder}
        ?readonly=${this._main.readOnly}
        @input=${(event) => this.#set(field, event.target.value)}
      ></uui-input>`,
    )
  }

  render() {
    if (!this._settings)
      return this._message
        ? html`<uui-box><p>${this._message}</p></uui-box>`
        : html`<uui-loader></uui-loader>`
    const image = this.#value('defaultImage')
    return html`
      <uui-box>
        ${this.#toggle(
          'indexable',
          'Let search engines list this site',
          'Turn off for a site that is not live yet, such as a staging copy.',
        )}
        ${this.#toggle(
          'sitemap',
          'Offer a list of pages to search engines',
          'Lists every published page at /sitemap.xml, except those hidden from it.',
        )}
        ${this.#text('siteName', 'Site name', 'Shown when a page is shared.')}
        ${this.#text(
          'titleSuffix',
          'Added to every page title',
          'For example " | Acme". Leave empty for none.',
        )}
        ${this.#field(
          'defaultImage',
          'Sharing image',
          'Used when a page without its own image is shared.',
          html`<umb-input-media
            max="1"
            ?readonly=${this._main.readOnly}
            .selection=${UUID.test(image ?? '') ? [image] : []}
            @change=${(event) => this.#set('defaultImage', event.target.selection?.[0] ?? '')}
          ></umb-input-media>`,
        )}
        ${this.#field(
          'robotsTxt',
          'Instructions for search engines',
          'The rules in /robots.txt. The address of the page list is added for you.',
          html`<uui-textarea
            .value=${this.#value('robotsTxt') ?? ''}
            label="Instructions for search engines"
            ?readonly=${this._main.readOnly}
            @input=${(event) => this.#set('robotsTxt', event.target.value)}
          ></uui-textarea>`,
        )}
        <div class="actions">
          ${
            this._main.readOnly
              ? editButton(this._main, {
                  kind: 'settings',
                  item: SETTINGS_FILES.seo,
                  named: 'Search & sharing',
                  placement: 'top-start',
                })
              : html`<uui-button
                  look="primary"
                  color="positive"
                  label="Save"
                  ?disabled=${this._saving || Object.keys(this._draft).length === 0}
                  @click=${() => this.#save(this._draft)}
                ></uui-button>`
          }
          ${this._message ? html`<span>${this._message}</span>` : nothing}
        </div>
      </uui-box>
    `
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
      margin-bottom: var(--uui-size-layout-1);
    }
    .label {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
    }
    .source {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-2);
    }
    small {
      color: var(--uui-color-text-alt);
    }
    uui-textarea {
      --uui-textarea-min-height: 8em;
      font-family: monospace;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
    }
  `
}

customElements.define('crombolo-seo-dashboard', CromboloSeoDashboardElement)
