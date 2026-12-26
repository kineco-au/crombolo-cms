/** Story 714: the restore buttons of an item's History tab, in the bar at the foot of the screen. */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { UMB_ELEMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/element'
import { css, html, ifDefined } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_MEDIA_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/media'
import { UmbWorkspaceActionBase } from '@umbraco-cms/backoffice/workspace'
import { barOf, onBar } from './history-bar.js'

class CromboloHistoryActions extends UmbWorkspaceActionBase {}

class CromboloHistoryActionsElement extends UmbLitElement {
  static properties = { _actions: { state: true } }

  #key
  #stop

  #read = () => {
    this._actions = barOf(this.#key) ?? []
  }

  constructor() {
    super()
    this._actions = []
    for (const token of [
      UMB_DOCUMENT_WORKSPACE_CONTEXT,
      UMB_ELEMENT_WORKSPACE_CONTEXT,
      UMB_MEDIA_WORKSPACE_CONTEXT,
    ])
      this.consumeContext(token, (context) => {
        if (!context) return
        this.observe(context.unique, (unique) => {
          this.#key = unique
          this.#read()
        })
      })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = onBar(this.#read)
    this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  render() {
    return this._actions.map(
      (action) =>
        html`<uui-button
          look=${action.look}
          color=${ifDefined(action.color)}
          label=${action.label}
          ?disabled=${action.disabled}
          @click=${action.run}
        ></uui-button>`,
    )
  }

  static styles = css`
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-3);
    }
  `
}

customElements.define('crombolo-history-actions', CromboloHistoryActionsElement)

export { CromboloHistoryActions as api, CromboloHistoryActionsElement as element }
