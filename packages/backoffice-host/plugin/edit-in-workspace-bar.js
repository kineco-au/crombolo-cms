/** Story 1114: *Edit in workspace* in the bar of a screen of Umbraco's, for the item it has open. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_WORKSPACE_CONTEXT, UmbWorkspaceActionBase } from '@umbraco-cms/backoffice/workspace'
import './edit-in-workspace.js'
import { askedFor } from './main-read-only-model.js'

/** The menu's own click opens it; there is nothing else to run. */
export class CromboloEditInWorkspaceAction extends UmbWorkspaceActionBase {}

export class CromboloEditInWorkspaceBarElement extends UmbLitElement {
  static properties = { manifest: { attribute: false }, api: { attribute: false } }

  #context

  constructor() {
    super()
    this.consumeContext(UMB_WORKSPACE_CONTEXT, (context) => {
      this.#context = context
    })
  }

  #named = () => this.#context?.getName?.() ?? ''

  #asked = () => {
    const context = this.#context
    return askedFor({
      kind: this.manifest?.meta?.kind,
      isNew: context?.getIsNew?.(),
      unique: context?.getUnique?.(),
      parent: context?._internal_getCreateUnderParent?.()?.unique,
      type: context?.getContentTypeUnique?.(),
      name: this.#named(),
    })
  }

  render() {
    return this.manifest
      ? html`<crombolo-edit-in-workspace
          data-mark="workspace-action:${this.manifest.alias}"
          .asked=${this.#asked}
          .named=${this.#named}
        ></crombolo-edit-in-workspace>`
      : nothing
  }
}

if (!customElements.get('crombolo-edit-in-workspace-bar'))
  customElements.define('crombolo-edit-in-workspace-bar', CromboloEditInWorkspaceBarElement)
