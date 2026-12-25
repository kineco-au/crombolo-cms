/**
 * The Products property editor (story 566): searches the site's shop as the
 * editor types, and keeps the products picked, in the editor's order, as
 * `{ handle, id }` references. A draft, a product not on this storefront, and
 * one the shop no longer has are marked; a busy shop is asked again.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import {
  canAdd,
  limitMessage,
  move,
  pickedRows,
  productSettings,
  referenceTo,
} from './picker-model.js'
import { CromboloShopPickerElement } from './shop-asked.js'

export default class CromboloProductsPickerElement extends CromboloShopPickerElement {
  constructor() {
    super()
    this.value = []
  }

  get #settings() {
    return productSettings(this.config)
  }

  get asks() {
    return { kind: 'product', collection: this.#settings.collection }
  }

  #add(item) {
    const refs = [...this.refs, referenceTo(item)]
    this.known(refs, [...this._items.filter((i) => i.id !== item.id), item])
    this.change(refs)
  }

  #remove(index) {
    this.change(this.refs.filter((_, i) => i !== index))
  }

  #move(from, to) {
    this.change(move(this.refs, from, to))
  }

  render() {
    const settings = this.#settings
    const rows = pickedRows(this.refs, this._items)
    const picked = new Set(rows.flatMap((row) => (row.item ? [row.item.id] : [])))
    const limit = limitMessage(rows.length, settings)
    return html`
      ${this.renderProblem()}
      ${
        rows.length > 0
          ? html`<ol class="picked">
              ${rows.map(
                (row, index) => html`<li>
                  ${this.renderPicked(row, row.missing)}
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
          ? html`${this.renderFind('Find a product')}
            ${this.renderResults({
              none: 'No products match.',
              label: 'Add',
              pick: (item) => this.#add(item),
              taken: (item) => picked.has(item.id),
            })}`
          : nothing
      }
    `
  }

  static styles = [
    super.styles,
    css`
      ol,
      ul {
        list-style: none;
        margin: 0 0 var(--uui-size-space-3, 9px);
        padding: 0;
      }
      li {
        border-bottom: 1px solid var(--uui-color-divider, #eee);
      }
      .actions {
        display: flex;
      }
    `,
  ]
}

customElements.define('crombolo-commerce-products-picker', CromboloProductsPickerElement)
