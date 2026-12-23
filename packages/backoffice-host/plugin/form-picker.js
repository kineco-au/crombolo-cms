/**
 * The Form Picker property editor.
 *
 * It picks one of the site's forms (story 749) and stores its key, or its alias where it has
 * none.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { formPickerOptions, NO_FORM_VALUE, pickedForm } from './form-picker-options.js'
import { listMadeForms } from './forms-client.js'

const fieldCount = (count) => `${count} field${count === 1 ? '' : 's'}`

export default class CromboloFormPickerElement extends UmbLitElement {
  static properties = {
    value: { type: String },
    _items: { state: true },
    _failed: { state: true },
  }

  constructor() {
    super()
    this.value = ''
    this._items = undefined
    this._failed = false
  }

  connectedCallback() {
    super.connectedCallback()
    listMadeForms().then(
      (items) => {
        this._failed = false
        this._items = items
      },
      () => {
        this._failed = true
      },
    )
  }

  /**
   * A plain `change` on the host, which is what `umb-property` listens for.
   *
   * `UmbPropertyValueChangeEvent` is deprecated upstream and is not exported by
   * the vendored client at all, so importing it would fail at runtime. The
   * inner select's own event is stopped so the host dispatches exactly one.
   */
  #pick(event) {
    event.stopPropagation()
    this.value = event.target.value === NO_FORM_VALUE ? undefined : event.target.value || undefined
    this.dispatchEvent(new Event('change'))
  }

  render() {
    if (this._failed) return html`<uui-box><p>The list of forms could not be loaded.</p></uui-box>`
    if (this._items === undefined) return html`<uui-loader></uui-loader>`
    if (formPickerOptions(this._items, undefined).length === 1 && !this.value)
      return html`
        <p class="empty">This site has no forms yet. A developer adds them in the Forms section.</p>
      `
    const picked = pickedForm(this._items, this.value)
    return html`
      <uui-select
        .options=${formPickerOptions(this._items, this.value)}
        @change=${this.#pick}
        label="Form"
      ></uui-select>
      ${this.value ? html`<p class="detail">${this.#describe()}</p>` : nothing}
      ${
        picked
          ? html`<details>
              <summary>View form fields</summary>
              ${this.#list(picked.made.fields)}
            </details>`
          : nothing
      }
    `
  }

  #describe() {
    const picked = this._items && pickedForm(this._items, this.value)
    if (!picked) return 'The selected form is no longer available.'
    if (picked.element && !picked.element.published)
      return 'Not published yet: the page shows no form until it is.'
    return fieldCount(picked.made.fields.length)
  }

  #list(fields) {
    return html`<ul class="fields">
      ${fields.map(
        (field) => html`<li>
          <span>${field.caption || field.alias}</span>
          ${field.mandatory ? html`<small class="required">Required</small>` : nothing}
          ${field.helpText ? html`<p>${field.helpText}</p>` : nothing}
          ${
            field.values?.length
              ? html`<ul>${field.values.map((choice) => html`<li>${choice}</li>`)}</ul>`
              : nothing
          }
        </li>`,
      )}
    </ul>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .empty,
    .detail {
      color: var(--uui-color-text-alt, #666);
      font-size: var(--uui-type-small-size, 0.8rem);
      margin: var(--uui-size-space-2, 6px) 0 0;
    }
    details {
      margin-top: var(--uui-size-space-4, 12px);
    }
    summary {
      cursor: pointer;
    }
    .fields > li {
      margin-bottom: var(--uui-size-space-3, 9px);
    }
    .fields p {
      margin: 0;
      color: var(--uui-color-text-alt);
    }
    .required {
      margin-left: var(--uui-size-space-2, 6px);
      color: var(--uui-color-text-alt);
    }
  `
}

customElements.define('crombolo-form-picker', CromboloFormPickerElement)
