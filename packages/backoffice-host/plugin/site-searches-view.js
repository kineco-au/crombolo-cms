/** Insights, Site searches (story 603): what visitors search for, and what found nothing. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { readSearches } from './site-searches-client.js'
import {
  countSays,
  foundSays,
  languageName,
  noneSays,
  PAGE_SIZE,
  PERIODS,
  searchesQuery,
} from './site-searches-model.js'
import { readSynonyms, synonymsHref } from './synonyms-client.js'
import { groupOf } from './synonyms-model.js'

export default class CromboloSiteSearchesElement extends UmbLitElement {
  static properties = {
    _asked: { state: true },
    _found: { state: true },
    _cultures: { state: true },
    _message: { state: true },
    _synonyms: { state: true },
  }

  #latest = 0
  #typing

  constructor() {
    super()
    this._asked = { days: 30, culture: '', nothing: false, text: '', page: 1 }
    this._cultures = []
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
    // Refused to those who may not open Settings, who are offered none.
    readSynonyms().then(
      (found) => {
        if (found.takes && !found.locked) this._synonyms = found.items
      },
      () => {},
    )
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this.#typing)
  }

  async #load() {
    const asking = ++this.#latest
    try {
      const found = await readSearches(searchesQuery(this._asked))
      if (asking !== this.#latest) return
      this._found = found
      this._cultures = found.cultures
      this._message = undefined
    } catch (error) {
      if (asking === this.#latest) this._message = error.message
    }
  }

  #ask(change) {
    this._asked = { ...this._asked, page: 1, ...change }
    this.#load()
  }

  #type(text) {
    this._asked = { ...this._asked, page: 1, text }
    clearTimeout(this.#typing)
    this.#typing = setTimeout(() => this.#load(), 250)
  }

  #head() {
    const { days, culture } = this._asked
    const languages = this._cultures.filter(Boolean)
    return html`<div class="head">
      <h1>Site searches</h1>
      <uui-select
        label="Period"
        .options=${PERIODS.map((p) => ({
          name: p.name,
          value: String(p.days),
          selected: p.days === days,
        }))}
        @change=${(e) => this.#ask({ days: Number(e.target.value) })}
      ></uui-select>
      ${
        languages.length > 1 || culture
          ? html`<uui-select
              label="Language"
              .options=${[
                { name: 'All languages', value: '', selected: culture === '' },
                ...languages.map((code) => ({
                  name: languageName(code),
                  value: code,
                  selected: code === culture,
                })),
              ]}
              @change=${(e) => this.#ask({ culture: e.target.value })}
            ></uui-select>`
          : nothing
      }
    </div>`
  }

  #which(label, none) {
    const on = this._asked.nothing === none
    return html`<uui-button
      look=${on ? 'primary' : 'default'}
      label=${label}
      aria-pressed=${on ? 'true' : 'false'}
      @click=${() => this.#ask({ nothing: none })}
    ></uui-button>`
  }

  #list() {
    const found = this._found
    if (!found) return this._message ? nothing : html`<uui-loader></uui-loader>`
    if (found.items.length === 0) return html`<p>${noneSays(this._asked)}</p>`
    const languages = this._cultures.filter(Boolean).length > 1
    return html`<uui-table aria-label="Site searches">
      <uui-table-head>
        <uui-table-head-cell>Searched for</uui-table-head-cell>
        ${languages ? html`<uui-table-head-cell>Language</uui-table-head-cell>` : nothing}
        <uui-table-head-cell class="number">Times</uui-table-head-cell>
        <uui-table-head-cell class="number">Results</uui-table-head-cell>
        ${this._synonyms ? html`<uui-table-head-cell></uui-table-head-cell>` : nothing}
      </uui-table-head>
      ${found.items.map(
        (item) => html`<uui-table-row>
          <uui-table-cell><strong>${item.phrase}</strong></uui-table-cell>
          ${languages ? html`<uui-table-cell>${languageName(item.culture)}</uui-table-cell>` : nothing}
          <uui-table-cell class="number">${item.times.toLocaleString()}</uui-table-cell>
          <uui-table-cell class="number">
            ${
              item.results > 0
                ? foundSays(item)
                : html`<uui-tag color="warning" look="secondary">${foundSays(item)}</uui-tag>`
            }
          </uui-table-cell>
          ${this._synonyms ? this.#synonym(item) : nothing}
        </uui-table-row>`,
      )}
    </uui-table>`
  }

  #synonym({ phrase, culture }) {
    const label = groupOf(this._synonyms, phrase) ? 'Edit synonyms' : 'Add synonym'
    return html`<uui-table-cell class="number"
      ><uui-button
        look="default"
        label=${`${label}: ${phrase}`}
        href=${synonymsHref(phrase, culture)}
        >${label}</uui-button
      ></uui-table-cell
    >`
  }

  #pages() {
    const pages = Math.ceil((this._found?.total ?? 0) / PAGE_SIZE)
    if (pages <= 1) return nothing
    return html`<uui-pagination
      .current=${this._asked.page}
      .total=${pages}
      @change=${(e) => this.#ask({ page: e.target.current })}
    ></uui-pagination>`
  }

  render() {
    return html`${this.#head()}
      <uui-box>
        <div slot="header" class="which" role="group" aria-label="Show">
          ${this.#which('All searches', false)} ${this.#which('Found nothing', true)}
        </div>
        <uui-input
          slot="header-actions"
          type="search"
          label="Filter"
          placeholder="Filter"
          .value=${this._asked.text}
          @input=${(e) => this.#type(e.target.value)}
        ></uui-input>
        ${this._message ? html`<p role="alert">${this._message}</p>` : nothing} ${this.#list()}
        ${this.#pages()}
      </uui-box>
      ${this._found?.searches || this._found?.others ? html`<small>${countSays(this._found)}</small>` : nothing}`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-4);
      margin-bottom: var(--uui-size-space-5);
    }
    h1 {
      margin: 0 auto 0 0;
      font-size: var(--uui-type-h3-size);
    }
    .which {
      display: flex;
      gap: var(--uui-size-space-2);
    }
    .number {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    uui-pagination {
      margin-top: var(--uui-size-space-5);
    }
    small {
      display: block;
      margin-top: var(--uui-size-space-4);
      color: var(--uui-color-text-alt);
    }
  `
}

customElements.define('crombolo-site-searches', CromboloSiteSearchesElement)

export { CromboloSiteSearchesElement as element }
