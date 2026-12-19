/**
 * `crombolo-screen-banner`: the place the fork gives the top of an item's screen, given the
 * item's `entityType` and `unique`. It holds what the plugin says there: the "Changed in
 * Main" line (`workspace-update-line.js`). While what it holds asks something in the
 * screen's place, it has `fills`, and the fork hides the rest of the screen.
 */
import { css, html, LitElement } from '@umbraco-cms/backoffice/external/lit'
import './workspace-update-line.js'

export class CromboloScreenBannerElement extends LitElement {
  static properties = {
    entityType: { attribute: false },
    unique: { attribute: false },
    fills: { type: Boolean, reflect: true },
  }

  render() {
    return html`<crombolo-changed-in-main
      .entityType=${this.entityType}
      .unique=${this.unique}
      @crombolo-fills=${(event) => {
        this.fills = event.detail
      }}
    ></crombolo-changed-in-main>`
  }

  static styles = css`
    :host {
      display: block;
    }
  `
}

if (!customElements.get('crombolo-screen-banner'))
  customElements.define('crombolo-screen-banner', CromboloScreenBannerElement)
