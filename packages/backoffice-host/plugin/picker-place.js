/**
 * Gives the picker inside it a dialog address of its own, so two pickers of the same
 * kind on one screen do not open each other's. Umbraco's property element does the same.
 */
import { html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UmbRoutePathAddendumContext } from '@umbraco-cms/backoffice/router'

export class CromboloPickerPlaceElement extends UmbLitElement {
  static properties = { name: { type: String } }

  #path = new UmbRoutePathAddendumContext(this)

  willUpdate(changed) {
    if (changed.has('name')) this.#path.setAddendum(this.name)
  }

  render() {
    return html`<slot></slot>`
  }
}

customElements.define('crombolo-picker-place', CromboloPickerPlaceElement)
