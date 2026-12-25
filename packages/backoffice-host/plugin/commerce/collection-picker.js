/**
 * The Collection property editor (story 566): one collection from the site's
 * shop, with the order and the number a page shows, which start from the data
 * type's and are stored only where the page changes them.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import {
  collectionSettings,
  collectionValue,
  pickedRows,
  referenceTo,
  SORT_LABELS,
  SORTS,
} from './picker-model.js'
import { CromboloShopPickerElement } from './shop-asked.js'

export default class CromboloCollectionPickerElement extends CromboloShopPickerElement {
  asks = { kind: 'collection' }

  constructor() {
    super()
    this.value = undefined
  }

  get #defaults() {
    return collectionSettings(this.config)
  }

  get refs() {
    return super.refs.slice(0, 1)
  }

  async load() {
    if (this.refs.length > 0) await super.load()
    else this.known([], [])
  }

  get #chosen() {
    const value = this.value && typeof this.value === 'object' ? this.value : {}
    const defaults = this.#defaults
    return { sort: value.sort ?? defaults.sort, pageSize: value.pageSize ?? defaults.pageSize }
  }

  #pick(item) {
    this._results = undefined
    this._query = ''
    this.known([referenceTo(item)], [item])
    this.change(collectionValue(item, this.#chosen, this.#defaults))
  }

  #set(choice) {
    const [ref] = this.refs
    if (!ref) return
    this.change(collectionValue(ref, { ...this.#chosen, ...choice }, this.#defaults))
  }

  render() {
    const [row] = pickedRows(this.refs, this._items)
    const chosen = this.#chosen
    return html`
      ${this.renderProblem()}
      ${
        row
          ? html`<div class="picked">
              ${this.renderPicked(row, row.missing && this.answered)}
              <uui-button compact label="Remove" @click=${() => this.change(undefined)}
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
          : this.renderFind('Find a collection')
      }
      ${
        row
          ? nothing
          : this.renderResults({
              none: 'No collections match.',
              label: 'Pick',
              pick: (item) => this.#pick(item),
            })
      }
    `
  }

  static styles = [
    super.styles,
    css`
      .picked {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-3, 9px);
        padding: var(--uui-size-space-2, 6px) 0;
      }
      .choices {
        display: flex;
        gap: var(--uui-size-space-4, 12px);
        margin-top: var(--uui-size-space-3, 9px);
      }
      .choices uui-input {
        width: 10em;
      }
    `,
  ]
}

customElements.define('crombolo-commerce-collection-picker', CromboloCollectionPickerElement)
