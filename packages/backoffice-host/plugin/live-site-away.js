/**
 * The one page in place of a live-side section while the live site does not answer
 * (story 545): its name, the reason where one is given, Try again, and an extension's
 * action as a link. Once a check finds it answering, the section opens in its place.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { linkTarget } from './extension-screen-model.js'
import { checkLiveSite, liveSiteState, reopenSection } from './live-site.js'
import { awayHeadline, backOfficeBase, opensFor } from './sides.js'

export default class CromboloLiveSiteAwayElement extends UmbLitElement {
  static properties = { _answer: { state: true }, _checking: { state: true } }

  #stop

  constructor() {
    super()
    this._answer = liveSiteState.get()
    this._checking = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = liveSiteState.subscribe((answer) => {
      this._answer = answer
      if (opensFor(answer)) reopenSection()
    })
  }

  disconnectedCallback() {
    this.#stop?.()
    super.disconnectedCallback()
  }

  async #tryAgain() {
    this._checking = true
    await checkLiveSite({ fresh: true })
    this._checking = false
  }

  render() {
    const answer = this._answer
    const action = answer?.action
    const href = action ? linkTarget(action.href, backOfficeBase()) : undefined
    return html`<uui-box>
      <div role="alert" data-mark="live-site-away">
        <h2>${awayHeadline(answer)}</h2>
        ${answer?.reason ? html`<p>${answer.reason}</p>` : nothing}
        <div class="actions">
          <uui-button
            look="primary"
            label="Try again"
            ?disabled=${this._checking}
            @click=${() => this.#tryAgain()}
          ></uui-button>
          ${href && action?.label ? html`<a href=${href}>${action.label}</a>` : nothing}
        </div>
      </div>
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    h2 {
      margin: 0 0 var(--uui-size-space-4);
      font-size: var(--uui-type-h5-size);
    }
    p {
      margin: 0 0 var(--uui-size-space-4);
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-5);
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
  `
}

customElements.define('crombolo-live-site-away', CromboloLiveSiteAwayElement)

/** A new page, for the fork to show in place of a section. */
export const awayPage = () => document.createElement('crombolo-live-site-away')

export { CromboloLiveSiteAwayElement as element }
