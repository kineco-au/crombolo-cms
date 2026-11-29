/**
 * The line a page or type an extension ships shows in its workspace footer (story 459),
 * in a workspace and in Shared alike. Registered in `umbraco-package.json`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_ENTITY_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/workspace'
import { ownerLine, ownerOf } from './extension-owner.js'

export default class CromboloExtensionOwnerLineElement extends UmbLitElement {
  static properties = { _line: { state: true } }

  #key

  constructor() {
    super()
    this.consumeContext(UMB_ENTITY_WORKSPACE_CONTEXT, (context) => {
      this.observe(context?.unique, async (unique) => {
        this.#key = unique
        this._line = null
        const answer = unique ? await ownerOf(unique) : null
        if (unique === this.#key) this._line = ownerLine(answer)
      })
    })
  }

  render() {
    if (!this._line) return nothing
    return html`<span class="line" data-mark="extension-owner">${this._line}</span>`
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

customElements.define('crombolo-extension-owner-line', CromboloExtensionOwnerLineElement)
