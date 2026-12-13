/**
 * The Products property editor (story 566): searches the site's shop as the
 * editor types, and keeps the products picked, in the editor's order, as
 * `{ handle, id }` references. A draft, a product not on this storefront, and
 * one the shop no longer has are marked; a busy shop is asked again.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { searchShop, shopItems, usedOn } from './commerce-client.js'
import {
  canAdd,
  limitMessage,
  move,
  otherPages,
  pickedRows,
  productSettings,
  references,
  referenceTo,
  retryAfter,
} from './picker-model.js'
import { itemStyles, renderItem, renderUsedOn } from './picker-parts.js'

const TYPING_PAUSE_MS = 300

export default class CromboloProductsPickerElement extends UmbLitElement {
  static properties = {
    value: { attribute: false },
    config: { attribute: false },
    _items: { state: true },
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
    this.value = []
    this._items = []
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

  get #settings() {
    return productSettings(this.config)
  }

  get #refs() {
    return references(this.value)
  }

  /** Asks again after the time a busy shop gave, keeping what is on screen. */
  #failed(error, again) {
    this._problem = error.busy ? 'The shop is busy. Trying again…' : error.message
    clearTimeout(this.#retry)
    if (error.busy) this.#retry = setTimeout(again, retryAfter(error.retryAfter) * 1000)
  }

  async #load() {
    const refs = this.#refs
    const key = JSON.stringify(refs)
    if (key === this.#loaded) return
    try {
      const items = await shopItems('product', refs)
      if (JSON.stringify(this.#refs) !== key) return
      this.#loaded = key
      this._items = items
      this._problem = undefined
      this._usedOn = await usedOn('product', refs)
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
      const page = await searchShop(query, {
        kind: 'product',
        collection: this.#settings.collection,
      })
      if (this._query.trim() !== query) return
      this._results = page.items ?? []
      this._problem = undefined
    } catch (error) {
      this.#failed(error, () => this.#search())
    }
  }

  #change(refs) {
    this.value = refs
    this.dispatchEvent(new Event('change'))
  }

  #add(item) {
    this._items = [...this._items.filter((i) => i.id !== item.id), item]
    this.#loaded = JSON.stringify([...this.#refs, referenceTo(item)])
    this.#change([...this.#refs, referenceTo(item)])
  }

  #remove(index) {
    this.#change(this.#refs.filter((_, i) => i !== index))
  }

  #move(from, to) {
    const refs = move(this.#refs, from, to)
    if (refs !== this.#refs) this.#change(refs)
  }

  render() {
    const settings = this.#settings
    const rows = pickedRows(this.#refs, this._items)
    const picked = new Set(rows.flatMap((row) => (row.item ? [row.item.id] : [])))
    const limit = limitMessage(rows.length, settings)
    return html`
      ${this._problem ? html`<p class="problem" role="status">${this._problem}</p>` : nothing}
      ${
        rows.length > 0
          ? html`<ol class="picked">
              ${rows.map(
                (row, index) => html`<li>
                  ${renderItem(row.item, { missing: row.missing, ref: row.ref })}
                  ${renderUsedOn(otherPages(row.ref, this._usedOn, this._page))}
                  <span class="actions">
                    <uui-button
                      compact
                      label="Move up"
                      ?disabled=${index === 0}
                      @click=${() => this.#move(index, index - 1)}
                      ><uui-icon name="icon-arrow-up"></uui-icon
                    ></uui-button>
                    <uui-button
                      compact
                      label="Move down"
                      ?disabled=${index === rows.length - 1}
                      @click=${() => this.#move(index, index + 1)}
                      ><uui-icon name="icon-arrow-down"></uui-icon
                    ></uui-button>
                    <uui-button compact label="Remove" @click=${() => this.#remove(index)}
                      ><uui-icon name="icon-trash"></uui-icon
                    ></uui-button>
                  </span>
                </li>`,
              )}
            </ol>`
          : nothing
      }
      ${limit ? html`<p class="problem">${limit}</p>` : nothing}
      ${
        canAdd(rows.length, settings.max)
          ? html`<uui-input
              label="Find a product"
              placeholder="Find a product"
              .value=${this._query}
              @input=${this.#typed}
            ></uui-input>`
          : nothing
      }
      ${
        this._results && canAdd(rows.length, settings.max)
          ? this._results.length === 0
            ? html`<p class="none">No products match.</p>`
            : html`<ul class="results">
                ${this._results.map(
                  (item) => html`<li>
                    ${renderItem(item)}
                    <uui-button
                      look="secondary"
                      label="Add"
                      ?disabled=${picked.has(item.id)}
                      @click=${() => this.#add(item)}
                    ></uui-button>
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
      ol,
      ul {
        list-style: none;
        margin: 0 0 var(--uui-size-space-3, 9px);
        padding: 0;
      }
      li {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-3, 9px);
        padding: var(--uui-size-space-2, 6px) 0;
        border-bottom: 1px solid var(--uui-color-divider, #eee);
      }
      .actions {
        display: flex;
      }
      uui-input {
        width: 100%;
      }
      .problem,
      .none {
        margin: 0 0 var(--uui-size-space-3, 9px);
        color: var(--uui-color-text-alt, #666);
      }
    `,
  ]
}

customElements.define('crombolo-commerce-products-picker', CromboloProductsPickerElement)
