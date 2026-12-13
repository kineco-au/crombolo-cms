/**
 * The Collection property editor (story 566): one collection from the site's
 * shop, with the order and the number a page shows, which start from the data
 * type's and are stored only where the page changes them.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { searchShop, shopItems, usedOn } from './commerce-client.js'
import {
  collectionSettings,
  collectionValue,
  otherPages,
  pickedRows,
  references,
  retryAfter,
  SORT_LABELS,
  SORTS,
} from './picker-model.js'
import { itemStyles, renderItem, renderUsedOn } from './picker-parts.js'

const TYPING_PAUSE_MS = 300

export default class CromboloCollectionPickerElement extends UmbLitElement {
  static properties = {
    value: { attribute: false },
    config: { attribute: false },
    _item: { state: true },
    _results: { state: true },
    _query: { state: true },
    _problem: { state: true },
    _usedOn: { state: true },
    _page: { state: true },
  }

  #typing
  #retry
  #loaded

  constructor() {
    super()
    this.value = undefined
    this._item = undefined
    this._results = undefined
    this._query = ''
    this._problem = undefined
    this._usedOn = []
    this._page = undefined
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      if (!context) return
      this.observe(context.unique, (unique) => {
        this._page = unique ? String(unique) : undefined
      })
    })
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this.#typing)
    clearTimeout(this.#retry)
  }

  updated(changed) {
    if (changed.has('value')) this.#load()
  }

  get #defaults() {
    return collectionSettings(this.config)
  }

  get #ref() {
    return references(this.value)[0]
  }

  #failed(error, again) {
    this._problem = error.busy ? 'The shop is busy. Trying again…' : error.message
    clearTimeout(this.#retry)
    if (error.busy) this.#retry = setTimeout(again, retryAfter(error.retryAfter) * 1000)
  }

  async #load() {
    const ref = this.#ref
    const key = JSON.stringify(ref ?? null)
    if (key === this.#loaded) return
    if (!ref) {
      this.#loaded = key
      this._item = undefined
      return
    }
    try {
      const items = await shopItems('collection', [ref])
      if (JSON.stringify(this.#ref ?? null) !== key) return
      this.#loaded = key
      this._item = items[0]
      this._problem = undefined
      this._usedOn = await usedOn('collection', [ref])
    } catch (error) {
      this.#failed(error, () => this.#load())
    }
  }

  #typed(event) {
    this._query = event.target.value
    clearTimeout(this.#typing)
    this.#typing = setTimeout(() => this.#search(), TYPING_PAUSE_MS)
  }

  async #search() {
    const query = this._query.trim()
    if (!query) {
      this._results = undefined
      return
    }
    try {
      const page = await searchShop(query, { kind: 'collection' })
      if (this._query.trim() !== query) return
      this._results = page.items ?? []
      this._problem = undefined
    } catch (error) {
      this.#failed(error, () => this.#search())
    }
  }

  get #chosen() {
    const value = this.value && typeof this.value === 'object' ? this.value : {}
    const defaults = this.#defaults
    return { sort: value.sort ?? defaults.sort, pageSize: value.pageSize ?? defaults.pageSize }
  }

  #change(value) {
    this.value = value
    this.dispatchEvent(new Event('change'))
  }

  #pick(item) {
    this._item = item
    this._results = undefined
    this._query = ''
    this.#loaded = JSON.stringify({ handle: item.handle, id: item.id })
    this.#change(collectionValue(item, this.#chosen, this.#defaults))
  }

  #set(choice) {
    const ref = this.#ref
    if (!ref) return
    this.#change(collectionValue(ref, { ...this.#chosen, ...choice }, this.#defaults))
  }

  render() {
    const ref = this.#ref
    const row = ref ? pickedRows([ref], this._item ? [this._item] : [])[0] : undefined
    const chosen = this.#chosen
    return html`
      ${this._problem ? html`<p class="problem" role="status">${this._problem}</p>` : nothing}
      ${
        row
          ? html`<div class="picked">
              ${renderItem(row.item, { missing: row.missing && this.#loaded !== undefined, ref })}
              ${renderUsedOn(otherPages(ref, this._usedOn, this._page))}
              <uui-button compact label="Remove" @click=${() => this.#change(undefined)}
                ><uui-icon name="icon-trash"></uui-icon
              ></uui-button>
            </div>
            <div class="choices">
              <uui-select
                label="Order"
                .options=${SORTS.map((sort) => ({
                  name: SORT_LABELS[sort],
                  value: sort,
                  selected: sort === chosen.sort,
                }))}
                @change=${(event) => this.#set({ sort: event.target.value })}
              ></uui-select>
              <uui-input
                type="number"
                min="1"
                max="250"
                label="Products a page"
                .value=${String(chosen.pageSize)}
                @change=${(event) => this.#set({ pageSize: Number(event.target.value) || undefined })}
              ></uui-input>
            </div>`
          : html`<uui-input
              label="Find a collection"
              placeholder="Find a collection"
              .value=${this._query}
              @input=${this.#typed}
            ></uui-input>`
      }
      ${
        !row && this._results
          ? this._results.length === 0
            ? html`<p class="none">No collections match.</p>`
            : html`<ul class="results">
                ${this._results.map(
                  (item) => html`<li>
                    ${renderItem(item)}
                    <uui-button look="secondary" label="Pick" @click=${() => this.#pick(item)}></uui-button>
                  </li>`,
                )}
              </ul>`
          : nothing
      }
    `
  }

  static styles = [
    itemStyles,
    css`
      :host {
        display: block;
      }
      .picked,
      li {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-3, 9px);
        padding: var(--uui-size-space-2, 6px) 0;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .choices {
        display: flex;
        gap: var(--uui-size-space-4, 12px);
        margin-top: var(--uui-size-space-3, 9px);
      }
      uui-input {
        width: 100%;
      }
      .choices uui-input {
        width: 10em;
      }
      .problem,
      .none {
        margin: 0 0 var(--uui-size-space-3, 9px);
        color: var(--uui-color-text-alt, #666);
      }
    `,
  ]
}

customElements.define('crombolo-commerce-collection-picker', CromboloCollectionPickerElement)
