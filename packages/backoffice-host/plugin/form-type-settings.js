/**
 * Story 747: the Settings tab of a form's type: the least time a form over it takes to send,
 * the most entries it holds, and whether they wait for approval.
 */
import { UMB_CONTENT_TYPE_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/content-type'
import { css, html } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { withApproval, withTypeLimit } from './form-field-model.js'

const LIMITS = [
  { key: 'minimumSubmitSeconds', label: 'Spam when sent within (seconds)' },
  { key: 'maxEntries', label: 'Most entries' },
]

export default class CromboloFormTypeSettingsElement extends UmbLitElement {
  static properties = {
    _cleanup: { state: true },
    _readonly: { state: true },
  }

  #workspace

  constructor() {
    super()
    this.consumeContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT, (workspace) => {
      this.#workspace = workspace
      this.observe(
        workspace?.structure.ownerContentType,
        (type) => (this._cleanup = type?.cleanup),
        '_type',
      )
      this.observe(
        workspace?.readOnlyGuard?.permitted,
        (readonly) => (this._readonly = readonly === true),
        '_readonly',
      )
    })
  }

  render() {
    return html`<uui-box>
      ${LIMITS.map(
        ({ key, label }) => html`<umb-property-layout label=${label}>
          <uui-input
            slot="editor"
            type="number"
            min="0"
            label=${label}
            .value=${String(this._cleanup?.form?.[key] ?? '')}
            ?readonly=${this._readonly}
            @change=${(event) =>
              this.#workspace?.structure.updateOwnerContentType({
                cleanup: withTypeLimit(this._cleanup, key, String(event.target.value)),
              })}
          ></uui-input>
        </umb-property-layout>`,
      )}
      <umb-property-layout label="Entries wait for approval">
        <uui-toggle
          slot="editor"
          label="Entries wait for approval"
          .checked=${this._cleanup?.form?.requiresApproval === true}
          ?readonly=${this._readonly}
          @change=${(event) =>
            this.#workspace?.structure.updateOwnerContentType({
              cleanup: withApproval(this._cleanup, event.target.checked),
            })}
        ></uui-toggle>
      </umb-property-layout>
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
  `
}

if (!customElements.get('crombolo-form-type-settings'))
  customElements.define('crombolo-form-type-settings', CromboloFormTypeSettingsElement)
