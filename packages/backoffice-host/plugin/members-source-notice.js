/**
 * The Members section's line on where its members are kept (story 444). Registered by
 * `members-source.js`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { keptAtLine, membersSource, sourceState } from './members-source.js'

export default class CromboloMembersSourceNoticeElement extends UmbLitElement {
  static properties = { _answer: { state: true } }

  #stop

  constructor() {
    super()
    this._answer = sourceState.get()
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = sourceState.subscribe((answer) => {
      this._answer = answer
    })
    // Asked again each time the section opens: a member type may have been added there since.
    membersSource().then((answer) => answer && sourceState.set(answer))
  }

  disconnectedCallback() {
    this.#stop?.()
    super.disconnectedCallback()
  }

  render() {
    const answer = this._answer
    if (!answer?.source) return nothing
    return html`<p class="kept" data-mark="members-source">${keptAtLine(answer.source)}</p>
      ${(answer.lacking ?? []).map((line) => html`<p data-mark="members-lacking">${line}</p>`)}`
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
  `
}

customElements.define('crombolo-members-source-notice', CromboloMembersSourceNoticeElement)
