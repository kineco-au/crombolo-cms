/** What holds a block's fields where the page's own are (story 582), in place of a side panel. */
import { css, html, LitElement } from '@umbraco-cms/backoffice/external/lit'

export default class CromboloPageEditorLayerElement extends LitElement {
  close() {
    this.remove()
  }

  render() {
    return html`<slot></slot>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
  `
}
customElements.define('crombolo-page-editor-layer', CromboloPageEditorLayerElement)
