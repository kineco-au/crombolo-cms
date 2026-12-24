/**
 * `crombolo-screen-banner`: the place the fork gives the top of an item's screen, given the
 * item's `entityType` and `unique`. It holds what the plugin says there: story 668's
 * banner while the workspace waits for approval (`workspace-sent-banner.js`), or story 667's
 * review bar for an approver looking round it and its rejection for whoever works in it
 * (`workspace-review-bar.js`), then the "Changed in Main" line (`workspace-update-line.js`).
 * Story 703: first, why a publish to Main did not merge (`publish-to-main-line.js`). Story 784:
 * last, the person's own drafts of the item and who else has one (`workspace-drafts-line.js`).
 * Story 793: before those, whether it is live and which way it goes (`workspace-live-line.js`). While what it holds asks something in the
 * screen's place, it has `fills`, and the fork hides the rest of the screen.
 */
import { css, html, LitElement } from '@umbraco-cms/backoffice/external/lit'
import './workspace-review-bar.js'
import './workspace-sent-banner.js'
import './workspace-update-line.js'
import './publish-to-main-line.js'
import './workspace-drafts-line.js'
import './workspace-live-line.js'

export class CromboloScreenBannerElement extends LitElement {
  static properties = {
    entityType: { attribute: false },
    unique: { attribute: false },
    fills: { type: Boolean, reflect: true },
  }

  render() {
    return html`<crombolo-not-published-line
        .unique=${this.unique}
      ></crombolo-not-published-line><crombolo-sent-banner></crombolo-sent-banner><crombolo-review-bar
        .unique=${this.unique}
      ></crombolo-review-bar><crombolo-rejected-line
        .unique=${this.unique}
      ></crombolo-rejected-line><crombolo-changed-in-main
      .entityType=${this.entityType}
      .unique=${this.unique}
      @crombolo-fills=${(event) => {
        this.fills = event.detail
      }}
    ></crombolo-changed-in-main><crombolo-live-line
      .entityType=${this.entityType}
      .unique=${this.unique}
    ></crombolo-live-line><crombolo-drafts-line
      .entityType=${this.entityType}
      .unique=${this.unique}
    ></crombolo-drafts-line>`
  }

  static styles = css`
    :host {
      display: block;
    }
  `
}

if (!customElements.get('crombolo-screen-banner'))
  customElements.define('crombolo-screen-banner', CromboloScreenBannerElement)
