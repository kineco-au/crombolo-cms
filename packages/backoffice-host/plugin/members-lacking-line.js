/**
 * On a member's form, which fields the site holding the members lacks (story 1282).
 * Registered by `members-source.js`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_MEMBER_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/member'
import { fieldsLackingOf, membersSource } from './members-source.js'

export default class CromboloMembersLackingLineElement extends UmbLitElement {
  static properties = { _line: { state: true } }

  #type

  constructor() {
    super()
    this.consumeContext(UMB_MEMBER_WORKSPACE_CONTEXT, (context) => {
      this.observe(context?.contentTypeUnique, async (type) => {
        this.#type = type
        this._line = null
        const line = type ? fieldsLackingOf(await membersSource(), type) : null
        if (type === this.#type) this._line = line
      })
    })
  }

  render() {
    if (!this._line) return nothing
    return html`<span class="line" data-mark="member-fields-lacking">${this._line}</span>`
  }

  static styles = css`
    :host {
      display: flex;
      align-items: center;
    }
    .line {
      color: var(--uui-color-text-alt);
    }
  `
}

customElements.define('crombolo-members-lacking-line', CromboloMembersLackingLineElement)
