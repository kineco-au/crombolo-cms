/**
 * The Members section's line on where its members are kept (story 444), and, while
 * that site isn't answering, the warning with Try again. Registered by `members-source.js`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { checkSource, keptAtLine, notAnsweringLine, sourceState } from './members-source.js'

export default class CromboloMembersSourceNoticeElement extends UmbLitElement {
  static properties = { _answer: { state: true }, _checking: { state: true } }

  #stop

  constructor() {
    super()
    this._answer = sourceState.get()
    this._checking = false
    this.#check(false)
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

  // Story 461: the lists that need the other site come back by themselves once it answers.
  async #check(fresh) {
    this._checking = true
    await checkSource({ fresh })
    this._checking = false
  }

  render() {
    const answer = this._answer
    if (!answer?.source) return nothing
    if (answer.answering)
      return html`<p class="kept" data-mark="members-source">${keptAtLine(answer.source)}</p>`
    return html`<div class="away" role="alert" data-mark="members-source-away">
      <p>${notAnsweringLine(answer.source)}</p>
      <uui-button
        look="secondary"
        label="Try again"
        ?disabled=${this._checking}
        @click=${() => this.#check(true)}
      ></uui-button>
    </div>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-space-4) var(--uui-size-space-5);
    }
    p {
      margin: 0 0 var(--uui-size-space-3);
    }
    .kept {
      color: var(--uui-color-text-alt);
    }
    .away {
      padding: var(--uui-size-space-4);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-danger-standalone, #d42054);
      color: var(--uui-color-danger-contrast, #fff);
    }
  `
}

customElements.define('crombolo-members-source-notice', CromboloMembersSourceNoticeElement)
