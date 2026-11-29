/**
 * Story 461: in place of the Members and Member groups lists and a member's editor while
 * the site holding the members isn't answering, the line and Try again. Registered by
 * `members-source.js`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { checkSource, notAnsweringLine, sourceState } from './members-source.js'

/** What it says beneath the line. */
export const AWAY_HINT = "Members can't be listed or changed here until it answers."

export default class CromboloMembersSourceAwayElement extends UmbLitElement {
  static properties = { _answer: { state: true }, _checking: { state: true } }

  #stop

  constructor() {
    super()
    this._answer = sourceState.get()
    this._checking = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = sourceState.subscribe((answer) => {
      this._answer = answer
    })
  }

  disconnectedCallback() {
    this.#stop?.()
    super.disconnectedCallback()
  }

  async #tryAgain() {
    this._checking = true
    await checkSource({ fresh: true })
    this._checking = false
  }

  render() {
    const answer = this._answer
    if (!answer?.source) return nothing
    return html`<uui-box>
      <div role="alert" data-mark="members-source-unavailable">
        <p class="line">${notAnsweringLine(answer.source)}</p>
        <p class="hint">${AWAY_HINT}</p>
        <uui-button
          look="primary"
          label="Try again"
          ?disabled=${this._checking}
          @click=${() => this.#tryAgain()}
        ></uui-button>
      </div>
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    p {
      margin: 0 0 var(--uui-size-space-4);
    }
    .line {
      font-weight: 700;
    }
    .hint {
      color: var(--uui-color-text-alt);
    }
  `
}

customElements.define('crombolo-members-source-away', CromboloMembersSourceAwayElement)

export { CromboloMembersSourceAwayElement as element }
